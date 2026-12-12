import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { CognitoJwtVerifier } from 'aws-jwt-verify';
import { checkRateLimit } from '../_shared/rateLimiter';
import { SearchExpiryError } from '../_shared/searchPaymentExpiry';
import { createExpiryApi } from './api';
import { expire } from './runtime';

let verifiers: { id: ReturnType<typeof CognitoJwtVerifier.create>; access: ReturnType<typeof CognitoJwtVerifier.create> } | undefined;
async function verify(token: string) {
  const userPoolId = process.env.COGNITO_USER_POOL_ID;
  const clientId = process.env.COGNITO_USER_POOL_CLIENT_ID;
  if (!token || !userPoolId || !clientId) throw new SearchExpiryError('AUTH_REQUIRED', 401);
  verifiers ??= {
    id: CognitoJwtVerifier.create({ userPoolId, clientId, tokenUse: 'id' }),
    access: CognitoJwtVerifier.create({ userPoolId, clientId, tokenUse: 'access' }),
  };
  try { return await verifiers.id.verify(token); }
  catch { return verifiers.access.verify(token); }
}

export async function handler(event: APIGatewayProxyEventV2, ...rest: unknown[]) {
  return createExpiryApi({ verify, expirePayment: expire,
    rateLimit: async sub => { if (process.env.RATE_LIMIT_TABLE_NAME) await checkRateLimit(process.env.RATE_LIMIT_TABLE_NAME, sub, 'expireSearch'); },
    delegate: async original => {
      // This compatibility package preserves the verified deployed handler.
      // @ts-expect-error legacy.mjs is supplied by the packaging step.
      const legacy = await import('./legacy.mjs');
      return legacy.handler(original, ...rest);
    },
  })(event);
}
