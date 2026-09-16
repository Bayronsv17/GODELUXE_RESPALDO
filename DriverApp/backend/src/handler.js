import { createAppSyncMessagePublisher } from './adapters/appsync-publisher.js';
import { createDynamoRepository } from './adapters/dynamo-repository.js';
import { createNearbyRepository } from './adapters/nearby-repository.js';
import { createStripeConnectAdapter } from './adapters/stripe-connect.js';
import { loadConfig } from './config.js';
import { createRouter } from './router.js';
import { DriverService } from './service.js';
import { createAdminRepository } from './admin/repository.js';
import { createDocumentStore } from './admin/documents.js';
import { AdminDriverService } from './admin/service.js';

let routerPromise;
async function buildRouter() {
  const config = loadConfig();
  const repository = await createDynamoRepository(config);
  const service = new DriverService({ repository, documents: createDocumentStore(config), nearbyRepository: createNearbyRepository(config, repository), messagePublisher: createAppSyncMessagePublisher(config), stripeConnect: createStripeConnectAdapter(config), tables: config.tables, declineTtlSeconds: config.declineTtlSeconds, offerTtlSeconds: config.fcm.offerTtlSeconds, cashDebtLimitCents: config.cashDebtLimitCents, financialLedgerCutoverAt: config.financialLedgerCutoverAt });
  const adminService = new AdminDriverService({
    repository: createAdminRepository(config), driverRepository: repository,
    documents: createDocumentStore(config), tables: config.tables,
  });
  return createRouter({ service, authConfig: config.auth, adminService, adminConfig: config.admin });
}

export async function handler(event) {
  try {
    const router = await (routerPromise ??= buildRouter());
    return router(event);
  } catch (error) {
    return {
      statusCode: error?.statusCode ?? 500,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
      body: JSON.stringify({ error: { code: error?.code ?? 'BOOTSTRAP_FAILED', message: error?.message ?? 'Backend bootstrap failed' } }),
    };
  }
}
