import {
  authorizeOrderPayment,
  captureOrderPayment,
  createAuditTrail,
  createLedgerEntriesBatch,
  createPaymentTransaction,
  createWebhookEvent,
  failOrderPayment,
  refundOrderPayment,
  updateOrderFinancialState,
  updateWebhookEventProcessing,
  type RefundStatus,
  type WebhookProcessingStatus,
} from './amplifyDataService';

const DEFAULT_PLATFORM_FEE_BPS = 1200; // 12.00%
const CURRENCY_MXN = 'MXN';

const nowIso = (): string => new Date().toISOString();

const assertPositiveAmount = (amountCents: number, fieldName: string): void => {
  if (!Number.isInteger(amountCents) || amountCents <= 0) {
    throw new Error(`${fieldName} debe ser un entero positivo en centavos`);
  }
};

const toFeeCents = (amountCents: number, feeBps = DEFAULT_PLATFORM_FEE_BPS): number => {
  return Math.max(0, Math.round((amountCents * feeBps) / 10000));
};

export interface AuthorizeOrderPaymentInput {
  orderId: string;
  paymentIntentId: string;
  amountAuthorizedCents: number;
  idempotencyKey: string;
  currency?: string;
}

export interface CaptureOrderPaymentInput {
  orderId: string;
  paymentIntentId: string;
  amountCapturedCents: number;
  idempotencyKey: string;
  currency?: string;
  transferId?: string | null;
  platformFeeBps?: number;
}

export interface CaptureOrderCashPaymentInput {
  orderId: string;
  amountCapturedCents: number;
  idempotencyKey: string;
  currency?: string;
}

export interface RefundOrderPaymentInput {
  orderId: string;
  paymentIntentId: string;
  refundAmountCents: number;
  refundStatus: RefundStatus;
  idempotencyKey: string;
  currency?: string;
}

export interface WebhookReceiptInput {
  providerName: string;
  eventId: string;
  eventType: string;
  signature?: string;
  orderId?: string;
  paymentIntentId?: string;
  payloadSnapshot?: string;
}

export interface InitializeOrderFinancialStateInput {
  orderId: string;
  paymentIntentId?: string | null;
  amountAuthorizedCents?: number | null;
  currency?: string;
  paymentProvider?: string;
  idempotencyKey: string;
}

export const recordOrderPaymentAuthorization = async ({
  orderId,
  paymentIntentId,
  amountAuthorizedCents,
  idempotencyKey,
  currency = CURRENCY_MXN,
}: AuthorizeOrderPaymentInput): Promise<void> => {
  assertPositiveAmount(amountAuthorizedCents, 'amountAuthorizedCents');

  await authorizeOrderPayment({
    orderId,
    paymentIntentId,
    amountAuthorizedCents,
    currency,
  });

  await createPaymentTransaction({
    orderId,
    providerName: 'STRIPE',
    transactionType: 'PAYMENT_AUTHORIZED',
    paymentIntentId,
    idempotencyKey,
    amountCents: amountAuthorizedCents,
    currency,
    status: 'AUTHORIZED',
    occurredAt: nowIso(),
    processedAt: nowIso(),
  });

  await createAuditTrail({
    actorType: 'SYSTEM',
    entityType: 'ORDER',
    entityId: orderId,
    actionType: 'PAYMENT_AUTHORIZED',
    correlationId: idempotencyKey,
    createdAtUtc: nowIso(),
  });
};

export const initializeOrderFinancialState = async ({
  orderId,
  paymentIntentId,
  amountAuthorizedCents,
  currency = CURRENCY_MXN,
  paymentProvider = 'STRIPE',
  idempotencyKey,
}: InitializeOrderFinancialStateInput): Promise<void> => {
  const normalizedIntent = paymentIntentId?.trim() ?? '';
  const normalizedAmount =
    typeof amountAuthorizedCents === 'number' && Number.isFinite(amountAuthorizedCents)
      ? Math.max(1, Math.round(amountAuthorizedCents))
      : null;

  if (normalizedIntent) {
    const amountForAuthorization = normalizedAmount ?? 1;

    await recordOrderPaymentAuthorization({
      orderId,
      paymentIntentId: normalizedIntent,
      amountAuthorizedCents: amountForAuthorization,
      currency,
      idempotencyKey,
    });
    return;
  }

  await updateOrderFinancialState({
    orderId,
    paymentProvider,
    paymentIntentId: null,
    paymentStatus: 'REQUIRES_PAYMENT_METHOD',
    currency,
    amountAuthorizedCents: normalizedAmount,
    amountCapturedCents: null,
    platformFeeAmountCents: null,
    providerEarningsAmountCents: null,
    transferId: null,
    payoutStatus: 'NOT_REQUESTED',
    payoutId: null,
    refundAmountCents: null,
    refundStatus: 'NONE',
    paymentCapturedAt: null,
  });

  await createAuditTrail({
    actorType: 'SYSTEM',
    entityType: 'ORDER',
    entityId: orderId,
    actionType: 'PAYMENT_INIT_REQUIRED_METHOD',
    correlationId: idempotencyKey,
    createdAtUtc: nowIso(),
  });
};

export const recordOrderPaymentCapture = async ({
  orderId,
  paymentIntentId,
  amountCapturedCents,
  idempotencyKey,
  currency = CURRENCY_MXN,
  transferId,
  platformFeeBps = DEFAULT_PLATFORM_FEE_BPS,
}: CaptureOrderPaymentInput): Promise<{
  platformFeeAmountCents: number;
  providerEarningsAmountCents: number;
}> => {
  assertPositiveAmount(amountCapturedCents, 'amountCapturedCents');

  const platformFeeAmountCents = toFeeCents(amountCapturedCents, platformFeeBps);
  const providerEarningsAmountCents = Math.max(0, amountCapturedCents - platformFeeAmountCents);

  await captureOrderPayment({
    orderId,
    paymentIntentId,
    amountAuthorizedCents: amountCapturedCents,
    amountCapturedCents,
    platformFeeAmountCents,
    providerEarningsAmountCents,
    transferId: transferId ?? null,
    currency,
  });

  await createPaymentTransaction({
    orderId,
    providerName: 'STRIPE',
    transactionType: 'PAYMENT_CAPTURED',
    paymentIntentId,
    transferId: transferId ?? undefined,
    idempotencyKey,
    amountCents: amountCapturedCents,
    currency,
    status: 'CAPTURED',
    occurredAt: nowIso(),
    processedAt: nowIso(),
  });

  await createLedgerEntriesBatch([
    {
      orderId,
      accountCode: 'customer_clearing',
      entryType: 'DEBIT',
      amountCents: amountCapturedCents,
      currency,
      referenceType: 'PAYMENT_INTENT',
      referenceId: paymentIntentId,
      idempotencyKey: `${idempotencyKey}:customer_clearing:debit`,
      correlationId: idempotencyKey,
      description: 'Cobro capturado al pasajero',
      occurredAt: nowIso(),
      recordedAt: nowIso(),
    },
    {
      orderId,
      accountCode: 'platform_revenue',
      entryType: 'CREDIT',
      amountCents: platformFeeAmountCents,
      currency,
      referenceType: 'ORDER',
      referenceId: orderId,
      idempotencyKey: `${idempotencyKey}:platform_revenue:credit`,
      correlationId: idempotencyKey,
      description: 'Comisión plataforma',
      occurredAt: nowIso(),
      recordedAt: nowIso(),
    },
    {
      orderId,
      accountCode: 'provider_payable',
      entryType: 'CREDIT',
      amountCents: providerEarningsAmountCents,
      currency,
      referenceType: 'ORDER',
      referenceId: orderId,
      idempotencyKey: `${idempotencyKey}:provider_payable:credit`,
      correlationId: idempotencyKey,
      description: 'Ganancia neta proveedor',
      occurredAt: nowIso(),
      recordedAt: nowIso(),
    },
  ]);
  await createAuditTrail({
    actorType: 'SYSTEM',
    entityType: 'ORDER',
    entityId: orderId,
    actionType: 'PAYMENT_CAPTURED',
    correlationId: idempotencyKey,
    createdAtUtc: nowIso(),
  });

  return {
    platformFeeAmountCents,
    providerEarningsAmountCents,
  };
};

export const recordOrderCancellationPenaltyCapture = async ({
  orderId,
  paymentIntentId,
  amountCapturedCents,
  idempotencyKey,
  currency = CURRENCY_MXN,
}: {
  orderId: string;
  paymentIntentId: string;
  amountCapturedCents: number;
  idempotencyKey: string;
  currency?: string;
}): Promise<void> => {
  await recordOrderPaymentCapture({
    orderId,
    paymentIntentId,
    amountCapturedCents,
    idempotencyKey,
    currency,
    platformFeeBps: 10000,
  });

  await createAuditTrail({
    actorType: 'SYSTEM',
    entityType: 'ORDER',
    entityId: orderId,
    actionType: 'PAYMENT_CANCELLATION_PENALTY_CAPTURED',
    correlationId: idempotencyKey,
    createdAtUtc: nowIso(),
  });
};

export const recordOrderCashPaymentCapture = async ({
  orderId,
  amountCapturedCents,
  idempotencyKey,
  currency = CURRENCY_MXN,
}: CaptureOrderCashPaymentInput): Promise<void> => {
  assertPositiveAmount(amountCapturedCents, 'amountCapturedCents');

  const platformFeeAmountCents = toFeeCents(amountCapturedCents);
  const providerEarningsAmountCents = Math.max(0, amountCapturedCents - platformFeeAmountCents);

  await updateOrderFinancialState({
    orderId,
    paymentProvider: 'CASH',
    paymentIntentId: null,
    paymentStatus: 'CAPTURED',
    currency,
    amountAuthorizedCents: amountCapturedCents,
    amountCapturedCents,
    platformFeeAmountCents,
    providerEarningsAmountCents,
    transferId: null,
    payoutStatus: 'NOT_REQUESTED',
    payoutId: null,
    refundAmountCents: null,
    refundStatus: 'NONE',
    paymentCapturedAt: nowIso(),
  });

  await createPaymentTransaction({
    orderId,
    providerName: 'CASH',
    transactionType: 'PAYMENT_CAPTURED',
    idempotencyKey,
    amountCents: amountCapturedCents,
    currency,
    status: 'CAPTURED',
    occurredAt: nowIso(),
    processedAt: nowIso(),
  });

  await createLedgerEntriesBatch([
    {
      orderId,
      accountCode: 'customer_clearing',
      entryType: 'DEBIT',
      amountCents: amountCapturedCents,
      currency,
      referenceType: 'ORDER',
      referenceId: orderId,
      idempotencyKey: `${idempotencyKey}:customer_clearing:debit`,
      correlationId: idempotencyKey,
      description: 'Cobro en efectivo registrado',
      occurredAt: nowIso(),
      recordedAt: nowIso(),
    },
    {
      orderId,
      accountCode: 'provider_payable',
      entryType: 'CREDIT',
      amountCents: providerEarningsAmountCents,
      currency,
      referenceType: 'ORDER',
      referenceId: orderId,
      idempotencyKey: `${idempotencyKey}:provider_payable:credit`,
      correlationId: idempotencyKey,
      description: 'Ganancia neta proveedor en efectivo',
      occurredAt: nowIso(),
      recordedAt: nowIso(),
    },
  ]);

  await createAuditTrail({
    actorType: 'SYSTEM',
    entityType: 'ORDER',
    entityId: orderId,
    actionType: 'PAYMENT_CAPTURED',
    correlationId: idempotencyKey,
    createdAtUtc: nowIso(),
  });
};

export const recordOrderPaymentFailure = async ({
  orderId,
  paymentIntentId,
  idempotencyKey,
  currency = CURRENCY_MXN,
}: {
  orderId: string;
  paymentIntentId?: string | null;
  idempotencyKey: string;
  currency?: string;
}): Promise<void> => {
  await failOrderPayment({
    orderId,
    paymentIntentId,
    currency,
  });

  await createPaymentTransaction({
    orderId,
    providerName: 'STRIPE',
    transactionType: 'PAYMENT_FAILED',
    paymentIntentId: paymentIntentId ?? undefined,
    idempotencyKey,
    currency,
    status: 'FAILED',
    occurredAt: nowIso(),
    processedAt: nowIso(),
  });

  await createAuditTrail({
    actorType: 'SYSTEM',
    entityType: 'ORDER',
    entityId: orderId,
    actionType: 'PAYMENT_FAILED',
    correlationId: idempotencyKey,
    createdAtUtc: nowIso(),
  });
};

export const recordOrderPaymentRefund = async ({
  orderId,
  paymentIntentId,
  refundAmountCents,
  refundStatus,
  idempotencyKey,
  currency = CURRENCY_MXN,
}: RefundOrderPaymentInput): Promise<void> => {
  assertPositiveAmount(refundAmountCents, 'refundAmountCents');

  await refundOrderPayment({
    orderId,
    paymentIntentId,
    refundAmountCents,
    refundStatus,
    currency,
  });

  await createPaymentTransaction({
    orderId,
    providerName: 'STRIPE',
    transactionType: refundStatus === 'SUCCEEDED' ? 'REFUND_SUCCEEDED' : 'REFUND_CREATED',
    paymentIntentId,
    idempotencyKey,
    amountCents: refundAmountCents,
    currency,
    status: refundStatus,
    occurredAt: nowIso(),
    processedAt: nowIso(),
  });

  await createLedgerEntryForRefund({
    orderId,
    paymentIntentId,
    refundAmountCents,
    idempotencyKey,
    currency,
  });

  await createAuditTrail({
    actorType: 'SYSTEM',
    entityType: 'ORDER',
    entityId: orderId,
    actionType: 'PAYMENT_REFUNDED',
    correlationId: idempotencyKey,
    createdAtUtc: nowIso(),
  });
};

const createLedgerEntryForRefund = async ({
  orderId,
  paymentIntentId,
  refundAmountCents,
  idempotencyKey,
  currency,
}: {
  orderId: string;
  paymentIntentId: string;
  refundAmountCents: number;
  idempotencyKey: string;
  currency: string;
}): Promise<void> => {
  await createLedgerEntriesBatch([
    {
      orderId,
      accountCode: 'refunds_payable',
      entryType: 'DEBIT',
      amountCents: refundAmountCents,
      currency,
      referenceType: 'REFUND',
      referenceId: paymentIntentId,
      idempotencyKey: `${idempotencyKey}:refunds_payable:debit`,
      correlationId: idempotencyKey,
      description: 'Obligación de reembolso',
      occurredAt: nowIso(),
      recordedAt: nowIso(),
    },
    {
      orderId,
      accountCode: 'customer_clearing',
      entryType: 'CREDIT',
      amountCents: refundAmountCents,
      currency,
      referenceType: 'REFUND',
      referenceId: paymentIntentId,
      idempotencyKey: `${idempotencyKey}:customer_clearing:credit`,
      correlationId: idempotencyKey,
      description: 'Reembolso aplicado al cliente',
      occurredAt: nowIso(),
      recordedAt: nowIso(),
    },
  ]);
};

export const recordWebhookEventReceived = async ({
  providerName,
  eventId,
  eventType,
  signature,
  orderId,
  paymentIntentId,
  payloadSnapshot,
}: WebhookReceiptInput): Promise<string> => {
  return createWebhookEvent({
    providerName,
    eventId,
    eventType,
    signature,
    orderId,
    paymentIntentId,
    processingStatus: 'RECEIVED',
    processingAttempts: 0,
    receivedAt: nowIso(),
    payloadSnapshot,
  });
};

export const markWebhookEventProcessing = async ({
  webhookEventId,
  processingStatus,
  processingAttempts,
  processingError,
}: {
  webhookEventId: string;
  processingStatus: WebhookProcessingStatus;
  processingAttempts: number;
  processingError?: string;
}): Promise<void> => {
  const now = nowIso();

  await updateWebhookEventProcessing({
    webhookEventId,
    processingStatus,
    processingAttempts,
    processingError,
    processedAt:
      processingStatus === 'PROCESSED' ||
      processingStatus === 'FAILED' ||
      processingStatus === 'DEAD_LETTERED'
        ? now
        : undefined,
    deadLetteredAt: processingStatus === 'DEAD_LETTERED' ? now : undefined,
  });
};

export const markOrderFinancialCanceled = async (
  orderId: string,
  idempotencyKey: string,
): Promise<void> => {
  await updateOrderFinancialState({
    orderId,
    paymentStatus: 'CANCELED',
    payoutStatus: 'NOT_REQUESTED',
  });

  await createAuditTrail({
    actorType: 'SYSTEM',
    entityType: 'ORDER',
    entityId: orderId,
    actionType: 'PAYMENT_CANCELED',
    correlationId: idempotencyKey,
    createdAtUtc: nowIso(),
  });
};
