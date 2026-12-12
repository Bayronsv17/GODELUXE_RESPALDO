import { expireSearchPayment, SearchExpiryError, type Graphql, type SearchExpiryIntent } from '../_shared/searchPaymentExpiry';

export const graphql: Graphql = async <T>(query: string, variables: Record<string, unknown>): Promise<T> => {
  const endpoint = process.env.GRAPHQL_ENDPOINT;
  const key = process.env.GRAPHQL_API_KEY;
  if (!endpoint || !key) throw new SearchExpiryError('SEARCH_EXPIRY_NOT_CONFIGURED');
  const response = await fetch(endpoint, { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': key },
    body: JSON.stringify({ query, variables }), signal: AbortSignal.timeout(15_000) });
  const payload = await response.json() as { data?: T; errors?: Array<{ errorType?: string; message?: string }> };
  if (payload.errors?.some(error => /ConditionalCheckFailed|conditional request failed/i.test(`${error.errorType} ${error.message}`))) {
    throw new SearchExpiryError('ConditionalCheckFailedException', 409);
  }
  if (!response.ok || payload.errors?.length || !payload.data) throw new SearchExpiryError('SEARCH_EXPIRY_STORAGE_UNAVAILABLE');
  return payload.data;
};
export async function stripeJson(path: string, options: { method?: string; headers?: Record<string, string>; body?: string } = {}) {
  if (!process.env.STRIPE_SECRET_KEY) throw new SearchExpiryError('SEARCH_EXPIRY_NOT_CONFIGURED');
  const response = await fetch(`https://api.stripe.com${path}`, { ...options,
    headers: { Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`, ...options.headers }, signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new SearchExpiryError('SEARCH_RELEASE_PENDING');
  return response.json();
}
export const readIntent = async (id: string): Promise<SearchExpiryIntent> => stripeJson(`/v1/payment_intents/${encodeURIComponent(id)}`);
export const cancelIntent = async (id: string, orderId: string): Promise<SearchExpiryIntent> => stripeJson(`/v1/payment_intents/${encodeURIComponent(id)}/cancel`, {
  method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'Idempotency-Key': `search-expiry:${orderId}:${id}` },
  body: new URLSearchParams({ cancellation_reason: 'abandoned' }).toString(),
});
export const expire = (input: { orderId: string; passengerSub?: string; paymentIntentId?: string }) => expireSearchPayment({
  ...input, graphql, readIntent, cancelIntent, cutoverAt: process.env.SEARCH_EXPIRY_CUTOVER_AT ?? '',
});
