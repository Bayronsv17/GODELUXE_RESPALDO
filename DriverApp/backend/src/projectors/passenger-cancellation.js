import { createDynamoRepository } from '../adapters/dynamo-repository.js';
import { loadConfig } from '../config.js';
import {
  cancellationFromOrder,
  parsePassengerCancellationRecord,
  PassengerCancellationReconciler,
} from '../reconciliation/passenger-cancellation.js';

const itemIdentifier = record => String(record?.dynamodb?.SequenceNumber ?? record?.eventID ?? 'unknown-order-stream-record');

export function createPassengerCancellationStreamHandler({ reconciler }) {
  return async event => {
    const batchItemFailures = [];
    let reconciled = 0;
    let replayed = 0;
    let stale = 0;
    let ignored = 0;
    for (const record of event?.Records ?? []) {
      const cancellation = parsePassengerCancellationRecord(record);
      if (!cancellation) { ignored += 1; continue; }
      try {
        const result = await reconciler.reconcile(cancellation);
        if (result.stale) stale += 1;
        else if (result.replayed) replayed += 1;
        else reconciled += 1;
      } catch (error) {
        const identifier = itemIdentifier(record);
        batchItemFailures.push({ itemIdentifier: identifier });
        console.error(JSON.stringify({ code: error?.code ?? 'PASSENGER_CANCELLATION_RECONCILIATION_FAILED', itemIdentifier: identifier }));
      }
    }
    return { batchItemFailures, reconciled, replayed, stale, ignored };
  };
}

export function createPassengerCancellationSweepHandler({ repository, reconciler, limit, clock = () => new Date() }) {
  return async () => {
    const cursor = await repository.getCancellationSweepCursor();
    const page = await repository.listCancelledOrders({ limit, nextToken: cursor });
    const summary = { inspected: page.items.length, reconciled: 0, replayed: 0, stale: 0, ignored: 0 };
    for (const order of page.items) {
      const cancellation = cancellationFromOrder(order);
      if (!cancellation) { summary.ignored += 1; continue; }
      const result = await reconciler.reconcile(cancellation);
      if (result.stale) summary.stale += 1;
      else if (result.replayed) summary.replayed += 1;
      else summary.reconciled += 1;
    }
    await repository.setCancellationSweepCursor(page.nextToken, clock().toISOString());
    return { ...summary, hasMore: Boolean(page.nextToken) };
  };
}

let dependenciesPromise;
async function dependencies() {
  return dependenciesPromise ??= (async () => {
    const config = loadConfig();
    const repository = await createDynamoRepository(config);
    const reconciler = new PassengerCancellationReconciler({ repository, tables: config.tables });
    return { config, repository, reconciler };
  })().catch(error => {
    dependenciesPromise = undefined;
    throw error;
  });
}

export async function streamHandler(event) {
  const { reconciler } = await dependencies();
  return createPassengerCancellationStreamHandler({ reconciler })(event);
}

export async function sweepHandler() {
  const { config, repository, reconciler } = await dependencies();
  return createPassengerCancellationSweepHandler({
    repository,
    reconciler,
    limit: config.reconciliation.cancellationSweepLimit,
  })();
}
