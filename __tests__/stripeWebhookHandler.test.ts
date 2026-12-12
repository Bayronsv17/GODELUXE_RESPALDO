jest.mock('../amplify/functions/_shared/stripeFinancialSync', () => ({
  applyOrderFinancialPatch: jest.fn(),
  buildDisputePatchFromStripeEvent: jest.fn(),
  buildOrderPatchFromStripeEvent: jest.fn(),
  createAuditTrailForEvent: jest.fn(),
  createDisputeTransactionRecord: jest.fn(),
  createOrUpdateDisputeRecord: jest.fn(),
  createPaymentTransactionForEvent: jest.fn(),
  createWebhookEventRecord: jest.fn(),
  findWebhookByEventId: jest.fn(),
  getNextProcessingAttempt: jest.requireActual('../amplify/functions/_shared/stripeFinancialSync')
    .getNextProcessingAttempt,
  MAX_WEBHOOK_PROCESSING_ATTEMPTS: jest.requireActual(
    '../amplify/functions/_shared/stripeFinancialSync',
  ).MAX_WEBHOOK_PROCESSING_ATTEMPTS,
  resolveOrderIdForPlan: jest.fn(),
  shouldDeadLetter: jest.requireActual('../amplify/functions/_shared/stripeFinancialSync')
    .shouldDeadLetter,
  updateWebhookProcessing: jest.fn(),
}));

import { createHmac } from 'node:crypto';
type WebhookHandler = typeof import('../amplify/functions/stripeWebhook/handler').handler;
type SharedModule = typeof import('../amplify/functions/_shared/stripeFinancialSync');
type HandlerEvent = Parameters<WebhookHandler>[0];

let handler: WebhookHandler;
let mockedApplyOrderFinancialPatch: jest.MockedFunction<SharedModule['applyOrderFinancialPatch']>;
let mockedBuildDisputePatchFromStripeEvent: jest.MockedFunction<
  SharedModule['buildDisputePatchFromStripeEvent']
>;
let mockedBuildOrderPatchFromStripeEvent: jest.MockedFunction<
  SharedModule['buildOrderPatchFromStripeEvent']
>;
let mockedCreateAuditTrailForEvent: jest.MockedFunction<SharedModule['createAuditTrailForEvent']>;
let mockedCreateDisputeTransactionRecord: jest.MockedFunction<
  SharedModule['createDisputeTransactionRecord']
>;
let mockedCreateOrUpdateDisputeRecord: jest.MockedFunction<
  SharedModule['createOrUpdateDisputeRecord']
>;
let mockedCreatePaymentTransactionForEvent: jest.MockedFunction<
  SharedModule['createPaymentTransactionForEvent']
>;
let mockedCreateWebhookEventRecord: jest.MockedFunction<SharedModule['createWebhookEventRecord']>;
let mockedFindWebhookByEventId: jest.MockedFunction<SharedModule['findWebhookByEventId']>;
let mockedResolveOrderIdForPlan: jest.MockedFunction<SharedModule['resolveOrderIdForPlan']>;
let mockedUpdateWebhookProcessing: jest.MockedFunction<SharedModule['updateWebhookProcessing']>;

const loadModules = (): void => {
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_secret';
  jest.resetModules();

  const sharedModule = jest.requireMock(
    '../amplify/functions/_shared/stripeFinancialSync',
  ) as jest.Mocked<SharedModule>;
  handler = require('../amplify/functions/stripeWebhook/handler').handler as WebhookHandler;

  mockedApplyOrderFinancialPatch = sharedModule.applyOrderFinancialPatch;
  mockedBuildDisputePatchFromStripeEvent = sharedModule.buildDisputePatchFromStripeEvent;
  mockedBuildOrderPatchFromStripeEvent = sharedModule.buildOrderPatchFromStripeEvent;
  mockedCreateAuditTrailForEvent = sharedModule.createAuditTrailForEvent;
  mockedCreateDisputeTransactionRecord = sharedModule.createDisputeTransactionRecord;
  mockedCreateOrUpdateDisputeRecord = sharedModule.createOrUpdateDisputeRecord;
  mockedCreatePaymentTransactionForEvent = sharedModule.createPaymentTransactionForEvent;
  mockedCreateWebhookEventRecord = sharedModule.createWebhookEventRecord;
  mockedFindWebhookByEventId = sharedModule.findWebhookByEventId;
  mockedResolveOrderIdForPlan = sharedModule.resolveOrderIdForPlan;
  mockedUpdateWebhookProcessing = sharedModule.updateWebhookProcessing;
};

const buildSignedEvent = (payload: Record<string, unknown>): HandlerEvent => {
  const body = JSON.stringify(payload);
  const timestamp = '1717020000';
  const signature = createHmac('sha256', process.env.STRIPE_WEBHOOK_SECRET ?? '')
    .update(`${timestamp}.${body}`, 'utf8')
    .digest('hex');

  return {
    body,
    headers: {
      'stripe-signature': `t=${timestamp},v1=${signature}`,
    },
    isBase64Encoded: false,
    rawPath: '/stripe/webhook',
    requestContext: {
      accountId: '123456789012',
      apiId: 'api-id',
      domainName: 'example.com',
      domainPrefix: 'example',
      http: {
        method: 'POST',
        path: '/stripe/webhook',
        protocol: 'HTTP/1.1',
        sourceIp: '127.0.0.1',
        userAgent: 'jest',
      },
      requestId: 'request-id',
      routeKey: '$default',
      stage: '$default',
      time: '29/May/2026:23:59:00 +0000',
      timeEpoch: 1717020000000,
    },
    version: '2.0',
  };
};

describe('stripeWebhook handler', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    loadModules();
  });

  it('processes a valid signed event and persists financial side effects', async () => {
    const stripeEvent = {
      id: 'evt_success_1',
      type: 'payment_intent.succeeded',
      created: 1717020000,
      data: {
        object: {
          id: 'pi_123',
          currency: 'mxn',
          amount_received: 25000,
          metadata: { orderId: 'order-123' },
          status: 'succeeded',
        },
      },
    };

    mockedFindWebhookByEventId.mockResolvedValueOnce(null);
    mockedCreateWebhookEventRecord.mockResolvedValueOnce('webhook-123');
    mockedBuildOrderPatchFromStripeEvent.mockReturnValueOnce({
      orderIdHint: 'order-123',
      paymentIntentId: 'pi_123',
      patch: { paymentStatus: 'CAPTURED' },
    });
    mockedResolveOrderIdForPlan.mockResolvedValueOnce('order-123');

    const response = await handler(buildSignedEvent(stripeEvent));

    expect(response?.statusCode).toBe(200);
    expect(mockedCreateWebhookEventRecord).toHaveBeenCalledWith({
      event: stripeEvent,
      rawBody: JSON.stringify(stripeEvent),
    });
    expect(mockedUpdateWebhookProcessing).toHaveBeenNthCalledWith(1, 'webhook-123', {
      processingStatus: 'PROCESSING',
      processingAttempts: 1,
    });
    expect(mockedApplyOrderFinancialPatch).toHaveBeenCalledWith('order-123', {
      paymentStatus: 'CAPTURED',
    });
    expect(mockedCreatePaymentTransactionForEvent).toHaveBeenCalledWith({
      orderId: 'order-123',
      event: stripeEvent,
    });
    expect(mockedCreateAuditTrailForEvent).toHaveBeenCalledWith({
      orderId: 'order-123',
      event: stripeEvent,
    });
    expect(mockedUpdateWebhookProcessing).toHaveBeenNthCalledWith(2, 'webhook-123', {
      processingStatus: 'PROCESSED',
      processingAttempts: 1,
      processedAt: expect.any(String),
    });
  });

  it('retries failed events and dead-letters on the third failed attempt', async () => {
    const stripeEvent = {
      id: 'evt_fail_1',
      type: 'payment_intent.succeeded',
      created: 1717020000,
      data: {
        object: {
          id: 'pi_retry_123',
          currency: 'mxn',
          amount_received: 25000,
          metadata: { orderId: 'order-retry' },
          status: 'succeeded',
        },
      },
    };

    mockedFindWebhookByEventId.mockResolvedValueOnce({
      id: 'webhook-retry-123',
      processingStatus: 'FAILED',
      processingAttempts: 2,
    });
    mockedBuildOrderPatchFromStripeEvent.mockReturnValueOnce({
      orderIdHint: 'order-retry',
      paymentIntentId: 'pi_retry_123',
      patch: { paymentStatus: 'CAPTURED' },
    });
    mockedResolveOrderIdForPlan.mockResolvedValueOnce('order-retry');
    mockedApplyOrderFinancialPatch.mockRejectedValueOnce(new Error('simulated write failure'));

    const response = await handler(buildSignedEvent(stripeEvent));

    expect(response?.statusCode).toBe(500);
    expect(mockedCreateWebhookEventRecord).not.toHaveBeenCalled();
    expect(mockedUpdateWebhookProcessing).toHaveBeenNthCalledWith(1, 'webhook-retry-123', {
      processingStatus: 'PROCESSING',
      processingAttempts: 3,
    });
    expect(mockedUpdateWebhookProcessing).toHaveBeenNthCalledWith(2, 'webhook-retry-123', {
      processingStatus: 'DEAD_LETTERED',
      processingAttempts: 3,
      processedAt: expect.any(String),
      deadLetteredAt: expect.any(String),
      processingError: 'simulated write failure',
    });
  });

  it('rejects invalid signatures before touching persistence', async () => {
    const response = await handler({
      body: JSON.stringify({ id: 'evt_invalid', type: 'payment_intent.succeeded' }),
      headers: {
        'stripe-signature': 't=1717020000,v1=bad_signature',
      },
      isBase64Encoded: false,
      rawPath: '/stripe/webhook',
      requestContext: {
        accountId: '123456789012',
        apiId: 'api-id',
        domainName: 'example.com',
        domainPrefix: 'example',
        http: {
          method: 'POST',
          path: '/stripe/webhook',
          protocol: 'HTTP/1.1',
          sourceIp: '127.0.0.1',
          userAgent: 'jest',
        },
        requestId: 'request-id',
        routeKey: '$default',
        stage: '$default',
        time: '29/May/2026:23:59:00 +0000',
        timeEpoch: 1717020000000,
      },
      version: '2.0',
    });

    expect(response?.statusCode).toBe(400);
    expect(mockedFindWebhookByEventId).not.toHaveBeenCalled();
    expect(mockedCreateWebhookEventRecord).not.toHaveBeenCalled();
  });

  // ─── Dispute event tests ──────────────────────────────────────────────────

  describe('dispute events', () => {
    const buildDisputeEvent = (
      type: string,
      overrides?: Record<string, unknown>,
    ): Record<string, unknown> => ({
      id: `evt_dispute_${Date.now()}`,
      type,
      created: 1717020000,
      data: {
        object: {
          id: 'dp_test_dispute',
          object: 'dispute',
          charge: 'ch_test_charge',
          payment_intent: 'pi_test_dispute',
          amount: 15000,
          currency: 'mxn',
          reason: 'fraudulent',
          status: 'needs_response',
          evidence_details: {
            due_by: 1717106400,
            has_evidence: false,
            submission_count: 0,
          },
          metadata: {},
          ...overrides,
        },
      },
    });

    beforeEach(() => {
      mockedFindWebhookByEventId.mockResolvedValue(null);
      mockedCreateWebhookEventRecord.mockResolvedValue('webhook-dispute-123');
    });

    it('processes charge.dispute.created and patches order state', async () => {
      const stripeEvent = buildDisputeEvent('charge.dispute.created');

      mockedBuildDisputePatchFromStripeEvent.mockReturnValue({
        orderIdHint: undefined,
        paymentIntentId: 'pi_test_dispute',
        patch: {
          paymentIntentId: 'pi_test_dispute',
          paymentStatus: 'DISPUTE_OPEN',
          disputeId: 'dp_test_dispute',
          disputeStatus: 'NEEDS_RESPONSE',
          disputeAmountCents: 15000,
        },
      });
      mockedResolveOrderIdForPlan.mockResolvedValue('order-dispute-123');

      const response = await handler(buildSignedEvent(stripeEvent));

      expect(response?.statusCode).toBe(200);
      expect(mockedBuildDisputePatchFromStripeEvent).toHaveBeenCalledWith(stripeEvent);
      expect(mockedApplyOrderFinancialPatch).toHaveBeenCalledWith('order-dispute-123', {
        paymentIntentId: 'pi_test_dispute',
        paymentStatus: 'DISPUTE_OPEN',
        disputeId: 'dp_test_dispute',
        disputeStatus: 'NEEDS_RESPONSE',
        disputeAmountCents: 15000,
      });
      expect(mockedCreateDisputeTransactionRecord).toHaveBeenCalledWith({
        orderId: 'order-dispute-123',
        event: stripeEvent,
      });
      expect(mockedCreateAuditTrailForEvent).toHaveBeenCalledWith({
        orderId: 'order-dispute-123',
        event: stripeEvent,
      });
      expect(mockedCreateOrUpdateDisputeRecord).toHaveBeenCalledWith({
        event: stripeEvent,
        orderId: 'order-dispute-123',
      });
    });

    it('processes charge.dispute.updated when status changes to under_review', async () => {
      const stripeEvent = buildDisputeEvent('charge.dispute.updated', {
        status: 'under_review',
      });

      mockedBuildDisputePatchFromStripeEvent.mockReturnValue({
        orderIdHint: undefined,
        paymentIntentId: 'pi_test_dispute',
        patch: {
          paymentIntentId: 'pi_test_dispute',
          paymentStatus: 'DISPUTE_UNDER_REVIEW',
          disputeId: 'dp_test_dispute',
          disputeStatus: 'UNDER_REVIEW',
          disputeAmountCents: 15000,
        },
      });
      mockedResolveOrderIdForPlan.mockResolvedValue('order-dispute-123');

      const response = await handler(buildSignedEvent(stripeEvent));

      expect(response?.statusCode).toBe(200);
      expect(mockedApplyOrderFinancialPatch).toHaveBeenCalledWith('order-dispute-123', {
        paymentIntentId: 'pi_test_dispute',
        paymentStatus: 'DISPUTE_UNDER_REVIEW',
        disputeId: 'dp_test_dispute',
        disputeStatus: 'UNDER_REVIEW',
        disputeAmountCents: 15000,
      });
    });

    it('processes charge.dispute.closed with lost status and marks order compromised', async () => {
      const stripeEvent = buildDisputeEvent('charge.dispute.closed', {
        status: 'lost',
      });

      mockedBuildDisputePatchFromStripeEvent.mockReturnValue({
        orderIdHint: undefined,
        paymentIntentId: 'pi_test_dispute',
        patch: {
          paymentIntentId: 'pi_test_dispute',
          paymentStatus: 'DISPUTE_LOST',
          disputeId: 'dp_test_dispute',
          disputeStatus: 'LOST',
          disputeAmountCents: 15000,
          disputeLostAmountCents: 15000,
          orderCompromised: true,
        },
      });
      mockedResolveOrderIdForPlan.mockResolvedValue('order-dispute-123');

      const response = await handler(buildSignedEvent(stripeEvent));

      expect(response?.statusCode).toBe(200);
      expect(mockedApplyOrderFinancialPatch).toHaveBeenCalledWith('order-dispute-123', {
        paymentIntentId: 'pi_test_dispute',
        paymentStatus: 'DISPUTE_LOST',
        disputeId: 'dp_test_dispute',
        disputeStatus: 'LOST',
        disputeAmountCents: 15000,
        disputeLostAmountCents: 15000,
        orderCompromised: true,
      });
    });

    it('processes charge.dispute.closed with won status and clears compromised flag', async () => {
      const stripeEvent = buildDisputeEvent('charge.dispute.closed', {
        status: 'won',
      });

      mockedBuildDisputePatchFromStripeEvent.mockReturnValue({
        orderIdHint: undefined,
        paymentIntentId: 'pi_test_dispute',
        patch: {
          paymentIntentId: 'pi_test_dispute',
          paymentStatus: 'DISPUTE_WON',
          disputeId: 'dp_test_dispute',
          disputeStatus: 'WON',
          disputeAmountCents: 15000,
          disputeLostAmountCents: 0,
          orderCompromised: false,
        },
      });
      mockedResolveOrderIdForPlan.mockResolvedValue('order-dispute-123');

      const response = await handler(buildSignedEvent(stripeEvent));

      expect(response?.statusCode).toBe(200);
      expect(mockedApplyOrderFinancialPatch).toHaveBeenCalledWith('order-dispute-123', {
        paymentIntentId: 'pi_test_dispute',
        paymentStatus: 'DISPUTE_WON',
        disputeId: 'dp_test_dispute',
        disputeStatus: 'WON',
        disputeAmountCents: 15000,
        disputeLostAmountCents: 0,
        orderCompromised: false,
      });
    });

    it('processes charge.dispute.funds_withdrawn', async () => {
      const stripeEvent = buildDisputeEvent('charge.dispute.funds_withdrawn', {
        status: 'lost',
      });

      mockedBuildDisputePatchFromStripeEvent.mockReturnValue({
        orderIdHint: undefined,
        paymentIntentId: 'pi_test_dispute',
        patch: {
          paymentIntentId: 'pi_test_dispute',
          paymentStatus: 'DISPUTE_LOST',
          disputeId: 'dp_test_dispute',
          disputeStatus: 'LOST',
          disputeAmountCents: 15000,
          disputeLostAmountCents: 15000,
          orderCompromised: true,
        },
      });
      mockedResolveOrderIdForPlan.mockResolvedValue('order-dispute-123');

      const response = await handler(buildSignedEvent(stripeEvent));

      expect(response?.statusCode).toBe(200);
      expect(mockedCreateDisputeTransactionRecord).toHaveBeenCalled();
      expect(mockedCreateOrUpdateDisputeRecord).toHaveBeenCalled();
    });

    it('processes charge.dispute.funds_reinstated', async () => {
      const stripeEvent = buildDisputeEvent('charge.dispute.funds_reinstated', {
        status: 'won',
      });

      mockedBuildDisputePatchFromStripeEvent.mockReturnValue({
        orderIdHint: undefined,
        paymentIntentId: 'pi_test_dispute',
        patch: {
          paymentIntentId: 'pi_test_dispute',
          paymentStatus: 'DISPUTE_WON',
          disputeId: 'dp_test_dispute',
          disputeStatus: 'WON',
          disputeAmountCents: 15000,
          disputeLostAmountCents: 0,
          orderCompromised: false,
        },
      });
      mockedResolveOrderIdForPlan.mockResolvedValue('order-dispute-123');

      const response = await handler(buildSignedEvent(stripeEvent));

      expect(response?.statusCode).toBe(200);
      expect(mockedApplyOrderFinancialPatch).toHaveBeenCalled();
      expect(mockedCreateOrUpdateDisputeRecord).toHaveBeenCalled();
    });

    it('is idempotent when Stripe resends the same dispute event', async () => {
      const stripeEvent = buildDisputeEvent('charge.dispute.created');

      mockedFindWebhookByEventId.mockResolvedValue({
        id: 'existing-webhook-dispute',
        processingStatus: 'PROCESSED',
        processingAttempts: 1,
      });

      const response = await handler(buildSignedEvent(stripeEvent));

      expect(response?.statusCode).toBe(200);
      expect(mockedBuildDisputePatchFromStripeEvent).not.toHaveBeenCalled();
      expect(mockedApplyOrderFinancialPatch).not.toHaveBeenCalled();
      expect(mockedCreateOrUpdateDisputeRecord).not.toHaveBeenCalled();
    });

    it('skips dispute processing when no paymentIntentId is found', async () => {
      const stripeEvent = buildDisputeEvent('charge.dispute.created', {
        payment_intent: undefined,
      });

      mockedBuildDisputePatchFromStripeEvent.mockReturnValue({
        orderIdHint: undefined,
        paymentIntentId: undefined,
        patch: {
          paymentIntentId: undefined,
          paymentStatus: 'DISPUTE_OPEN',
          disputeId: 'dp_test_dispute',
          disputeStatus: 'NEEDS_RESPONSE',
          disputeAmountCents: 15000,
        },
      });

      const response = await handler(buildSignedEvent(stripeEvent));

      expect(response?.statusCode).toBe(200);
      expect(mockedResolveOrderIdForPlan).not.toHaveBeenCalled();
      expect(mockedApplyOrderFinancialPatch).not.toHaveBeenCalled();
      expect(mockedCreateOrUpdateDisputeRecord).toHaveBeenCalled();
    });
  });
});