import { createDynamoRepository } from '../adapters/dynamo-repository.js';
import { loadConfig } from '../config.js';
import { DriverFinancialProjector, parseFinancialOrderRecord } from '../financial/order-financial.js';

const PAGE_SIZE = 25;
const MAX_PAGES_PER_RUN = 25;

export class FinancialReconciliationProcessor {
  constructor({ repository, projector, cutoverAt, clock = () => new Date() }) {
    this.repository = repository;
    this.projector = projector;
    this.cutoverAt = cutoverAt;
    this.clock = clock;
  }

  async run() {
    let nextToken = await this.repository.getFinancialReconciliationCursor();
    const seenTokens = new Set();
    const summary = { projected: 0, replayed: 0, stale: 0, ignored: 0, pages: 0, deferred: false };
    for (let pageNumber = 0; pageNumber < MAX_PAGES_PER_RUN; pageNumber += 1) {
      const page = await this.repository.listFinancialProjectionCandidates({
        limit: PAGE_SIZE, nextToken, cutoverAt: this.cutoverAt,
      });
      for (const order of page.items ?? []) {
        const projection = parseFinancialOrderRecord({
          eventName: 'MODIFY',
          dynamodb: { NewImage: order },
        }, { cutoverAt: this.cutoverAt });
        if (!projection) {
          summary.ignored += 1;
          continue;
        }
        const result = await this.projector.project(projection);
        if (result.stale) summary.stale += 1;
        else if (result.replayed) summary.replayed += 1;
        else summary.projected += 1;
      }
      summary.pages += 1;
      nextToken = page.nextToken ?? null;
      await this.repository.saveFinancialReconciliationCursor(nextToken, this.clock().toISOString());
      if (!nextToken) return summary;
      if (seenTokens.has(nextToken)) throw new Error('Financial reconciliation repeated its DynamoDB cursor');
      seenTokens.add(nextToken);
    }
    summary.deferred = true;
    return summary;
  }
}

let processorPromise;
async function buildProcessor() {
  const config = loadConfig();
  const repository = await createDynamoRepository(config);
  return new FinancialReconciliationProcessor({
    repository,
    projector: new DriverFinancialProjector({ repository, tables: config.tables }),
    cutoverAt: config.financialLedgerCutoverAt,
  });
}

export async function handler() {
  const processor = await (processorPromise ??= buildProcessor().catch(error => {
    processorPromise = undefined;
    throw error;
  }));
  const result = await processor.run();
  console.log(JSON.stringify({ operation: 'FINANCIAL_RECONCILIATION', ...result }));
  return result;
}
