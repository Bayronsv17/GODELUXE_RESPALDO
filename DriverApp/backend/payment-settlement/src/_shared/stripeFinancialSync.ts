type GraphQLError = { message?: string };

type GraphQLPayload<TData> = {
  data?: TData;
  errors?: GraphQLError[];
};

export type StripeEvent = {
  id: string;
  type: string;
  created?: number;
  data?: {
    object?: Record<string, unknown> & {
      id?: string;
      metadata?: Record<string, string>;
      amount?: number;
      amount_received?: number;
      amount_capturable?: number;
      amount_refunded?: number;
      payment_intent?: string;
      transfer?: string;
      payout?: string;
      currency?: string;
      status?: string;
      charges_enabled?: boolean;
      payouts_enabled?: boolean;
      details_submitted?: boolean;
      external_accounts?: {
        data?: Array<{
          id?: string;
          last4?: string;
          bank_name?: string;
        }>;
      };
      failure_code?: string;
      failure_message?: string;
      transferId?: string;
    };
  };
};

export type OrderFinancialPatch = {
  paymentIntentId?: string | null;
  paymentStatus?:
    | 'REQUIRES_PAYMENT_METHOD'
    | 'REQUIRES_ACTION'
    | 'AUTHORIZED'
    | 'CAPTURED'
    | 'FAILED'
    | 'CANCELED'
    | 'REFUNDED'
    | 'PARTIALLY_REFUNDED'
    | 'DISPUTE_OPEN'
    | 'DISPUTE_UNDER_REVIEW'
    | 'DISPUTE_WON'
    | 'DISPUTE_LOST'
    | null;
  currency?: string | null;
  amountAuthorizedCents?: number | null;
  amountCapturedCents?: number | null;
  transferId?: string | null;
  payoutStatus?: 'NOT_REQUESTED' | 'PENDING' | 'IN_TRANSIT' | 'PAID' | 'FAILED' | null;
  payoutId?: string | null;
  refundAmountCents?: number | null;
  refundStatus?: 'NONE' | 'PENDING' | 'SUCCEEDED' | 'FAILED' | 'PARTIAL' | null;
  paymentCapturedAt?: string | null;
  disputeId?: string | null;
  disputeStatus?:
    | 'NEEDS_RESPONSE'
    | 'UNDER_REVIEW'
    | 'WON'
    | 'LOST'
    | 'WARNING_CLOSED'
    | 'WARNING_NEEDS_RESPONSE'
    | 'WARNING_UNDER_REVIEW'
    | null;
  disputeAmountCents?: number | null;
  disputeLostAmountCents?: number | null;
  orderCompromised?: boolean | null;
};

export type StripePatchPlan = {
  orderIdHint?: string;
  paymentIntentId?: string;
  patch: OrderFinancialPatch;
};

export type WebhookProcessingState = {
  id: string;
  processingStatus?: 'RECEIVED' | 'PROCESSING' | 'PROCESSED' | 'FAILED' | 'DEAD_LETTERED' | null;
  processingAttempts?: number | null;
};

export const MAX_WEBHOOK_PROCESSING_ATTEMPTS = 3;

export const getNextProcessingAttempt = (processingAttempts?: number | null): number =>
  Math.max(1, (processingAttempts ?? 0) + 1);

export const shouldDeadLetter = (attempt: number): boolean =>
  attempt >= MAX_WEBHOOK_PROCESSING_ATTEMPTS;

const GRAPHQL_ENDPOINT = process.env.GRAPHQL_ENDPOINT;
const GRAPHQL_API_KEY = process.env.GRAPHQL_API_KEY;

const nowIso = (): string => new Date().toISOString();

export const gqlRequest = async <TData>(
  query: string,
  variables: Record<string, unknown>,
): Promise<TData> => {
  if (!GRAPHQL_ENDPOINT || !GRAPHQL_API_KEY) {
    throw new Error('Missing GRAPHQL_ENDPOINT or GRAPHQL_API_KEY env vars');
  }

  const response = await fetch(GRAPHQL_ENDPOINT, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': GRAPHQL_API_KEY,
    },
    body: JSON.stringify({ query, variables }),
  });

  const payload = (await response.json()) as GraphQLPayload<TData>;
  if (!response.ok || payload.errors?.length) {
    const details = payload.errors?.map((item) => item.message).filter(Boolean).join(' | ');
    throw new Error(details || `GraphQL HTTP ${response.status}`);
  }

  if (!payload.data) {
    throw new Error('GraphQL response without data');
  }

  return payload.data;
};

export const findWebhookByEventId = async (eventId: string): Promise<WebhookProcessingState | null> => {
  const data = await gqlRequest<{
    listWebhookEvents?: {
      items?: Array<WebhookProcessingState | null> | null;
    } | null;
  }>(
    `query FindWebhookEvent($filter: ModelWebhookEventFilterInput, $limit: Int) {
      listWebhookEvents(filter: $filter, limit: $limit) {
        items { id processingStatus processingAttempts }
      }
    }`,
    {
      filter: { eventId: { eq: eventId } },
      limit: 1,
    },
  );

  return data.listWebhookEvents?.items?.find((item): item is { id: string } => Boolean(item?.id)) ?? null;
};

const findPaymentTransactionByExternalId = async (
  externalId: string,
): Promise<{ id: string } | null> => {
  const data = await gqlRequest<{
    listPaymentTransactions?: {
      items?: Array<{ id?: string | null } | null> | null;
    } | null;
  }>(
    `query FindPaymentTransactionByExternalId($filter: ModelPaymentTransactionFilterInput, $limit: Int) {
      listPaymentTransactions(filter: $filter, limit: $limit) {
        items { id }
      }
    }`,
    {
      filter: {
        externalId: { eq: externalId },
      },
      limit: 1,
    },
  );

  return (
    data.listPaymentTransactions?.items?.find(
      (item): item is { id: string } => Boolean(item?.id),
    ) ?? null
  );
};

const findAuditTrailByCorrelationId = async ({
  correlationId,
  entityId,
}: {
  correlationId: string;
  entityId: string;
}): Promise<{ id: string } | null> => {
  const data = await gqlRequest<{
    listAuditTrails?: {
      items?: Array<{ id?: string | null } | null> | null;
    } | null;
  }>(
    `query FindAuditTrailByCorrelationId($filter: ModelAuditTrailFilterInput, $limit: Int) {
      listAuditTrails(filter: $filter, limit: $limit) {
        items { id }
      }
    }`,
    {
      filter: {
        correlationId: { eq: correlationId },
        entityId: { eq: entityId },
      },
      limit: 1,
    },
  );

  return (
    data.listAuditTrails?.items?.find(
      (item): item is { id: string } => Boolean(item?.id),
    ) ?? null
  );
};

export const createWebhookEventRecord = async ({
  event,
  rawBody,
}: {
  event: StripeEvent;
  rawBody: string;
}): Promise<string> => {
  const object = event.data?.object;
  const paymentIntentId =
    (typeof object?.id === 'string' && event.type.startsWith('payment_intent.') ? object.id : null) ||
    (typeof object?.payment_intent === 'string' ? object.payment_intent : null);
  const orderId =
    typeof object?.metadata?.orderId === 'string' ? object.metadata.orderId : null;

  const data = await gqlRequest<{ createWebhookEvent?: { id?: string | null } | null }>(
    `mutation CreateWebhookEvent($input: CreateWebhookEventInput!) {
      createWebhookEvent(input: $input) { id }
    }`,
    {
      input: {
        providerName: 'STRIPE',
        eventId: event.id,
        eventType: event.type,
        orderId,
        paymentIntentId,
        processingStatus: 'RECEIVED',
        processingAttempts: 0,
        receivedAt: nowIso(),
        payloadSnapshot: rawBody,
      },
    },
  );

  const createdId = data.createWebhookEvent?.id ?? null;
  if (!createdId) {
    throw new Error('Unable to persist webhook event');
  }

  return createdId;
};

export const updateWebhookProcessing = async (
  webhookEventId: string,
  input: {
    processingStatus: 'PROCESSING' | 'PROCESSED' | 'FAILED' | 'DEAD_LETTERED';
    processingAttempts: number;
    processedAt?: string;
    deadLetteredAt?: string;
    processingError?: string;
  },
): Promise<void> => {
  await gqlRequest(
    `mutation UpdateWebhookEvent($input: UpdateWebhookEventInput!) {
      updateWebhookEvent(input: $input) { id }
    }`,
    {
      input: {
        id: webhookEventId,
        ...input,
      },
    },
  );
};

const resolveOrderIdByPaymentIntent = async (paymentIntentId: string): Promise<string | null> => {
  const data = await gqlRequest<{
    listOrders?: { items?: Array<{ id?: string | null } | null> | null } | null;
  }>(
    `query FindOrderByPaymentIntent($filter: ModelOrderFilterInput, $limit: Int) {
      listOrders(filter: $filter, limit: $limit) { items { id } }
    }`,
    {
      filter: { paymentIntentId: { eq: paymentIntentId } },
      limit: 1,
    },
  );

  const item = data.listOrders?.items?.find((candidate) => Boolean(candidate?.id));
  return item?.id ?? null;
};

export const resolveOrderIdForPlan = async ({
  orderIdHint,
  paymentIntentId,
}: {
  orderIdHint?: string;
  paymentIntentId?: string;
}): Promise<string | null> => {
  if (orderIdHint) return orderIdHint;
  if (!paymentIntentId) return null;
  return resolveOrderIdByPaymentIntent(paymentIntentId);
};

export const applyOrderFinancialPatch = async (
  orderId: string,
  patch: OrderFinancialPatch,
): Promise<void> => {
  await gqlRequest(
    `mutation UpdateOrderFinancial($input: UpdateOrderInput!) {
      updateOrder(input: $input) { id }
    }`,
    {
      input: {
        id: orderId,
        ...patch,
      },
    },
  );
};

const mapEventToTransactionType = (
  eventType: string,
):
  | 'PAYMENT_AUTHORIZED'
  | 'PAYMENT_CAPTURED'
  | 'PAYMENT_FAILED'
  | 'REFUND_SUCCEEDED'
  | 'REFUND_CREATED'
  | 'TRANSFER_CREATED'
  | 'PAYOUT_PAID'
  | 'PAYOUT_FAILED'
  | null => {
  switch (eventType) {
    case 'payment_intent.amount_capturable_updated':
      return 'PAYMENT_AUTHORIZED';
    case 'payment_intent.succeeded':
      return 'PAYMENT_CAPTURED';
    case 'payment_intent.payment_failed':
      return 'PAYMENT_FAILED';
    case 'charge.refunded':
      return 'REFUND_SUCCEEDED';
    case 'transfer.created':
      return 'TRANSFER_CREATED';
    case 'payout.paid':
      return 'PAYOUT_PAID';
    case 'payout.failed':
      return 'PAYOUT_FAILED';
    default:
      return null;
  }
};

const resolveAmountCents = (event: StripeEvent): number | null => {
  const object = event.data?.object;
  if (!object) return null;

  if (typeof object.amount_received === 'number') return Math.round(object.amount_received);
  if (typeof object.amount_capturable === 'number') return Math.round(object.amount_capturable);
  if (typeof object.amount_refunded === 'number') return Math.round(object.amount_refunded);
  if (typeof object.amount === 'number') return Math.round(object.amount);

  return null;
};

export const createPaymentTransactionForEvent = async ({
  orderId,
  event,
}: {
  orderId: string;
  event: StripeEvent;
}): Promise<void> => {
  const transactionType = mapEventToTransactionType(event.type);
  if (!transactionType) return;

  const existingTransaction = await findPaymentTransactionByExternalId(event.id);
  if (existingTransaction?.id) {
    return;
  }

  const object = event.data?.object;
  const paymentIntentId =
    (typeof object?.id === 'string' && event.type.startsWith('payment_intent.') ? object.id : null) ||
    (typeof object?.payment_intent === 'string' ? object.payment_intent : null);

  await gqlRequest(
    `mutation CreatePaymentTransaction($input: CreatePaymentTransactionInput!) {
      createPaymentTransaction(input: $input) { id }
    }`,
    {
      input: {
        orderId,
        providerName: 'STRIPE',
        transactionType,
        externalId: event.id,
        paymentIntentId,
        transferId: typeof object?.transfer === 'string' ? object.transfer : null,
        payoutId:
          event.type.startsWith('payout.') && typeof object?.id === 'string'
            ? object.id
            : null,
        idempotencyKey: `stripe_event:${event.id}`,
        amountCents: resolveAmountCents(event),
        currency: typeof object?.currency === 'string' ? object.currency.toUpperCase() : 'MXN',
        status: typeof object?.status === 'string' ? object.status : event.type,
        payloadSnapshot: JSON.stringify(event),
        occurredAt:
          typeof event.created === 'number'
            ? new Date(event.created * 1000).toISOString()
            : nowIso(),
        processedAt: nowIso(),
      },
    },
  );
};

export const createAuditTrailForEvent = async ({
  orderId,
  event,
}: {
  orderId: string;
  event: StripeEvent;
}): Promise<void> => {
  const existingAuditTrail = await findAuditTrailByCorrelationId({
    correlationId: event.id,
    entityId: orderId,
  });

  if (existingAuditTrail?.id) {
    return;
  }

  await gqlRequest(
    `mutation CreateAuditTrail($input: CreateAuditTrailInput!) {
      createAuditTrail(input: $input) { id }
    }`,
    {
      input: {
        actorType: 'SYSTEM',
        actorId: 'stripeWebhook',
        entityType: 'ORDER',
        entityId: orderId,
        actionType: `STRIPE_${event.type.toUpperCase().replace(/\./g, '_')}`,
        correlationId: event.id,
        afterSnapshot: JSON.stringify(event.data?.object ?? {}),
        createdAtUtc: nowIso(),
      },
    },
  );
};

export const buildOrderPatchFromStripeEvent = (event: StripeEvent): StripePatchPlan | null => {
  const object = event.data?.object;
  if (!object) return null;

  const metadataOrderId =
    typeof object.metadata?.orderId === 'string' ? object.metadata.orderId : undefined;

  switch (event.type) {
    case 'payment_intent.amount_capturable_updated': {
      if (typeof object.id !== 'string') return null;
      return {
        orderIdHint: metadataOrderId,
        paymentIntentId: object.id,
        patch: {
          paymentIntentId: object.id,
          paymentStatus: 'AUTHORIZED',
          currency: typeof object.currency === 'string' ? object.currency.toUpperCase() : 'MXN',
          amountAuthorizedCents:
            typeof object.amount_capturable === 'number' ? Math.round(object.amount_capturable) : null,
          refundStatus: 'NONE',
          payoutStatus: 'NOT_REQUESTED',
        },
      };
    }

    case 'payment_intent.succeeded': {
      if (typeof object.id !== 'string') return null;
      return {
        orderIdHint: metadataOrderId,
        paymentIntentId: object.id,
        patch: {
          paymentIntentId: object.id,
          paymentStatus: 'CAPTURED',
          currency: typeof object.currency === 'string' ? object.currency.toUpperCase() : 'MXN',
          amountCapturedCents:
            typeof object.amount_received === 'number' ? Math.round(object.amount_received) : null,
          paymentCapturedAt: nowIso(),
          payoutStatus: 'PENDING',
        },
      };
    }

    case 'payment_intent.payment_failed': {
      if (typeof object.id !== 'string') return null;
      return {
        orderIdHint: metadataOrderId,
        paymentIntentId: object.id,
        patch: {
          paymentIntentId: object.id,
          paymentStatus: 'FAILED',
          payoutStatus: 'NOT_REQUESTED',
        },
      };
    }

    case 'payment_intent.canceled': {
      if (typeof object.id !== 'string') return null;
      return {
        orderIdHint: metadataOrderId,
        paymentIntentId: object.id,
        patch: {
          paymentIntentId: object.id,
          paymentStatus: 'CANCELED',
          currency: typeof object.currency === 'string' ? object.currency.toUpperCase() : 'MXN',
          amountAuthorizedCents: null,
          amountCapturedCents: null,
          paymentCapturedAt: null,
          payoutStatus: 'NOT_REQUESTED',
          refundStatus: 'NONE',
        },
      };
    }

    case 'charge.refunded': {
      const paymentIntentId =
        typeof object.payment_intent === 'string' ? object.payment_intent : undefined;
      if (!paymentIntentId) return null;

      const refunded = typeof object.amount_refunded === 'number' ? Math.round(object.amount_refunded) : null;
      const charged = typeof object.amount === 'number' ? Math.round(object.amount) : null;
      const isFull = refunded != null && charged != null && refunded >= charged;

      return {
        orderIdHint: metadataOrderId,
        paymentIntentId,
        patch: {
          paymentIntentId,
          refundAmountCents: refunded,
          refundStatus: isFull ? 'SUCCEEDED' : 'PARTIAL',
          paymentStatus: isFull ? 'REFUNDED' : 'PARTIALLY_REFUNDED',
        },
      };
    }

    case 'transfer.created': {
      const paymentIntentId =
        typeof object.metadata?.paymentIntentId === 'string'
          ? object.metadata.paymentIntentId
          : undefined;
      return {
        orderIdHint: metadataOrderId,
        paymentIntentId,
        patch: {
          transferId: typeof object.id === 'string' ? object.id : null,
          payoutStatus: 'PENDING',
        },
      };
    }

    case 'payout.paid': {
      return {
        orderIdHint: metadataOrderId,
        paymentIntentId:
          typeof object.metadata?.paymentIntentId === 'string'
            ? object.metadata.paymentIntentId
            : undefined,
        patch: {
          payoutStatus: 'PAID',
          payoutId: typeof object.id === 'string' ? object.id : null,
        },
      };
    }

    case 'payout.failed': {
      return {
        orderIdHint: metadataOrderId,
        paymentIntentId:
          typeof object.metadata?.paymentIntentId === 'string'
            ? object.metadata.paymentIntentId
            : undefined,
        patch: {
          payoutStatus: 'FAILED',
          payoutId: typeof object.id === 'string' ? object.id : null,
        },
      };
    }

    default:
      return null;
  }
};

export type ProviderStripeUpdate = {
  providerId: string;
  stripeAccountStatus: string;
  stripeChargesEnabled: boolean;
  stripePayoutsEnabled: boolean;
  stripeDetailsSubmitted: boolean;
  stripeExternalAccountLast4?: string | null;
  stripeOnboardingCompletedAt?: string | null;
};

export const findProviderByStripeAccountId = async (
  stripeAccountId: string,
): Promise<{ id: string; userId?: string | null } | null> => {
  const data = await gqlRequest<{
    listProviders?: {
      items?: Array<{ id?: string | null; userId?: string | null } | null> | null;
    } | null;
  }>(
    `query FindProviderByStripeAccount($filter: ModelProviderFilterInput, $limit: Int) {
      listProviders(filter: $filter, limit: $limit) {
        items { id userId }
      }
    }`,
    {
      filter: { stripeAccountId: { eq: stripeAccountId } },
      limit: 1,
    },
  );

  const item = data.listProviders?.items?.find((i): i is { id: string; userId?: string | null } => Boolean(i?.id));
  return item ?? null;
};

export const updateProviderStripeStatus = async (
  providerId: string,
  update: {
    stripeAccountStatus: string;
    stripeChargesEnabled: boolean;
    stripePayoutsEnabled: boolean;
    stripeDetailsSubmitted: boolean;
    stripeExternalAccountLast4?: string | null;
    stripeOnboardingCompletedAt?: string | null;
  },
): Promise<void> => {
  await gqlRequest(
    `mutation UpdateProviderStripe($input: UpdateProviderInput!) {
      updateProvider(input: $input) { id }
    }`,
    {
      input: {
        id: providerId,
        ...update,
      },
    },
  );
};

export const updatePayoutRecord = async (
  transferId: string,
  update: {
    status: string;
    payoutId?: string | null;
    paidAt?: string | null;
    failureCode?: string | null;
    failureReason?: string | null;
  },
): Promise<void> => {
  const existing = await gqlRequest<{
    listPayouts?: {
      items?: Array<{ id?: string | null } | null> | null;
    } | null;
  }>(
    `query FindPayoutByTransfer($filter: ModelPayoutFilterInput, $limit: Int) {
      listPayouts(filter: $filter, limit: $limit) {
        items { id }
      }
    }`,
    {
      filter: { transferId: { eq: transferId } },
      limit: 1,
    },
  );

  const payoutId = existing.listPayouts?.items?.find((i): i is { id: string } => Boolean(i?.id))?.id;
  if (!payoutId) return;

  await gqlRequest(
    `mutation UpdatePayout($input: UpdatePayoutInput!) {
      updatePayout(input: $input) { id }
    }`,
    {
      input: {
        id: payoutId,
        ...update,
      },
    },
  );
};

// ─── Dispute handling ─────────────────────────────────────────────────────

export type DisputeStripeEventObject = {
  id: string;
  charge?: string;
  payment_intent?: string;
  amount?: number;
  currency?: string;
  reason?: string;
  status?: string;
  evidence_details?: {
    due_by?: number;
    has_evidence?: boolean;
    submission_count?: number;
  };
  evidence?: Record<string, unknown>;
};

const mapDisputeStatus = (stripeStatus: string): string => {
  switch (stripeStatus) {
    case 'needs_response':
      return 'NEEDS_RESPONSE';
    case 'under_review':
      return 'UNDER_REVIEW';
    case 'won':
      return 'WON';
    case 'lost':
      return 'LOST';
    case 'warning_closed':
      return 'WARNING_CLOSED';
    case 'warning_needs_response':
      return 'WARNING_NEEDS_RESPONSE';
    case 'warning_under_review':
      return 'WARNING_UNDER_REVIEW';
    default:
      return 'NEEDS_RESPONSE';
  }
};

const mapDisputeToPaymentStatus = (stripeStatus: string): string | null => {
  switch (stripeStatus) {
    case 'needs_response':
    case 'warning_needs_response':
      return 'DISPUTE_OPEN';
    case 'under_review':
    case 'warning_under_review':
      return 'DISPUTE_UNDER_REVIEW';
    case 'won':
    case 'warning_closed':
      return 'DISPUTE_WON';
    case 'lost':
      return 'DISPUTE_LOST';
    default:
      return null;
  }
};

const mapDisputeEventToTransactionType = (eventType: string): string | null => {
  switch (eventType) {
    case 'charge.dispute.created':
      return 'DISPUTE_OPENED';
    case 'charge.dispute.updated':
      return 'DISPUTE_UPDATED';
    case 'charge.dispute.closed':
      return 'DISPUTE_CLOSED';
    case 'charge.dispute.funds_withdrawn':
      return 'DISPUTE_FUNDS_WITHDRAWN';
    case 'charge.dispute.funds_reinstated':
      return 'DISPUTE_FUNDS_REINSTATED';
    default:
      return null;
  }
};

export const buildDisputePatchFromStripeEvent = (event: StripeEvent): StripePatchPlan | null => {
  const object = event.data?.object as DisputeStripeEventObject | undefined;
  if (!object?.id) return null;

  const paymentIntentId = object.payment_intent ?? null;
  const amount = typeof object.amount === 'number' ? Math.round(object.amount) : null;
  const currency = typeof object.currency === 'string' ? object.currency.toUpperCase() : 'MXN';
  const stripeStatus = typeof object.status === 'string' ? object.status : '';
  const paymentStatus = mapDisputeToPaymentStatus(stripeStatus);
  const isLost = stripeStatus === 'lost';
  const isClosed = event.type === 'charge.dispute.closed';

  const internalStatus = mapDisputeStatus(stripeStatus) as OrderFinancialPatch['disputeStatus'];
  const patch: OrderFinancialPatch = {
    paymentIntentId: paymentIntentId ?? undefined,
    disputeId: object.id,
    disputeStatus: internalStatus,
  };

  if (paymentStatus) {
    patch.paymentStatus = paymentStatus as OrderFinancialPatch['paymentStatus'];
  }

  if (amount != null) {
    patch.disputeAmountCents = amount;
  }

  if (isLost) {
    patch.disputeLostAmountCents = amount;
    patch.orderCompromised = true;
  }

  if (isClosed && !isLost) {
    patch.disputeLostAmountCents = 0;
    patch.orderCompromised = false;
  }

  return {
    orderIdHint: undefined,
    paymentIntentId: paymentIntentId ?? undefined,
    patch,
  };
};

const findDisputeRecord = async (stripeDisputeId: string): Promise<{ id: string } | null> => {
  const data = await gqlRequest<{
    listDisputes?: { items?: Array<{ id?: string | null } | null> | null } | null;
  }>(
    `query FindDispute($filter: ModelDisputeFilterInput, $limit: Int) {
      listDisputes(filter: $filter, limit: $limit) { items { id } }
    }`,
    {
      filter: { stripeDisputeId: { eq: stripeDisputeId } },
      limit: 1,
    },
  );
  const item = data.listDisputes?.items?.find((i): i is { id: string } => Boolean(i?.id));
  return item ?? null;
};

export const createOrUpdateDisputeRecord = async ({
  event,
  orderId,
}: {
  event: StripeEvent;
  orderId?: string | null;
}): Promise<string | null> => {
  const object = event.data?.object as DisputeStripeEventObject | undefined;
  if (!object?.id) return null;

  const existingDispute = await findDisputeRecord(object.id);
  const stripeStatus = typeof object.status === 'string' ? object.status : '';
  const isLost = stripeStatus === 'lost';
  const amount = typeof object.amount === 'number' ? Math.round(object.amount) : 0;
  const currency = typeof object.currency === 'string' ? object.currency.toUpperCase() : 'MXN';
  const evidenceDueBy =
    typeof object.evidence_details?.due_by === 'number'
      ? new Date(object.evidence_details.due_by * 1000).toISOString()
      : null;
  const hasEvidence = Boolean(object.evidence_details?.has_evidence);

  const input = {
    stripeDisputeId: object.id,
    chargeId: object.charge ?? null,
    paymentIntentId: object.payment_intent ?? null,
    orderId: orderId ?? null,
    amountCents: amount,
    currency,
    reason: object.reason ?? null,
    status: mapDisputeStatus(stripeStatus),
    evidenceSubmitted: hasEvidence,
    evidenceDueBy,
    createdAt:
      event.type === 'charge.dispute.created' ? new Date().toISOString() : undefined,
    resolvedAt:
      event.type === 'charge.dispute.closed' ? new Date().toISOString() : undefined,
    finalOutcome: event.type === 'charge.dispute.closed' ? stripeStatus : null,
    orderCompromised: isLost,
    lostAmountCents: isLost ? amount : null,
  };

  if (existingDispute?.id) {
    const { createdAt: _createdAt, ...updateInput } = input;
    await gqlRequest(
      `mutation UpdateDispute($input: UpdateDisputeInput!) {
        updateDispute(input: $input) { id }
      }`,
      { input: { id: existingDispute.id, ...updateInput } },
    );
    return existingDispute.id;
  }

  const data = await gqlRequest<{ createDispute?: { id?: string | null } | null }>(
    `mutation CreateDispute($input: CreateDisputeInput!) {
      createDispute(input: $input) { id }
    }`,
    { input },
  );

  return data.createDispute?.id ?? null;
};

export const createDisputeTransactionRecord = async ({
  orderId,
  event,
}: {
  orderId: string;
  event: StripeEvent;
}): Promise<void> => {
  const transactionType = mapDisputeEventToTransactionType(event.type);
  if (!transactionType) return;

  const existingTransaction = await findPaymentTransactionByExternalId(event.id);
  if (existingTransaction?.id) return;

  const object = event.data?.object as DisputeStripeEventObject | undefined;
  const amount = typeof object?.amount === 'number' ? Math.round(object.amount) : null;
  const currency = typeof object?.currency === 'string' ? object.currency.toUpperCase() : 'MXN';

  await gqlRequest(
    `mutation CreatePaymentTransaction($input: CreatePaymentTransactionInput!) {
      createPaymentTransaction(input: $input) { id }
    }`,
    {
      input: {
        orderId,
        providerName: 'STRIPE',
        transactionType,
        externalId: event.id,
        paymentIntentId: object?.payment_intent ?? null,
        chargeId: object?.charge ?? null,
        disputeId: object?.id ?? null,
        idempotencyKey: `stripe_event:${event.id}`,
        amountCents: amount,
        currency,
        status: object?.status ?? event.type,
        payloadSnapshot: JSON.stringify(event),
        occurredAt:
          typeof event.created === 'number'
            ? new Date(event.created * 1000).toISOString()
            : nowIso(),
        processedAt: nowIso(),
      },
    },
  );
};

export const buildProviderUpdateFromAccountEvent = (
  event: StripeEvent,
): Omit<ProviderStripeUpdate, 'providerId'> | null => {
  const object = event.data?.object;
  if (!object) return null;

  const chargesEnabled = typeof (object as Record<string, unknown>).charges_enabled === 'boolean'
    ? (object as Record<string, unknown>).charges_enabled as boolean
    : false;
  const payoutsEnabled = typeof (object as Record<string, unknown>).payouts_enabled === 'boolean'
    ? (object as Record<string, unknown>).payouts_enabled as boolean
    : false;
  const detailsSubmitted = typeof (object as Record<string, unknown>).details_submitted === 'boolean'
    ? (object as Record<string, unknown>).details_submitted as boolean
    : false;

  let accountStatus = 'PENDING_VERIFICATION';
  if (chargesEnabled && payoutsEnabled) {
    accountStatus = 'ACTIVE';
  } else if (detailsSubmitted) {
    accountStatus = 'VERIFIED';
  }

  const externalAccounts = (object as Record<string, unknown>).external_accounts as
    | { data?: Array<{ last4?: string }> }
    | undefined;
  const externalAccountLast4 = externalAccounts?.data?.[0]?.last4 ?? null;

  return {
    stripeAccountStatus: accountStatus,
    stripeChargesEnabled: chargesEnabled,
    stripePayoutsEnabled: payoutsEnabled,
    stripeDetailsSubmitted: detailsSubmitted,
    stripeExternalAccountLast4: externalAccountLast4,
    stripeOnboardingCompletedAt: detailsSubmitted ? nowIso() : null,
  };
};
