import { createDynamoRepository } from '../adapters/dynamo-repository.js';
import { createDynamoPushTargetRepository } from '../adapters/dynamo-push-targets.js';
import { createFcmAdapter } from '../adapters/fcm.js';
import { loadConfig } from '../config.js';
import { createOrderPushDispatcher } from '../push/dispatcher.js';

const recordIdentifier = record => String(
  record?.dynamodb?.SequenceNumber
  ?? record?.eventID
  ?? 'unknown-order-stream-record',
);

export function createOrderPushHandler({ dispatcher }) {
  return async event => {
    const batchItemFailures = [];
    let dispatched = 0;
    let ignored = 0;
    for (const record of event?.Records ?? []) {
      try {
        const result = await dispatcher.dispatchRecord(record);
        if (result.ignored) ignored += 1;
        else dispatched += result.sent;
      } catch (error) {
        const itemIdentifier = recordIdentifier(record);
        batchItemFailures.push({ itemIdentifier });
        // Never log the event, session, target token, credential or response
        // body. CloudWatch receives only a stable error code and record id.
        console.error(JSON.stringify({
          code: error?.code ?? 'ORDER_PUSH_DISPATCH_FAILED',
          itemIdentifier,
        }));
      }
    }
    return { batchItemFailures, dispatched, ignored };
  };
}

let handlerPromise;
async function buildHandler() {
  const config = loadConfig(process.env, { requireFcmConfig: true });
  const repository = await createDynamoRepository(config);
  const targetRepository = await createDynamoPushTargetRepository(config, repository);
  const fcm = createFcmAdapter(config);
  return createOrderPushHandler({
    dispatcher: createOrderPushDispatcher({
      targetRepository,
      fcm,
      ttlSeconds: config.fcm.offerTtlSeconds,
      cutoverAt: config.financialLedgerCutoverAt,
    }),
  });
}

export async function handler(event) {
  const resolved = await (handlerPromise ??= buildHandler().catch(error => {
    handlerPromise = undefined;
    throw error;
  }));
  return resolved(event);
}
