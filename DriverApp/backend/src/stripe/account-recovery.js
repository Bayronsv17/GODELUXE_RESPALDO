import { conflict } from '../errors.js';

const recoveryRequired = () => conflict('STRIPE_ACCOUNT_BINDING_FAILED', 'GO DELUXE necesita revisar la cuenta de depósitos existente antes de continuar.');

// Recover only after Stripe reports a conflicting creation retry. Never rotate
// the key or issue another creation request: the original may have succeeded.
export async function recoverDriverAccount({ stripeRequest, driverSub, expectedLivemode, apiVersion, allowMissing = false }) {
  let next = '/v2/core/accounts?limit=20';
  const visited = new Set();
  let candidate;
  while (next) {
    if (typeof next !== 'string' || !next.startsWith('/v2/core/accounts?') || visited.has(next) || visited.size >= 20) throw recoveryRequired();
    visited.add(next);
    const page = await stripeRequest(`https://api.stripe.com${next}`, {
      method: 'GET', headers: { 'stripe-version': apiVersion },
    }, 'STRIPE_ACCOUNT_BINDING_FAILED', 'No se pudo consultar la cuenta de depósitos existente.');
    if (!Array.isArray(page.data) || !Object.hasOwn(page, 'next_page_url') || (page.next_page_url !== null && (typeof page.next_page_url !== 'string' || !page.next_page_url))) throw recoveryRequired();
    for (const account of page.data) {
      if (account.metadata?.driver_sub !== driverSub) continue;
      if (candidate || !/^acct_[A-Za-z0-9]+$/.test(account.id || '') || account.livemode !== expectedLivemode) throw recoveryRequired();
      candidate = account.id;
    }
    next = page.next_page_url;
  }
  if (!candidate) {
    if (allowMissing) return null;
    throw recoveryRequired();
  }
  const query = new URLSearchParams({ 'include[0]': 'defaults', 'include[1]': 'identity' });
  const account = await stripeRequest(`https://api.stripe.com/v2/core/accounts/${encodeURIComponent(candidate)}?${query}`, {
    method: 'GET', headers: { 'stripe-version': apiVersion },
  }, 'STRIPE_ACCOUNT_BINDING_FAILED', 'No se pudo comprobar la cuenta de depósitos existente.');
  if (account.id !== candidate || account.object !== 'v2.core.account' || account.metadata?.driver_sub !== driverSub
    || account.livemode !== expectedLivemode || account.dashboard !== 'none'
    || account.defaults?.responsibilities?.requirements_collector !== 'application'
    || account.identity?.country?.toLowerCase() !== 'mx' || account.identity?.entity_type !== 'individual'
    || !account.applied_configurations?.includes('recipient')) throw recoveryRequired();
  return account;
}
