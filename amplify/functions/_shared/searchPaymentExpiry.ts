export const SEARCH_TIMEOUT_MS = 90_000;
export type SearchExpiryOrder = {
  id: string; userId: string; status: string; createdAt: string; updatedAt: string;
  carId?: string | null; scheduledFor?: string | null;
  paymentProvider?: string | null; paymentIntentId?: string | null; paymentStatus?: string | null;
};
export type SearchExpiryIntent = {
  id: string; status: string; amount_received?: number; amount_capturable?: number;
  metadata?: Record<string, string>;
};
export type Graphql = <T>(query: string, variables: Record<string, unknown>) => Promise<T>;
export type StripeRead = (id: string) => Promise<SearchExpiryIntent>;
export type StripeCancel = (id: string, orderId: string) => Promise<SearchExpiryIntent>;
export type SearchExpiryResult = {
  outcome: 'released' | 'no_payment' | 'assigned' | 'not_due' | 'not_eligible';
  orderId: string; orderStatus?: string; paymentIntentId?: string; retryAfterMs?: number;
};
export class SearchExpiryError extends Error {
  constructor(public readonly code: string, public readonly statusCode = 503) { super(code); }
}
const fields = 'id userId status createdAt updatedAt carId scheduledFor paymentProvider paymentIntentId paymentStatus';
const missing = (field: string) => ({ or: [{ [field]: { attributeExists: false } }, { [field]: { attributeType: '_null' } }] });
const observed = (field: string, value: unknown) => value == null ? missing(field) : { [field]: { eq: value } };
const conditional = (error: unknown) => error instanceof Error && /ConditionalCheckFailed|conditional request failed/i.test(error.message);
const assigned = (order: SearchExpiryOrder) => Boolean(order.carId) || !['PENDING', 'CANCELLED'].includes(order.status);

export async function readSearchExpiryOrder(graphql: Graphql, orderId: string) {
  return (await graphql<{ getOrder: SearchExpiryOrder | null }>(
    `query SearchExpiryOrder($id: ID!) { getOrder(id: $id) { ${fields} } }`, { id: orderId },
  )).getOrder;
}

/** Close the canonical unassigned Order before releasing funds. A driver claim
 * and this conditional mutation cannot both win the PENDING revision. A closed
 * unassigned Order retains its payment link so the server can retry a release.
 */
export async function expireSearchPayment({ orderId, passengerSub, paymentIntentId, graphql, readIntent, cancelIntent, now = Date.now(), cutoverAt, attempt = 0 }: {
  orderId: string; passengerSub?: string; paymentIntentId?: string;
  graphql: Graphql; readIntent: StripeRead; cancelIntent: StripeCancel;
  now?: number; cutoverAt: string; attempt?: number;
}): Promise<SearchExpiryResult> {
  const cutover = Date.parse(cutoverAt ?? '');
  if (!Number.isFinite(cutover) || !Number.isFinite(now)) throw new SearchExpiryError('SEARCH_EXPIRY_NOT_CONFIGURED');
  let order = await readSearchExpiryOrder(graphql, orderId);
  if (!order) throw new SearchExpiryError('ORDER_NOT_FOUND', 404);
  if (passengerSub && order.userId !== passengerSub) throw new SearchExpiryError('ORDER_NOT_FOUND', 404);
  if (!Number.isFinite(Date.parse(order.createdAt)) || Date.parse(order.createdAt) < cutover || order.scheduledFor) {
    return { outcome: 'not_eligible', orderId };
  }
  if (assigned(order)) return { outcome: 'assigned', orderId, orderStatus: order.status };
  if (paymentIntentId && order.paymentIntentId && paymentIntentId !== order.paymentIntentId) throw new SearchExpiryError('SEARCH_PAYMENT_MISMATCH', 409);
  const dueAt = Date.parse(order.createdAt) + SEARCH_TIMEOUT_MS;
  if (order.status === 'PENDING' && now < dueAt) return { outcome: 'not_due', orderId, retryAfterMs: dueAt - now };
  const provider = order.paymentProvider?.trim().toUpperCase();
  if (provider && !['CASH', 'STRIPE', 'CARD'].includes(provider)) throw new SearchExpiryError('SEARCH_PAYMENT_UNRESOLVED');
  const intentId = order.paymentIntentId || paymentIntentId;
  if (provider === 'CASH' && intentId) throw new SearchExpiryError('SEARCH_PAYMENT_MISMATCH', 409);
  if (['STRIPE', 'CARD'].includes(provider ?? '') && !intentId) throw new SearchExpiryError('SEARCH_PAYMENT_UNRESOLVED');
  let intent: SearchExpiryIntent | undefined;
  if (intentId) {
    intent = await readIntent(intentId);
    if (intent.id !== intentId || intent.metadata?.orderId !== orderId) throw new SearchExpiryError('SEARCH_PAYMENT_MISMATCH', 409);
    if (!['requires_capture', 'requires_payment_method', 'requires_confirmation', 'requires_action', 'canceled'].includes(intent.status)
      || (intent.amount_received ?? 0) !== 0) throw new SearchExpiryError('SEARCH_PAYMENT_NOT_RELEASABLE', 409);
  }
  if (order.status === 'PENDING' || intent && !order.paymentIntentId) {
    try {
      const closed = await graphql<{ updateOrder: SearchExpiryOrder | null }>(
        `mutation ExpireUnassignedSearch($input: UpdateOrderInput!, $condition: ModelOrderConditionInput!) {
          updateOrder(input: $input, condition: $condition) { ${fields} }
        }`,
        { input: { id: orderId, status: 'CANCELLED', ...(intent ? { paymentIntentId: intent.id, paymentProvider: provider || 'STRIPE' } : {}) },
          condition: { and: [{ status: { eq: order.status } }, missing('carId'),
            observed('updatedAt', order.updatedAt), observed('createdAt', order.createdAt), observed('userId', order.userId),
            observed('scheduledFor', order.scheduledFor), observed('paymentIntentId', order.paymentIntentId), observed('paymentProvider', order.paymentProvider)] } },
      );
      if (!closed.updateOrder || closed.updateOrder.status !== 'CANCELLED' || closed.updateOrder.carId
        || intent && closed.updateOrder.paymentIntentId !== intent.id) throw new SearchExpiryError('SEARCH_CLOSE_UNCONFIRMED');
      order = closed.updateOrder;
    } catch (error) {
      if (!conditional(error) || attempt >= 1) throw error;
      return expireSearchPayment({ orderId, passengerSub, paymentIntentId, graphql, readIntent, cancelIntent, now, cutoverAt, attempt: attempt + 1 });
    }
  }
  if (!intent) return { outcome: 'no_payment', orderId, orderStatus: order.status };
  // A retry of CANCELLED must still be unassigned and linked to the same PI.
  if (order.carId || order.status !== 'CANCELLED' || order.paymentIntentId !== intent.id) throw new SearchExpiryError('SEARCH_CLOSE_UNCONFIRMED');
  const released = intent.status === 'canceled' ? intent : await cancelIntent(intent.id, orderId);
  if (released.id !== intent.id || released.status !== 'canceled' || (released.amount_received ?? 0) !== 0
    || (released.amount_capturable ?? 0) !== 0) throw new SearchExpiryError('SEARCH_RELEASE_UNCONFIRMED');
  try {
    const settled = await graphql<{ updateOrder: SearchExpiryOrder | null }>(
      `mutation ConfirmSearchRelease($input: UpdateOrderInput!, $condition: ModelOrderConditionInput!) {
        updateOrder(input: $input, condition: $condition) { ${fields} }
      }`, { input: { id: orderId, paymentStatus: 'CANCELED' },
        condition: { and: [{ status: { eq: 'CANCELLED' } }, missing('carId'), { paymentIntentId: { eq: intent.id } }, observed('userId', order.userId)] } },
    );
    if (settled.updateOrder?.paymentStatus !== 'CANCELED') throw new SearchExpiryError('SEARCH_RELEASE_RECORD_PENDING');
  } catch (error) {
    if (!conditional(error)) throw error;
    const latest = await readSearchExpiryOrder(graphql, orderId);
    if (!latest || latest.status !== 'CANCELLED' || latest.carId || latest.paymentIntentId !== intent.id || latest.paymentStatus !== 'CANCELED') throw error;
  }
  return { outcome: 'released', orderId, orderStatus: 'CANCELLED', paymentIntentId: intent.id };
}
