import { createDynamoRepository } from './adapters/dynamo-repository.js';
import { loadConfig } from './config.js';
import { createRouter } from './router.js';
import { DriverService } from './service.js';

// This Lambda intentionally exposes only the passenger rating read API. Its
// role has no write permission or access to financial, private driver-profile,
// or messaging data.
let routerPromise;

async function buildRouter() {
  const config = loadConfig(process.env, { requirePassengerAuth: true });
  const repository = await createDynamoRepository(config);
  const service = new DriverService({ repository, tables: config.tables });
  return createRouter({ service, authConfig: config.auth, passengerAuthConfig: config.passengerAuth });
}

export async function handler(event) {
  try {
    const router = await (routerPromise ??= buildRouter().catch(error => {
      routerPromise = undefined;
      throw error;
    }));
    return router(event);
  } catch (error) {
    return {
      statusCode: error?.statusCode ?? 500,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
      body: JSON.stringify({ error: { code: error?.code ?? 'BOOTSTRAP_FAILED', message: error?.message ?? 'Backend bootstrap failed' } }),
    };
  }
}
