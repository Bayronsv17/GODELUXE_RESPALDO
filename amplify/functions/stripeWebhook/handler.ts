import type { APIGatewayProxyHandlerV2 } from 'aws-lambda';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { SQSClient, SendMessageCommand } from '@aws-sdk/client-sqs';

const sqs = new SQSClient({});
import {
  applyOrderFinancialPatch,
  buildDisputePatchFromStripeEvent,
  buildOrderPatchFromStripeEvent,
  buildProviderUpdateFromAccountEvent,
  createAuditTrailForEvent,
  createDisputeTransactionRecord,
  createOrUpdateDisputeRecord,
  createPaymentTransactionForEvent,
  createWebhookEventRecord,
  findProviderByStripeAccountId,
  findWebhookByEventId,
  getNextProcessingAttempt,
  MAX_WEBHOOK_PROCESSING_ATTEMPTS,
  resolveOrderIdForPlan,
  shouldDeadLetter,
  type StripeEvent,
  updatePayoutRecord,
  updateProviderStripeStatus,
  updateWebhookProcessing,
} from '../_shared/stripeFinancialSync';

const STRIPE_WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET;
const STRIPE_CONNECT_WEBHOOK_SECRET = process.env.STRIPE_CONNECT_WEBHOOK_SECRET;

const getWebhookSecrets = (): string[] =>
  [STRIPE_WEBHOOK_SECRET, STRIPE_CONNECT_WEBHOOK_SECRET].filter(
    (value): value is string => typeof value === 'string' && value.length > 0,
  );

const getRawBody = (body: string | null | undefined, isBase64Encoded?: boolean): string => {
  if (!body) return '';
  if (!isBase64Encoded) return body;
  return Buffer.from(body, 'base64').toString('utf8');
};

const parseStripeSignature = (signatureHeader: string): { timestamp: string; v1: string } | null => {
  const parts = signatureHeader.split(',').map((part) => part.trim());
  const timestamp = parts.find((part) => part.startsWith('t='))?.slice(2);
  const v1 = parts.find((part) => part.startsWith('v1='))?.slice(3);

  if (!timestamp || !v1) return null;
  return { timestamp, v1 };
};

const verifyStripeSignature = ({
  rawBody,
  signatureHeader,
  webhookSecret,
}: {
  rawBody: string;
  signatureHeader: string;
  webhookSecret: string;
}): boolean => {
  const parsed = parseStripeSignature(signatureHeader);
  if (!parsed) return false;

  const signedPayload = `${parsed.timestamp}.${rawBody}`;
  const expectedHex = createHmac('sha256', webhookSecret).update(signedPayload, 'utf8').digest('hex');

  const expected = Buffer.from(expectedHex, 'hex');
  const received = Buffer.from(parsed.v1, 'hex');

  if (expected.length !== received.length) return false;
  return timingSafeEqual(expected, received);
};


export const handler: APIGatewayProxyHandlerV2 = async (event) => {
  const webhookSecrets = getWebhookSecrets();

  if (webhookSecrets.length === 0) {
    return {
      statusCode: 500,
      body: JSON.stringify({ error: 'Missing STRIPE_WEBHOOK_SECRET env var' }),
    };
  }

  const signatureHeader =
    event.headers?.['stripe-signature'] ?? event.headers?.['Stripe-Signature'] ?? '';
  const rawBody = getRawBody(event.body, event.isBase64Encoded);

  if (!signatureHeader || !rawBody) {
    return {
      statusCode: 400,
      body: JSON.stringify({ error: 'Missing signature or body' }),
    };
  }

  const validSignature = webhookSecrets.some((webhookSecret) =>
    verifyStripeSignature({
      rawBody,
      signatureHeader,
      webhookSecret,
    }),
  );

  if (!validSignature) {
    return {
      statusCode: 400,
      body: JSON.stringify({ error: 'Invalid signature' }),
    };
  }

  let stripeEvent: StripeEvent;
  try {
    stripeEvent = JSON.parse(rawBody) as StripeEvent;
  } catch {
    return {
      statusCode: 400,
      body: JSON.stringify({ error: 'Invalid JSON payload' }),
    };
  }

  if (!stripeEvent.id || !stripeEvent.type) {
    return {
      statusCode: 400,
      body: JSON.stringify({ error: 'Invalid Stripe event envelope' }),
    };
  }

  const existing = await findWebhookByEventId(stripeEvent.id);
  const canRetryFailedEvent =
    existing?.id &&
    existing.processingStatus === 'FAILED' &&
    (existing.processingAttempts ?? 0) < MAX_WEBHOOK_PROCESSING_ATTEMPTS;

  let webhookEventId: string;
  let processingAttempts: number;

  if (existing?.id && !canRetryFailedEvent) {
    return {
      statusCode: 200,
      body: JSON.stringify({ ok: true, deduplicated: true, status: existing.processingStatus ?? null }),
    };
  }

  if (canRetryFailedEvent && existing?.id) {
    webhookEventId = existing.id;
    processingAttempts = getNextProcessingAttempt(existing.processingAttempts);
  } else {
    webhookEventId = await createWebhookEventRecord({ event: stripeEvent, rawBody });
    processingAttempts = 1;
  }

  try {
    await updateWebhookProcessing(webhookEventId, {
      processingStatus: 'PROCESSING',
      processingAttempts,
    });

    const plan = buildOrderPatchFromStripeEvent(stripeEvent);
    if (plan) {
      const orderId = await resolveOrderIdForPlan({
        orderIdHint: plan.orderIdHint,
        paymentIntentId: plan.paymentIntentId,
      });

      if (orderId) {
        await applyOrderFinancialPatch(orderId, plan.patch);
        await createPaymentTransactionForEvent({ orderId, event: stripeEvent });
        await createAuditTrailForEvent({ orderId, event: stripeEvent });

        if (stripeEvent.type === 'transfer.created') {
          const object = stripeEvent.data?.object;
          const transferId = typeof object?.id === 'string' ? object.id : null;
          if (transferId) {
            await updatePayoutRecord(transferId, {
              status: 'IN_TRANSIT',
            });
          }
        }

        if (stripeEvent.type === 'payout.paid') {
          const object = stripeEvent.data?.object;
          const payoutId = typeof object?.id === 'string' ? object.id : null;
          const transferId = typeof object?.transferId === 'string' ? object.transferId : null;
          if (transferId) {
            await updatePayoutRecord(transferId, {
              status: 'PAID',
              payoutId,
              paidAt: new Date().toISOString(),
            });
          }
        }

        if (stripeEvent.type === 'payout.failed') {
          const object = stripeEvent.data?.object;
          const payoutId = typeof object?.id === 'string' ? object.id : null;
          const transferId = typeof object?.transferId === 'string' ? object.transferId : null;
          const failureCode = typeof object?.failure_code === 'string' ? object.failure_code : null;
          const failureReason = typeof object?.failure_message === 'string' ? object.failure_message : null;
          if (transferId) {
            await updatePayoutRecord(transferId, {
              status: 'FAILED',
              payoutId,
              failureCode,
              failureReason,
            });
          }
        }
      }
    }

    if (stripeEvent.type === 'account.updated') {
      const object = stripeEvent.data?.object;
      const accountId = typeof object?.id === 'string' ? object.id : null;

      if (accountId) {
        const provider = await findProviderByStripeAccountId(accountId);

        if (provider?.id) {
          const providerUpdate = buildProviderUpdateFromAccountEvent(stripeEvent);

          if (providerUpdate) {
            await updateProviderStripeStatus(provider.id, providerUpdate);
            await createAuditTrailForEvent({ orderId: provider.id, event: stripeEvent });
          }
        }
      }
    }

    // ─── Dispute events ──────────────────────────────────────────────────────
    if (stripeEvent.type.startsWith('charge.dispute.')) {
      const disputePlan = buildDisputePatchFromStripeEvent(stripeEvent);

      if (disputePlan?.paymentIntentId) {
        const orderId = await resolveOrderIdForPlan({
          orderIdHint: disputePlan.orderIdHint,
          paymentIntentId: disputePlan.paymentIntentId,
        });

        if (orderId && disputePlan.patch) {
          await applyOrderFinancialPatch(orderId, disputePlan.patch);
          await createDisputeTransactionRecord({ orderId, event: stripeEvent });
          await createAuditTrailForEvent({ orderId, event: stripeEvent });
        }

        await createOrUpdateDisputeRecord({
          event: stripeEvent,
          orderId: orderId ?? null,
        });

        console.log(
          JSON.stringify({
            level: 'info',
            event: 'dispute_processed',
            disputeId: stripeEvent.data?.object?.id,
            eventType: stripeEvent.type,
            paymentIntentId: disputePlan.paymentIntentId,
            orderId: orderId ?? null,
            status: disputePlan.patch?.disputeStatus ?? null,
          }),
        );
      }
    }

    await updateWebhookProcessing(webhookEventId, {
      processingStatus: 'PROCESSED',
      processingAttempts,
      processedAt: new Date().toISOString(),
    });

    return {
      statusCode: 200,
      body: JSON.stringify({ ok: true }),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown processing error';

    const deadLetter = shouldDeadLetter(processingAttempts);

    await updateWebhookProcessing(webhookEventId, {
      processingStatus: deadLetter ? 'DEAD_LETTERED' : 'FAILED',
      processingAttempts,
      processedAt: new Date().toISOString(),
      deadLetteredAt: deadLetter ? new Date().toISOString() : undefined,
      processingError: message,
    });

    // Send dead-lettered events to SQS for later replay
    if (deadLetter) {
      const dlqUrl = process.env.WEBHOOK_DLQ_URL;
      if (dlqUrl) {
        try {
          await sqs.send(new SendMessageCommand({
            QueueUrl: dlqUrl,
            MessageBody: JSON.stringify({
              eventId: stripeEvent.id,
              eventType: stripeEvent.type,
              webhookEventId,
              rawBody,
              processingAttempts,
              error: message,
              deadLetteredAt: new Date().toISOString(),
            }),
            MessageAttributes: {
              eventType: { DataType: 'String', StringValue: stripeEvent.type },
              processingStatus: { DataType: 'String', StringValue: 'DEAD_LETTERED' },
            },
          }));
        } catch (sqsError) {
          console.error('[webhook] Failed to enqueue dead-lettered event to SQS:', sqsError);
        }
      }
    }

    return {
      statusCode: 500,
      body: JSON.stringify({ error: 'Webhook processing failed' }),
    };
  }
};
