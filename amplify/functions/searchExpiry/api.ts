import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { SearchExpiryError, type SearchExpiryResult } from '../_shared/searchPaymentExpiry';

type Expire = (input: { orderId: string; passengerSub: string; paymentIntentId?: string }) => Promise<SearchExpiryResult>;
const json = (statusCode: number, value: object) => ({ statusCode, headers: { 'content-type': 'application/json' }, body: JSON.stringify(value) });

export function createExpiryApi({ verify, expirePayment, delegate, rateLimit = async () => {} }: {
  verify: (token: string) => Promise<{ sub: string }>; expirePayment: Expire;
  delegate: (event: APIGatewayProxyEventV2) => Promise<unknown>; rateLimit?: (sub: string) => Promise<void>;
}) {
  return async (event: APIGatewayProxyEventV2): Promise<unknown> => {
    let body: { action?: string; orderId?: string; paymentIntentId?: string } | undefined;
    try { body = JSON.parse(event.isBase64Encoded ? Buffer.from(event.body ?? '', 'base64').toString('utf8') : event.body ?? ''); } catch { /* legacy validates its own requests */ }
    if (body?.action !== 'expireSearch') return delegate(event);
    if (event.requestContext.http.method !== 'POST') return json(405, { code: 'METHOD_NOT_ALLOWED' });
    const allowed = (process.env.PAYMENTS_ALLOWED_ORIGINS ?? '').split(',').map(value => value.trim()).filter(Boolean);
    const origin = event.headers?.origin ?? event.headers?.Origin;
    if (origin && allowed.length && !allowed.includes(origin)) return json(403, { code: 'ORIGIN_NOT_ALLOWED' });
    const bearer = (event.headers?.authorization ?? event.headers?.Authorization ?? '').replace(/^Bearer\s+/i, '');
    const token = event.headers?.['x-cognito-token'] ?? event.headers?.['X-Cognito-Token'] ?? bearer;
    let identity: { sub: string };
    try { identity = await verify(token); if (!identity.sub) throw Error(); } catch { return json(401, { code: 'AUTH_REQUIRED' }); }
    if (typeof body.orderId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(body.orderId)
      || body.paymentIntentId != null && (typeof body.paymentIntentId !== 'string' || !/^pi_[A-Za-z0-9_]+$/.test(body.paymentIntentId))) {
      return json(400, { code: 'INVALID_SEARCH_EXPIRY_REQUEST' });
    }
    try {
      await rateLimit(identity.sub);
      return json(200, await expirePayment({ orderId: body.orderId, paymentIntentId: body.paymentIntentId, passengerSub: identity.sub }));
    } catch (error) {
      const known = error instanceof SearchExpiryError;
      return json(known ? error.statusCode : 503, { code: known ? error.code : 'SEARCH_RELEASE_PENDING', error: 'Seguimos verificando la liberación de tu retención.' });
    }
  };
}
