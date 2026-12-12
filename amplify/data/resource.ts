import { type ClientSchema, defineData, a } from '@aws-amplify/backend';
import { sendSecureChatMessage } from '../functions/sendSecureChatMessage/resource';

const schema = a.schema({

  OrderStatus: a.enum([
    'SCHEDULED',
    'PENDING',
    'ACCEPTED',
    'ARRIVED',
    'IN_PROGRESS',
    'COMPLETED',
    'CANCELLED',
  ]),

  PaymentStatus: a.enum([
    'REQUIRES_PAYMENT_METHOD',
    'REQUIRES_ACTION',
    'AUTHORIZED',
    'CAPTURED',
    'FAILED',
    'CANCELED',
    'REFUNDED',
    'PARTIALLY_REFUNDED',
    'DISPUTE_OPEN',
    'DISPUTE_UNDER_REVIEW',
    'DISPUTE_WON',
    'DISPUTE_LOST',
  ]),

  DisputeStatus: a.enum([
    'NEEDS_RESPONSE',
    'UNDER_REVIEW',
    'WON',
    'LOST',
    'WARNING_CLOSED',
    'WARNING_NEEDS_RESPONSE',
    'WARNING_UNDER_REVIEW',
  ]),

  PayoutStatus: a.enum([
    'NOT_REQUESTED',
    'PENDING',
    'IN_TRANSIT',
    'PAID',
    'FAILED',
  ]),

  RefundStatus: a.enum([
    'NONE',
    'PENDING',
    'SUCCEEDED',
    'FAILED',
    'PARTIAL',
  ]),

  PaymentTransactionType: a.enum([
    'PAYMENT_INTENT_CREATED',
    'PAYMENT_AUTHORIZED',
    'PAYMENT_CAPTURED',
    'PAYMENT_FAILED',
    'REFUND_CREATED',
    'REFUND_SUCCEEDED',
    'REFUND_FAILED',
    'DISPUTE_OPENED',
    'DISPUTE_UPDATED',
    'DISPUTE_CLOSED',
    'DISPUTE_FUNDS_WITHDRAWN',
    'DISPUTE_FUNDS_REINSTATED',
    'TRANSFER_CREATED',
    'PAYOUT_CREATED',
    'PAYOUT_PAID',
    'PAYOUT_FAILED',
  ]),

  LedgerEntryType: a.enum([
    'DEBIT',
    'CREDIT',
  ]),

  LedgerReferenceType: a.enum([
    'ORDER',
    'PAYMENT_INTENT',
    'CHARGE',
    'REFUND',
    'DISPUTE',
    'TRANSFER',
    'PAYOUT',
    'WEBHOOK_EVENT',
  ]),

  PayoutChannelStatus: a.enum([
    'NOT_REQUESTED',
    'PENDING',
    'IN_TRANSIT',
    'PAID',
    'FAILED',
    'CANCELED',
  ]),

  WebhookProcessingStatus: a.enum([
    'RECEIVED',
    'PROCESSING',
    'PROCESSED',
    'FAILED',
    'DEAD_LETTERED',
  ]),

  MessageSenderRole: a.enum([
    'PASSENGER',
    'DRIVER',
    'PROVIDER',
  ]),

  // ─── Perfil de usuario ────────────────────────────────────────────────────
  User: a
    .model({
      username: a.string().required(),
      email: a.string(),
    })
    .authorization((allow) => [
      allow.publicApiKey(),
      allow.authenticated(),
    ]),

  // ─── Registro de conductores ──────────────────────────────────────────────
  Provider: a
    .model({
      email: a.email().required(),
      username: a.string().required(),
      status: a.string().required(),
      phone: a.string(),
      city: a.string(),
      curp: a.string(),
      vehicleModel: a.string(),
      vehiclePlate: a.string(),
      vehicleTier: a.string(),
      earningsMultiplier: a.float(),
      profilePhotoUri: a.string(),
      licensePhotoUri: a.string(),
      circulationCardPhotoUri: a.string(),
      reviewedAt: a.datetime(),
      rejectionReason: a.string(),
      userId: a.id().required(),
      statusIndex: a.string(),
      stripeAccountId: a.string(),
      stripeAccountStatus: a.string(),
      stripeChargesEnabled: a.boolean(),
      stripePayoutsEnabled: a.boolean(),
      stripeDetailsSubmitted: a.boolean(),
      stripeExternalAccountLast4: a.string(),
      stripeOnboardingCompletedAt: a.datetime(),
      pendingPayoutCents: a.integer(),
      lastPayoutAt: a.datetime(),
      totalEarningsCents: a.integer(),
    })
    .authorization((allow) => [
      allow.publicApiKey(),
      allow.authenticated(),
    ]),

  // ─── Vehículo / conductor ─────────────────────────────────────────────────
  Car: a
    .model({
      type: a.string().required(),
      latitude: a.float(),
      longitude: a.float(),
      heading: a.float(),
      isActive: a.boolean().required(),
      userId: a.id().required(),
      orderID: a.id(),
    })
    .authorization((allow) => [
      allow.publicApiKey(),
      allow.authenticated(),
    ]),

  // ─── Pedido de viaje ──────────────────────────────────────────────────────
  // El índice byUserIdAndCreatedAt se usa para listar el historial del usuario
  // en orden cronológico real (DynamoDB Query, no Scan). Cualquier flujo que
  // cree Order debe setear userId y createdAtKey (ISO 8601) correctamente.
  Order: a
    .model({
      type: a.string().required(),
      status: a.ref('OrderStatus').required(),
      fareTotal: a.float().required(),
      baseFare: a.float().required(),
      multiplierApplied: a.float().required(),
      distance: a.float().required(),
      originAddress: a.string(),
      destAddress: a.string(),
      originLatitude: a.float().required(),
      originLongitude: a.float().required(),
      destLatitude: a.float().required(),
      destLongitude: a.float().required(),
      passengerUsername: a.string().required(),
      preferences: a.string().array(),
      scheduledFor: a.datetime(),
      userId: a.id().required(),
      createdAtKey: a.string(),
      carId: a.id(),
      passengerRating: a.integer(),
      passengerComment: a.string(),
      passengerReviewedAt: a.datetime(),
      providerRating: a.integer(),
      providerComment: a.string(),
      providerReviewedAt: a.datetime(),
      tipAmount: a.float(),
      paymentProvider: a.string(),
      paymentIntentId: a.string(),
      paymentStatus: a.ref('PaymentStatus'),
      currency: a.string(),
      amountAuthorizedCents: a.integer(),
      amountCapturedCents: a.integer(),
      platformFeeAmountCents: a.integer(),
      providerEarningsAmountCents: a.integer(),
      transferId: a.string(),
      payoutStatus: a.ref('PayoutStatus'),
      payoutId: a.string(),
      refundAmountCents: a.integer(),
      refundStatus: a.ref('RefundStatus'),
      paymentCapturedAt: a.datetime(),
      disputeId: a.string(),
      disputeStatus: a.ref('DisputeStatus'),
      disputeAmountCents: a.integer(),
      disputeLostAmountCents: a.integer(),
      orderCompromised: a.boolean(),
    })
    .secondaryIndexes((index) => [
      index('userId')
        .sortKeys(['createdAtKey'])
        .name('byUserIdAndCreatedAt')
        .queryField('ordersByUserIdAndCreatedAt'),
    ])
    .authorization((allow) => [
      allow.publicApiKey(),
      allow.authenticated(),
    ]),

  PaymentTransaction: a
    .model({
      orderId: a.id().required(),
      providerName: a.string().required(),
      transactionType: a.ref('PaymentTransactionType').required(),
      externalId: a.string(),
      paymentIntentId: a.string(),
      chargeId: a.string(),
      refundId: a.string(),
      disputeId: a.string(),
      transferId: a.string(),
      payoutId: a.string(),
      idempotencyKey: a.string(),
      amountCents: a.integer(),
      currency: a.string(),
      status: a.string(),
      payloadSnapshot: a.string(),
      occurredAt: a.datetime(),
      processedAt: a.datetime(),
    })
    .authorization((allow) => [
      allow.publicApiKey(),
      allow.authenticated(),
    ]),

  LedgerEntry: a
    .model({
      orderId: a.id(),
      accountCode: a.string().required(),
      entryType: a.ref('LedgerEntryType').required(),
      amountCents: a.integer().required(),
      currency: a.string().required(),
      referenceType: a.ref('LedgerReferenceType').required(),
      referenceId: a.string().required(),
      idempotencyKey: a.string().required(),
      correlationId: a.string(),
      description: a.string(),
      occurredAt: a.datetime().required(),
      recordedAt: a.datetime(),
    })
    .authorization((allow) => [
      allow.publicApiKey(),
      allow.authenticated(),
    ]),

  Payout: a
    .model({
      providerUserId: a.id().required(),
      orderId: a.id(),
      transferId: a.string(),
      payoutId: a.string(),
      destinationAccountId: a.string(),
      amountCents: a.integer().required(),
      currency: a.string().required(),
      status: a.ref('PayoutChannelStatus').required(),
      failureCode: a.string(),
      failureReason: a.string(),
      scheduledAt: a.datetime(),
      paidAt: a.datetime(),
    })
    .authorization((allow) => [
      allow.publicApiKey(),
      allow.authenticated(),
    ]),

  Dispute: a
    .model({
      stripeDisputeId: a.string().required(),
      chargeId: a.string(),
      paymentIntentId: a.string(),
      orderId: a.id(),
      amountCents: a.integer().required(),
      currency: a.string().required(),
      reason: a.string(),
      status: a.ref('DisputeStatus').required(),
      evidenceSubmitted: a.boolean().required(),
      evidenceDueBy: a.datetime(),
      createdAt: a.datetime(),
      resolvedAt: a.datetime(),
      finalOutcome: a.string(),
      orderCompromised: a.boolean().required(),
      lostAmountCents: a.integer(),
    })
    .authorization((allow) => [
      allow.publicApiKey(),
      allow.authenticated(),
    ]),

  WebhookEvent: a
    .model({
      providerName: a.string().required(),
      eventId: a.string().required(),
      eventType: a.string().required(),
      signature: a.string(),
      orderId: a.id(),
      paymentIntentId: a.string(),
      processingStatus: a.ref('WebhookProcessingStatus').required(),
      processingAttempts: a.integer(),
      deadLetteredAt: a.datetime(),
      receivedAt: a.datetime(),
      processedAt: a.datetime(),
      payloadSnapshot: a.string(),
      processingError: a.string(),
    })
    .authorization((allow) => [
      allow.publicApiKey(),
      allow.authenticated(),
    ]),

  AuditTrail: a
    .model({
      actorType: a.string().required(),
      actorId: a.string(),
      entityType: a.string().required(),
      entityId: a.string().required(),
      actionType: a.string().required(),
      beforeSnapshot: a.string(),
      afterSnapshot: a.string(),
      correlationId: a.string(),
      ipAddress: a.string(),
      userAgent: a.string(),
      createdAtUtc: a.datetime(),
    })
    .authorization((allow) => [
      allow.publicApiKey(),
      allow.authenticated(),
    ]),

  // ─── Chat del viaje (cifrado en cliente) ─────────────────────────────────
  // Seguridad fase 1: solo usuarios autenticados pueden leer/escribir mensajes.
  // Endurecimiento fase 2: restringir acceso por pertenencia al Order.
  Message: a
    .model({
      orderId: a.id().required(),
      senderId: a.id().required(),
      senderRole: a.ref('MessageSenderRole').required(),
      content: a.string().required(),
      iv: a.string().required(),
    })
    .authorization((allow) => [
      allow.authenticated(),
    ]),

  // ─── Notificaciones de admin ──────────────────────────────────────────────
  AdminNotification: a
    .model({
      type: a.string().required(),
      title: a.string().required(),
      message: a.string().required(),
      status: a.string().required(),
      providerId: a.id(),
      userId: a.id(),
    })
    .authorization((allow) => [
      allow.publicApiKey(),
      allow.authenticated(),
    ]),

  // ─── Lugares guardados del usuario ─────────────────────────────────────────
  SavedPlace: a
    .model({
      label: a.string().required(),
      address: a.string().required(),
      displayName: a.string(),
      latitude: a.float().required(),
      longitude: a.float().required(),
      icon: a.string(),
      userId: a.id().required(),
      sortIndex: a.integer(),
      createdAtKey: a.string(),
    })
    .secondaryIndexes((index) => [
      index('userId')
        .sortKeys(['sortIndex', 'createdAtKey'])
        .name('byUserIdAndSort')
        .queryField('savedPlacesByUserIdAndSort'),
    ])
    .authorization((allow) => [
      allow.owner(),
      allow.authenticated().to(['read']),
    ]),

  sendSecureChatMessage: a
    .mutation()
    .arguments({
      orderId: a.id().required(),
      senderRole: a.ref('MessageSenderRole').required(),
      content: a.string().required(),
      iv: a.string().required(),
    })
    .returns(a.ref('Message'))
    .authorization((allow) => [
      allow.authenticated(),
    ])
    .handler(a.handler.function(sendSecureChatMessage)),
});

export type Schema = ClientSchema<typeof schema>;

export const data = defineData({
  schema,
  authorizationModes: {
    defaultAuthorizationMode: 'userPool',
    apiKeyAuthorizationMode: {
      expiresInDays: 30,
    },
  },
});
