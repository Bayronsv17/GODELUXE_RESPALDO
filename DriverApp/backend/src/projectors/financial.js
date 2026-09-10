import { createDynamoRepository } from '../adapters/dynamo-repository.js';
import { loadConfig } from '../config.js';
import { DriverFinancialProjector, parseFinancialOrderRecord } from '../financial/order-financial.js';

const itemIdentifier = record => String(record?.dynamodb?.SequenceNumber ?? record?.eventID ?? 'unknown-order-stream-record');

export function createFinancialProjectionHandler({ projector, cutoverAt }) {
  return async event => {
    const batchItemFailures = [];
    let projected = 0;
    let replayed = 0;
    let stale = 0;
    let ignored = 0;
    for (const record of event?.Records ?? []) {
      try {
        const projection = parseFinancialOrderRecord(record, { cutoverAt });
        if (!projection) { ignored += 1; continue; }
        const result = await projector.project(projection);
        if (result.stale) stale += 1;
        else if (result.replayed) replayed += 1;
        else projected += 1;
      } catch (error) {
        const identifier = itemIdentifier(record);
        batchItemFailures.push({ itemIdentifier: identifier });
        // Financial values and source images are deliberately excluded from
        // logs. Operators receive only the code and stream sequence number.
        console.error(JSON.stringify({ code: error?.code ?? 'FINANCIAL_PROJECTION_FAILED', itemIdentifier: identifier }));
      }
    }
    return { batchItemFailures, projected, replayed, stale, ignored };
  };
}

let handlerPromise;
async function buildHandler() {
  const config = loadConfig();
  const repository = await createDynamoRepository(config);
  return createFinancialProjectionHandler({
    projector: new DriverFinancialProjector({ repository, tables: config.tables }),
    cutoverAt: config.financialLedgerCutoverAt,
  });
}

export async function handler(event) {
  const resolved = await (handlerPromise ??= buildHandler().catch(error => {
    handlerPromise = undefined;
    throw error;
  }));
  return resolved(event);
}
