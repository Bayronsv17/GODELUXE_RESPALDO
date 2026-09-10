/** Authoritative receipt shared by capture, signed webhooks and scheduled retry. */
export type CapturedIntent = {
  id?: string;
  status?: string;
  currency?: string;
  amount_received?: number;
  metadata?: Record<string, string>;
};
export type SettlementOrder = {
  id: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  paymentIntentId?: string | null;
  paymentProvider?: string | null;
  paymentStatus?: string | null;
  currency?: string | null;
  amountCapturedCents?: number | null;
  platformFeeAmountCents?: number | null;
  providerEarningsAmountCents?: number | null;
  paymentCapturedAt?: string | null;
};
type Graphql = <T>(query: string, variables: Record<string, unknown>) => Promise<T>;
const FEE_BPS = 1200; // Existing shared fare policy, including the passenger ledger.
const MAX_CENTS = 100_000_000;
const present = (value: unknown) => value !== null && value !== undefined;
const preCaptureStates = new Set(['AUTHORIZED', 'PENDING_CAPTURE', 'CAPTURED', 'SUCCEEDED', 'PROCESSING', 'REQUIRES_CAPTURE']);

export const settlementCutover = () => {
  const value = process.env.TRIP_SETTLEMENT_CUTOVER_AT;
  if (!value || !Number.isFinite(Date.parse(value))) throw new Error('TRIP_SETTLEMENT_CUTOVER_REQUIRED');
  return Date.parse(value);
};

export async function persistCapturedTrip({
  orderId, intent, graphql, now = () => new Date().toISOString(),
}: { orderId: string; intent: CapturedIntent; graphql: Graphql; now?: () => string }) {
  return persistCapturedTripWithRepository({ orderId, intent, now,
    readOrder: async id => {
      const { getOrder } = await graphql<{ getOrder: SettlementOrder | null }>(
        `query GetTripSettlement($id: ID!) {
          getOrder(id: $id) {
            id status createdAt updatedAt paymentIntentId paymentProvider paymentStatus currency
            amountCapturedCents platformFeeAmountCents providerEarningsAmountCents paymentCapturedAt
          }
        }`, { id });
      return getOrder;
    },
    updateOrder: async (order, input) => {
      await graphql(`mutation SettleCapturedTrip($input: UpdateOrderInput!, $condition: ModelOrderConditionInput!) {
        updateOrder(input: $input, condition: $condition) { id }
      }`, { input, condition: {
        updatedAt: { eq: order.updatedAt }, status: { eq: order.status },
        paymentIntentId: { eq: intent.id }, paymentProvider: { eq: order.paymentProvider },
      } });
    },
  });
}

/** Same settlement rules for AppSync and the legacy URL's conditional DynamoDB adapter. */
export async function persistCapturedTripWithRepository({
  orderId, intent, readOrder, updateOrder, now = () => new Date().toISOString(),
}: {
  orderId: string; intent: CapturedIntent;
  readOrder: (id: string) => Promise<SettlementOrder | null>;
  updateOrder: (previous: SettlementOrder, input: Partial<SettlementOrder>) => Promise<void>;
  now?: () => string;
}) {
  const cutover = settlementCutover();
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const order = await readOrder(orderId);
    if (!order || order.id !== orderId) throw new Error('TRIP_SETTLEMENT_ORDER_MISSING');
    if (!Number.isFinite(Date.parse(order.createdAt))) throw new Error('TRIP_SETTLEMENT_CREATED_AT_INVALID');
    if (Date.parse(order.createdAt) < cutover) return { managed: false, settled: false };
    if (intent.id !== order.paymentIntentId || intent.metadata?.orderId !== order.id
      || !['STRIPE', 'CARD'].includes(order.paymentProvider ?? '')) {
      throw new Error('TRIP_SETTLEMENT_PAYMENT_MISMATCH');
    }
    if (intent.status !== 'succeeded') throw new Error('TRIP_SETTLEMENT_NOT_CAPTURED');
    if (intent.currency?.toUpperCase() !== 'MXN' || order.currency !== 'MXN') {
      throw new Error('TRIP_SETTLEMENT_CURRENCY_MISMATCH');
    }
    const gross = intent.amount_received;
    if (!Number.isSafeInteger(gross) || gross! <= 0 || gross! > MAX_CENTS) {
      throw new Error('TRIP_SETTLEMENT_AMOUNT_INVALID');
    }
    // Late capture events must never reverse cancellation, refunds or disputes.
    if (!['PENDING', 'ACCEPTED', 'ARRIVED', 'IN_PROGRESS', 'COMPLETED'].includes(order.status)
      || present(order.paymentStatus) && !preCaptureStates.has(order.paymentStatus!)) {
      return { managed: true, settled: false };
    }
    const amounts = [order.amountCapturedCents, order.platformFeeAmountCents, order.providerEarningsAmountCents];
    const coherent = amounts.every(value => Number.isSafeInteger(value) && value! >= 0 && value! <= MAX_CENTS)
      && order.amountCapturedCents === gross
      && order.platformFeeAmountCents! + order.providerEarningsAmountCents! === gross;
    if (coherent && order.paymentStatus === 'CAPTURED') return { managed: true, settled: true, replayed: true };
    const fee = coherent ? order.platformFeeAmountCents! : Math.round(gross! * FEE_BPS / 10_000);
    const net = gross! - fee;
    const expected = [gross, fee, net];
    if (amounts.some((value, index) => present(value) && value !== expected[index])) {
      throw new Error('TRIP_SETTLEMENT_AMOUNTS_CONFLICT');
    }
    if (!Number.isFinite(Date.parse(order.updatedAt))) throw new Error('TRIP_SETTLEMENT_REVISION_MISSING');
    try {
      await updateOrder(order, {
          id: order.id, paymentStatus: 'CAPTURED', amountCapturedCents: gross,
          platformFeeAmountCents: fee, providerEarningsAmountCents: net,
          paymentCapturedAt: order.paymentCapturedAt ?? now(),
      });
      // The existing Order stream owns wallet movements and their idempotency.
      return { managed: true, settled: true, replayed: false };
    } catch (error) {
      if (!/ConditionalCheckFailed|conditional request failed/i.test(error instanceof Error ? error.message : String(error))) throw error;
      if (attempt === 2) throw new Error('TRIP_SETTLEMENT_CONCURRENT_UPDATE');
    }
  }
  throw new Error('TRIP_SETTLEMENT_CONCURRENT_UPDATE');
}
