import { badRequest, forbidden, unavailable } from '../errors.js';
import { createHash } from 'node:crypto';
import { stripeErrorPresentation } from '../stripe/public-errors.js';
import { identityStatus } from '../stripe/identity-document.js';
import { recoverDriverAccount } from '../stripe/account-recovery.js';
import { driverAccountForm, driverAccountCreateBody } from '../stripe/driver-verification.js';

let secretsSdkPromise;
const loadSecretsSdk = () => secretsSdkPromise ??= import('@aws-sdk/client-secrets-manager');
const SECRET_CACHE_TTL_MS = 5 * 60 * 1000;
const payoutBank = payload => {
  const banks = (Array.isArray(payload.data) ? payload.data : [])
    .filter(value => value?.object === 'bank_account' && (!value.currency || value.currency === 'mxn'));
  return banks.find(value => value.default_for_currency === true)
    ?? (banks.length === 1 && payload.has_more !== true ? banks[0] : null);
};
// Pin the API contract to the version configured by this Stripe sandbox. Do
// not inherit the account default: Accounts v2 requires an explicit version.
const STRIPE_ACCOUNTS_V2_VERSION = '2026-07-29.dahlia';
const parseSecret = value => {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value);
    return parsed.STRIPE_SECRET_KEY ?? parsed.secretKey ?? null;
  } catch {
    return value;
  }
};

export function extractDobFromCurp(curp) {
  if (typeof curp !== 'string' || curp.length < 10) return null;
  const match = curp.slice(4, 10).match(/^(\d{2})(\d{2})(\d{2})$/);
  if (!match) return null;
  const yy = parseInt(match[1], 10);
  const mm = parseInt(match[2], 10);
  const dd = parseInt(match[3], 10);
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  const currentYear = new Date().getFullYear();
  const century = (2000 + yy <= currentYear - 18) ? 2000 : 1900;
  return { day: dd, month: mm, year: century + yy };
}

export function createStripeConnectAdapter(config, injected = {}) {
  if (!config.stripe.secretArn || !config.stripe.onboardingReturnOrigins.length) return null;
  let secrets = injected.secretsClient;
  let cachedSecret;
  let secretCachedAt = 0;
  const fetchImpl = injected.fetchImpl ?? fetch;
  const now = injected.now ?? Date.now;
  const getSecret = async () => {
    if (cachedSecret && now() - secretCachedAt < SECRET_CACHE_TTL_MS) return cachedSecret;
    const sdk = injected.secretsSdk ?? await loadSecretsSdk();
    secrets ??= new sdk.SecretsManagerClient({ region: config.region });
    const response = await secrets.send(new sdk.GetSecretValueCommand({ SecretId: config.stripe.secretArn }));
    const raw = response.SecretString ?? (response.SecretBinary ? Buffer.from(response.SecretBinary).toString('utf8') : null);
    cachedSecret = parseSecret(raw);
    if (!cachedSecret) throw unavailable('STRIPE_NOT_CONFIGURED', 'Stripe secret could not be loaded');
    const expectedPrefix = config.stripe.expectedLivemode ? 'sk_live_' : 'sk_test_';
    if (!cachedSecret.startsWith(expectedPrefix)) {
      cachedSecret = undefined;
      throw unavailable('STRIPE_MODE_MISMATCH', 'Stripe secret mode does not match the configured environment');
    }
    secretCachedAt = now();
    return cachedSecret;
  };
  const stripeRequest = async (url, options, failureCode, failureMessage) => {
    const secret = await getSecret();
    let response;
    try {
      response = await fetchImpl(url, {
        ...options,
        headers: {
          authorization: `Bearer ${secret}`,
          ...options?.headers,
        },
      });
    } catch {
      throw unavailable(failureCode, stripeErrorPresentation({ status: 503 }).message);
    }
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload || typeof payload !== 'object') {
      const stripeError = payload?.error;
      const presentation = stripeErrorPresentation({ ...stripeError, status: response.status });
      console.error('[Stripe Error]', JSON.stringify({ operation: failureCode, status: response.status, code: stripeError?.code, param: stripeError?.param, requestId: response.headers?.get?.('request-id') || stripeError?.request_id }));
      const fail = presentation.field && response.status === 400 ? badRequest : unavailable;
      throw fail(failureCode, presentation.message, {
        stripeCode: stripeError?.code ?? null,
        stripeParam: stripeError?.param ?? null,
        field: presentation.field ?? null,
      });
    }
    return payload;
  };
  const allowedOrigins = new Set(config.stripe.onboardingReturnOrigins);
  return {
    async createBackupCustomer({ driverSub, email, idempotencyKey }) {
      const form = new URLSearchParams({
        'metadata[driver_sub]': driverSub,
        'metadata[purpose]': 'driver_debt_backup',
      });
      if (email) form.set('email', email);
      const payload = await stripeRequest('https://api.stripe.com/v1/customers', {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          'idempotency-key': idempotencyKey,
        },
        body: form.toString(),
      }, 'STRIPE_BACKUP_CUSTOMER_FAILED', 'Stripe did not create the driver backup customer');
      if (typeof payload.id !== 'string' || !payload.id.startsWith('cus_')) {
        throw unavailable('STRIPE_BACKUP_CUSTOMER_FAILED', 'Stripe returned an invalid backup customer');
      }
      return { customerId: payload.id };
    },
    async createBackupSetupSession({ driverSub, customerId, successUrl, cancelUrl, idempotencyKey }) {
      if (!allowedOrigins.has(new URL(successUrl).origin) || !allowedOrigins.has(new URL(cancelUrl).origin)) {
        throw forbidden('BACKUP_REDIRECT_NOT_ALLOWED', 'Backup card redirect origin is not allowed');
      }
      const form = new URLSearchParams({
        mode: 'setup',
        currency: 'mxn',
        customer: customerId,
        client_reference_id: driverSub,
        success_url: successUrl,
        cancel_url: cancelUrl,
        'payment_method_types[0]': 'card',
        'setup_intent_data[metadata][driver_sub]': driverSub,
        'setup_intent_data[metadata][purpose]': 'driver_debt_backup',
        'metadata[driver_sub]': driverSub,
        'metadata[purpose]': 'driver_debt_backup',
        'custom_text[submit][message]': 'Esta tarjeta se guarda como respaldo. No se realizará ningún cargo ahora.',
      });
      const payload = await stripeRequest('https://api.stripe.com/v1/checkout/sessions', {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          'idempotency-key': idempotencyKey,
        },
        body: form.toString(),
      }, 'STRIPE_BACKUP_SETUP_FAILED', 'Stripe did not create the backup card setup session');
      if (typeof payload.id !== 'string'
        || !payload.id.startsWith('cs_')
        || typeof payload.url !== 'string'
        || !payload.url.startsWith('https://')) {
        throw unavailable('STRIPE_BACKUP_SETUP_FAILED', 'Stripe returned an invalid backup setup session');
      }
      const expiresAt = Number.isFinite(payload.expires_at)
        ? new Date(payload.expires_at * 1000).toISOString()
        : null;
      if (!expiresAt) throw unavailable('STRIPE_BACKUP_SETUP_FAILED', 'Stripe returned an invalid backup setup expiry');
      return { sessionId: payload.id, url: payload.url, expiresAt, customerId };
    },
    /**
     * Creates the SetupIntent consumed by the native PaymentSheet.  The
     * client_secret is intentionally returned only in this response: it is
     * never written to DynamoDB, an idempotency record, or a log.
     */
    async createBackupSetupIntent({ driverSub, customerId, idempotencyKey }) {
      const form = new URLSearchParams({
        customer: customerId,
        usage: 'off_session',
        'payment_method_types[0]': 'card',
        'metadata[driver_sub]': driverSub,
        'metadata[purpose]': 'driver_debt_backup',
      });
      const payload = await stripeRequest('https://api.stripe.com/v1/setup_intents', {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          'idempotency-key': idempotencyKey,
        },
        body: form.toString(),
      }, 'STRIPE_BACKUP_SETUP_FAILED', 'Stripe did not create the backup card setup intent');
      const validStatuses = new Set([
        'requires_payment_method', 'requires_confirmation', 'requires_action', 'processing', 'succeeded',
      ]);
      if (payload.object !== 'setup_intent'
        || typeof payload.id !== 'string'
        || !/^seti_(?:test_|live_)?[A-Za-z0-9_]+$/.test(payload.id)
        || typeof payload.client_secret !== 'string'
        || !/^seti_[A-Za-z0-9_]+_secret_[A-Za-z0-9_]+$/.test(payload.client_secret)
        || payload.customer !== customerId
        || payload.livemode !== config.stripe.expectedLivemode
        || !validStatuses.has(payload.status)
        || payload.usage !== 'off_session'
        || !Array.isArray(payload.payment_method_types)
        || !payload.payment_method_types.includes('card')
        || payload.metadata?.driver_sub !== driverSub
        || payload.metadata?.purpose !== 'driver_debt_backup') {
        throw unavailable('STRIPE_BACKUP_SETUP_FAILED', 'Stripe returned an invalid backup card setup intent');
      }
      return {
        setupIntentId: payload.id,
        clientSecret: payload.client_secret,
        customerId,
      };
    },
    async confirmBackupSetupSession({ driverSub, customerId, sessionId }) {
      const query = new URLSearchParams({
        'expand[0]': 'setup_intent',
        'expand[1]': 'setup_intent.payment_method',
      });
      const payload = await stripeRequest(
        `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}?${query.toString()}`,
        { method: 'GET' },
        'STRIPE_BACKUP_CONFIRM_FAILED',
        'Stripe backup card setup could not be confirmed',
      );
      const setupIntent = payload.setup_intent;
      const paymentMethod = setupIntent?.payment_method;
      if (payload.id !== sessionId
        || payload.mode !== 'setup'
        || payload.status !== 'complete'
        || payload.customer !== customerId
        || payload.client_reference_id !== driverSub
        || payload.metadata?.driver_sub !== driverSub
        || setupIntent?.object !== 'setup_intent'
        || setupIntent.status !== 'succeeded'
        || setupIntent.customer !== customerId
        || setupIntent.metadata?.driver_sub !== driverSub
        || paymentMethod?.object !== 'payment_method'
        || paymentMethod.type !== 'card'
        || paymentMethod.customer !== customerId
        || typeof paymentMethod.id !== 'string'
        || !paymentMethod.id.startsWith('pm_')
        || typeof paymentMethod.card?.brand !== 'string'
        || typeof paymentMethod.card?.last4 !== 'string'
        || !/^\d{4}$/.test(paymentMethod.card.last4)) {
        throw unavailable('STRIPE_BACKUP_CONFIRM_FAILED', 'Stripe backup card evidence is incomplete or belongs to another driver');
      }
      return {
        sessionId,
        setupIntentId: setupIntent.id,
        customerId,
        paymentMethodId: paymentMethod.id,
        brand: paymentMethod.card.brand,
        last4: paymentMethod.card.last4,
        expMonth: Number.isInteger(paymentMethod.card.exp_month) ? paymentMethod.card.exp_month : null,
        expYear: Number.isInteger(paymentMethod.card.exp_year) ? paymentMethod.card.exp_year : null,
      };
    },
    async confirmBackupSetupIntent({ driverSub, customerId, setupIntentId }) {
      const query = new URLSearchParams({ 'expand[0]': 'payment_method' });
      const payload = await stripeRequest(
        `https://api.stripe.com/v1/setup_intents/${encodeURIComponent(setupIntentId)}?${query.toString()}`,
        { method: 'GET' },
        'STRIPE_BACKUP_CONFIRM_FAILED',
        'Stripe backup card setup could not be confirmed',
      );
      const paymentMethod = payload.payment_method;
      if (payload.object !== 'setup_intent'
        || payload.id !== setupIntentId
        || !/^seti_(?:test_|live_)?[A-Za-z0-9_]+$/.test(payload.id)
        || payload.status !== 'succeeded'
        || payload.customer !== customerId
        || payload.livemode !== config.stripe.expectedLivemode
        || payload.usage !== 'off_session'
        || payload.metadata?.driver_sub !== driverSub
        || payload.metadata?.purpose !== 'driver_debt_backup'
        || paymentMethod?.object !== 'payment_method'
        || paymentMethod.type !== 'card'
        || paymentMethod.customer !== customerId
        || paymentMethod.livemode !== config.stripe.expectedLivemode
        || typeof paymentMethod.id !== 'string'
        || !/^pm_(?:test_|live_)?[A-Za-z0-9_]+$/.test(paymentMethod.id)
        || typeof paymentMethod.card?.brand !== 'string'
        || typeof paymentMethod.card?.last4 !== 'string'
        || !/^\d{4}$/.test(paymentMethod.card.last4)) {
        throw unavailable('STRIPE_BACKUP_CONFIRM_FAILED', 'Stripe backup card evidence is incomplete or belongs to another driver');
      }
      return {
        setupIntentId,
        customerId,
        paymentMethodId: paymentMethod.id,
        brand: paymentMethod.card.brand,
        last4: paymentMethod.card.last4,
        expMonth: Number.isInteger(paymentMethod.card.exp_month) ? paymentMethod.card.exp_month : null,
        expYear: Number.isInteger(paymentMethod.card.exp_year) ? paymentMethod.card.exp_year : null,
      };
    },
    async createAccount({ driverSub, email, profile, idempotencyKey, reserveCreation }) {
      // Send the validated identity and recorded consent in the creation request.
      // A rejected RFC must not leave a newly created account with an empty identity.
      const body = driverAccountCreateBody({ driverSub, email, profile, businessUrl: config.stripe.driverBusinessUrl });
      let payload;
      try {
        payload = await stripeRequest('https://api.stripe.com/v2/core/accounts', {
          method: 'POST', headers: { 'content-type': 'application/json', 'stripe-version': STRIPE_ACCOUNTS_V2_VERSION, 'idempotency-key': idempotencyKey }, body: JSON.stringify(body),
        }, 'STRIPE_ACCOUNT_CREATION_FAILED', 'No se pudo crear tu cuenta para depósitos');
      } catch (error) {
        if (error?.details?.stripeCode !== 'idempotency_error') throw error;
        payload = await recoverDriverAccount({ stripeRequest, driverSub, expectedLivemode: config.stripe.expectedLivemode, apiVersion: STRIPE_ACCOUNTS_V2_VERSION, allowMissing: true });
        if (!payload) {
          if (typeof reserveCreation !== 'function') throw forbidden('STRIPE_ACCOUNT_BINDING_FAILED', 'GO DELUXE necesita revisar la activación de tus depósitos.');
          const fingerprint = createHash('sha256').update(JSON.stringify(body)).digest('hex');
          const key = await reserveCreation(fingerprint);
          if (typeof key !== 'string' || !/^connect-recovery-v1:[a-f0-9-]{36}$/.test(key)) throw forbidden('STRIPE_ACCOUNT_BINDING_FAILED', 'No se pudo confirmar la operación para activar tus depósitos.');
          payload = await stripeRequest('https://api.stripe.com/v2/core/accounts', {
            method: 'POST', headers: { 'content-type': 'application/json', 'stripe-version': STRIPE_ACCOUNTS_V2_VERSION, 'idempotency-key': key }, body: JSON.stringify(body),
          }, 'STRIPE_ACCOUNT_CREATION_FAILED', 'No se pudo crear tu cuenta para depósitos');
        }
      }
      if (payload.object !== 'v2.core.account' || payload.livemode !== config.stripe.expectedLivemode || payload.dashboard !== 'none' || payload.defaults?.responsibilities?.requirements_collector !== 'application' || payload.metadata?.driver_sub !== driverSub || !payload.id?.startsWith('acct_') || !payload.applied_configurations?.includes('recipient')) {
        throw unavailable('STRIPE_ACCOUNT_CREATION_FAILED', 'Stripe no confirmó la configuración de la cuenta.');
      }
      return { accountId: payload.id };
    },
    async updateDriverVerification({ accountId, driverSub, email, profile, acceptance, idempotencyKey }) {
      const account = await stripeRequest('https://api.stripe.com/v1/accounts/' + encodeURIComponent(accountId), { method: 'GET' }, 'STRIPE_ACCOUNT_READ_FAILED', 'No se pudo consultar tu cuenta');
      if (account.id !== accountId || account.metadata?.driver_sub !== driverSub) throw forbidden('STRIPE_ACCOUNT_BINDING_FAILED', 'La cuenta no corresponde al conductor.');
      if (account.controller?.requirement_collection !== 'application' || account.controller?.stripe_dashboard?.type !== 'none') {
        throw unavailable('STRIPE_CUSTOM_MIGRATION_REQUIRED', 'Tu cuenta anterior necesita una actualización por GO DELUXE. Conservamos tus datos y tu cuenta bancaria.');
      }
      const form = driverAccountForm({ driverSub, email, profile, businessUrl: config.stripe.driverBusinessUrl });
      if (!account.tos_acceptance?.date) {
        if (!acceptance?.ip || !acceptance?.date) throw forbidden('STRIPE_AGREEMENT_REQUIRED', 'Acepta las condiciones para activar los depósitos.');
        form.set('tos_acceptance[date]', String(acceptance.date));
        form.set('tos_acceptance[ip]', acceptance.ip);
      }
      await stripeRequest('https://api.stripe.com/v1/accounts/' + encodeURIComponent(accountId), {
        method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'idempotency-key': idempotencyKey }, body: form.toString(),
      }, 'STRIPE_VERIFICATION_FAILED', 'No se pudieron enviar tus datos de verificación');
      return { accountId };
    },
    async getIdentityStatus({ accountId, driverSub }) {
      const account = await stripeRequest(`https://api.stripe.com/v1/accounts/${encodeURIComponent(accountId)}`, { method: 'GET' }, 'STRIPE_IDENTITY_READ_FAILED', 'No se pudo consultar la verificación');
      if (account.id !== accountId || account.metadata?.driver_sub !== driverSub || account.country !== 'MX' || account.business_type !== 'individual' || account.controller?.requirement_collection !== 'application') throw forbidden('STRIPE_ACCOUNT_BINDING_FAILED', 'La cuenta no corresponde a la verificación del conductor.');
      return identityStatus(account);
    },
    async submitIdentityDocument({ accountId, driverSub, front, back, idempotencyKey }) {
      const current = await this.getIdentityStatus({ accountId, driverSub });
      // Stripe rejects re-submitting the same document after a review failure.
      if (current.status !== 'REQUIRED' || current.documentAttached || current.documentRejected) return { ...current, submitted: false };
      const uploadSide = async (side, bytes) => {
        const upload = new FormData();
        upload.set('purpose', 'identity_document');
        const png = bytes[0] === 137;
        upload.set('file', new Blob([bytes], { type: png ? 'image/png' : 'image/jpeg' }), `identity-${side}.${png ? 'png' : 'jpg'}`);
        const file = await stripeRequest('https://files.stripe.com/v1/files', { method: 'POST', headers: { 'stripe-account': accountId, 'idempotency-key': `${idempotencyKey}:${side}` }, body: upload }, 'STRIPE_DOCUMENT_UPLOAD_FAILED', 'No se pudo enviar tu identificación');
        if (file.object !== 'file' || file.purpose !== 'identity_document' || !file.id?.startsWith('file_')) throw unavailable('STRIPE_DOCUMENT_UPLOAD_FAILED', 'Stripe no confirmó el documento.');
        return file.id;
      };
      const [frontId, backId] = await Promise.all([uploadSide('front', front), uploadSide('back', back)]);
      const form = new URLSearchParams({ 'individual[verification][document][front]': frontId, 'individual[verification][document][back]': backId });
      const updated = await stripeRequest(`https://api.stripe.com/v1/accounts/${encodeURIComponent(accountId)}`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'idempotency-key': `${idempotencyKey}:attach` }, body: form.toString() }, 'STRIPE_DOCUMENT_ATTACH_FAILED', 'No se pudo asociar la identificación');
      if (updated.id !== accountId || updated.metadata?.driver_sub !== driverSub) throw unavailable('STRIPE_DOCUMENT_ATTACH_FAILED', 'Stripe no confirmó la cuenta del documento.');
      return { ...identityStatus(updated), submitted: true };
    },
    async verifyAccountBinding({ accountId, driverSub }) {
      try {
        const payload = await stripeRequest(
          `https://api.stripe.com/v2/core/accounts/${encodeURIComponent(accountId)}`,
          { method: 'GET', headers: { 'stripe-version': STRIPE_ACCOUNTS_V2_VERSION } },
          'STRIPE_ACCOUNT_BINDING_FAILED',
          'Stripe connected account ownership could not be verified',
        );
        if (payload.object === 'v2.core.account'
          && payload.id === accountId
          && payload.livemode === config.stripe.expectedLivemode
          && payload.metadata?.driver_sub === driverSub) {
          return { accountId, driverSub };
        }
      } catch {
        const v1 = await stripeRequest(
          `https://api.stripe.com/v1/accounts/${encodeURIComponent(accountId)}`,
          { method: 'GET' },
          'STRIPE_ACCOUNT_BINDING_FAILED',
          'Stripe connected account ownership could not be verified',
        );
        if (v1.id === accountId && v1.metadata?.driver_sub === driverSub) {
          return { accountId, driverSub };
        }
      }
      throw unavailable('STRIPE_ACCOUNT_BINDING_FAILED', 'Stripe connected account belongs to a different driver or environment');
    },
    async attachBankAccount({ accountId, clabe, driverSub, clientIp, idempotencyKey }) {
      const form = new URLSearchParams({
        'external_account[object]': 'bank_account',
        'external_account[country]': 'MX',
        'external_account[currency]': 'mxn',
        'external_account[account_number]': clabe,
        default_for_currency: 'true',
      });
      const payload = await stripeRequest(`https://api.stripe.com/v1/accounts/${encodeURIComponent(accountId)}/external_accounts`, {
        method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'idempotency-key': idempotencyKey }, body: form.toString(),
      }, 'STRIPE_BANK_ACCOUNT_FAILED', 'Stripe could not attach the driver bank account');
      if (payload.object !== 'bank_account' || typeof payload.id !== 'string' || payload.account !== accountId || payload.last4 !== clabe.slice(-4)) {
        throw unavailable('STRIPE_BANK_ACCOUNT_FAILED', 'Stripe returned incomplete bank account evidence');
      }
      return { accountId, driverSub, bankAccountId: payload.id, last4: payload.last4, status: 'LINKED' };
    },
    async createAccountSession({ accountId }) {
      const form = new URLSearchParams({
        account: accountId,
        'components[account_onboarding][enabled]': 'true',
      });
      const payload = await stripeRequest('https://api.stripe.com/v1/account_sessions', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
      }, 'STRIPE_CONNECT_SESSION_FAILED', 'Stripe did not create the embedded onboarding session');
      const expiresAt = Number.isSafeInteger(payload.expires_at) && payload.expires_at * 1000 > now()
        ? new Date(payload.expires_at * 1000).toISOString()
        : null;
      const onboarding = payload.components?.account_onboarding;
      const unexpectedEnabledComponent = Object.entries(payload.components ?? {})
        .some(([name, value]) => name !== 'account_onboarding' && value?.enabled === true);
      if (payload.object !== 'account_session'
        || payload.account !== accountId
        || payload.livemode !== config.stripe.expectedLivemode
        || typeof payload.client_secret !== 'string'
        || !payload.client_secret.trim()
        || !expiresAt
        || onboarding?.enabled !== true
        || onboarding.features?.disable_stripe_user_authentication === true
        || unexpectedEnabledComponent) {
        throw unavailable('STRIPE_CONNECT_SESSION_FAILED', 'Stripe returned an invalid or over-privileged embedded onboarding session');
      }
      return { accountId, clientSecret: payload.client_secret, expiresAt };
    },
    async createOnboardingLink({ accountId, returnUrl, refreshUrl, idempotencyKey }) {
      if (!allowedOrigins.has(new URL(returnUrl).origin) || !allowedOrigins.has(new URL(refreshUrl).origin)) {
        throw forbidden('ONBOARDING_REDIRECT_NOT_ALLOWED', 'Stripe onboarding redirect origin is not allowed');
      }
      const body = {
        account: accountId,
        use_case: {
          type: 'account_onboarding',
          account_onboarding: {
            configurations: ['recipient'],
            collection_options: { fields: 'eventually_due', future_requirements: 'include' },
            return_url: returnUrl,
            refresh_url: refreshUrl,
          },
        },
      };
      const payload = await stripeRequest('https://api.stripe.com/v2/core/account_links', {
        method: 'POST', headers: {
          'content-type': 'application/json',
          'idempotency-key': idempotencyKey,
          'stripe-version': STRIPE_ACCOUNTS_V2_VERSION,
        }, body: JSON.stringify(body),
      }, 'STRIPE_ONBOARDING_FAILED', 'Stripe did not create an onboarding link');
      if (payload.object !== 'v2.core.account_link'
        || payload.account !== accountId
        || typeof payload.url !== 'string'
        || !payload.url.startsWith('https://')) {
        throw unavailable('STRIPE_ONBOARDING_FAILED', 'Stripe returned an invalid onboarding URL');
      }
      const expiresAtMs = typeof payload.expires_at === 'string'
        ? Date.parse(payload.expires_at)
        : Number.NaN;
      const expiresAt = Number.isFinite(expiresAtMs)
        ? new Date(expiresAtMs).toISOString()
        : null;
      if (!expiresAt) throw unavailable('STRIPE_ONBOARDING_FAILED', 'Stripe returned an invalid onboarding expiry');
      return { url: payload.url, expiresAt, accountId };
    },
    async ensureAutomaticPayouts(accountId) {
      // Accounts v2 automatically requests bank payouts when
      // recipient.stripe_balance.stripe_transfers is requested. The platform
      // controls its own weekly transfer cadence; the connected account owns
      // the subsequent bank-arrival timing.
      return { accountId, interval: 'stripe_managed' };
    },
    async ensurePlatformManagedPayouts(accountId) {
      const form = new URLSearchParams({
        'payments[payouts][schedule][interval]': 'manual',
      });
      const payload = await stripeRequest('https://api.stripe.com/v1/balance_settings', {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          'stripe-account': accountId,
        },
        body: form.toString(),
      }, 'STRIPE_PAYOUT_SCHEDULE_FAILED', 'Stripe did not enable platform-managed bank payouts');
      const interval = payload.payments?.payouts?.schedule?.interval
        ?? payload.payouts?.schedule?.interval
        ?? null;
      if (interval !== 'manual') {
        throw unavailable('STRIPE_PAYOUT_SCHEDULE_FAILED', 'Stripe returned an invalid bank payout schedule');
      }
      return { accountId, interval };
    },
    async getAccount(accountId) {
      const include = new URLSearchParams({
        'include[0]': 'configuration.recipient',
        'include[1]': 'requirements',
        'include[2]': 'identity',
        'include[3]': 'defaults',
      });
      let payload;
      let isV2 = true;
      try {
        payload = await stripeRequest(
          `https://api.stripe.com/v2/core/accounts/${encodeURIComponent(accountId)}?${include.toString()}`,
          { method: 'GET', headers: { 'stripe-version': STRIPE_ACCOUNTS_V2_VERSION } },
          'STRIPE_ACCOUNT_READ_FAILED',
          'Stripe connected account could not be refreshed',
        );
        if (payload.object !== 'v2.core.account'
          || payload.id !== accountId
          || !String(payload.id).startsWith('acct_')
          || payload.livemode !== config.stripe.expectedLivemode
          || !Array.isArray(payload.applied_configurations)
          || !payload.applied_configurations.includes('recipient')) {
          isV2 = false;
        }
      } catch {
        isV2 = false;
      }
      if (!isV2) {
        const v1 = await stripeRequest(
          `https://api.stripe.com/v1/accounts/${encodeURIComponent(accountId)}`,
          { method: 'GET' },
          'STRIPE_ACCOUNT_READ_FAILED',
          'Stripe connected account could not be refreshed',
        );
        const externalPayload = await stripeRequest(
          `https://api.stripe.com/v1/accounts/${encodeURIComponent(accountId)}/external_accounts?object=bank_account&limit=10`,
          { method: 'GET' },
          'STRIPE_ACCOUNT_READ_FAILED',
          'Stripe connected bank account could not be refreshed',
        );
        const externalAccount = payoutBank(externalPayload);
        const payoutsEnabled = Boolean(v1.payouts_enabled);
        const reqs = [
          ...(v1.requirements?.currently_due ?? []),
          ...(v1.requirements?.past_due ?? []),
          ...(v1.requirements?.eventually_due ?? []),
        ];
        return {
          accountId,
          status: payoutsEnabled ? 'ACTIVE' : (v1.details_submitted ? 'PENDING_VERIFICATION' : 'RESTRICTED'),
          chargesEnabled: Boolean(v1.charges_enabled),
          payoutsEnabled,
          detailsSubmitted: Boolean(v1.details_submitted),
          requirements: [...new Set(reqs)].sort(),
          disabledReason: v1.requirements?.disabled_reason ?? null,
          currentDeadline: null,
          bankLast4: typeof externalAccount?.last4 === 'string' ? externalAccount.last4 : null,
          bankAccountId: typeof externalAccount?.id === 'string' ? externalAccount.id : null,
          bankName: typeof externalAccount?.bank_name === 'string' ? externalAccount.bank_name : null,
        };
      }
      const stripeBalance = payload.configuration?.recipient?.capabilities?.stripe_balance;
      const transfers = stripeBalance?.stripe_transfers;
      const payouts = stripeBalance?.payouts;
      const capabilityDetails = [
        ...(Array.isArray(transfers?.status_details) ? transfers.status_details : []),
        ...(Array.isArray(payouts?.status_details) ? payouts.status_details : []),
      ];
      const requirementEntries = Array.isArray(payload.requirements?.entries) ? payload.requirements.entries : [];
      const requirements = [...new Set(requirementEntries.flatMap(entry => {
        if (!entry || typeof entry !== 'object') return [];
        if (typeof entry.description === 'string' && entry.description.trim()) return [entry.description.trim()];
        if (typeof entry.id === 'string' && entry.id.trim()) return [entry.id.trim()];
        return [];
      }))];
      const transfersEnabled = transfers?.status === 'active';
      const payoutsEnabled = payouts?.status === 'active';
      const restricted = [transfers?.status, payouts?.status].some(value => value === 'restricted' || value === 'unsupported');
      const detailsSubmitted = transfersEnabled && payoutsEnabled || requirementEntries.length === 0 && !restricted;
      const deadlineValues = requirementEntries.flatMap(entry => {
        const candidate = entry?.impact?.restricts_capabilities?.deadline?.at
          ?? entry?.impact?.restricts_payouts?.deadline?.at
          ?? null;
        const parsed = typeof candidate === 'string' ? Date.parse(candidate) : Number.NaN;
        return Number.isFinite(parsed) ? [parsed] : [];
      });
      const externalPayload = await stripeRequest(
        `https://api.stripe.com/v1/accounts/${encodeURIComponent(accountId)}/external_accounts?object=bank_account&limit=10`,
        { method: 'GET' },
        'STRIPE_ACCOUNT_READ_FAILED',
        'Stripe connected bank account could not be refreshed',
      );
      const externalAccount = payoutBank(externalPayload);
      return {
        accountId,
        status: transfersEnabled && payoutsEnabled
          ? 'ACTIVE'
          : restricted ? 'RESTRICTED' : 'PENDING_VERIFICATION',
        chargesEnabled: false,
        payoutsEnabled,
        detailsSubmitted,
        requirements,
        disabledReason: capabilityDetails.map(detail => detail?.code).find(value => typeof value === 'string') ?? null,
        currentDeadline: deadlineValues.length ? new Date(Math.min(...deadlineValues)).toISOString() : null,
        bankLast4: typeof externalAccount?.last4 === 'string' ? externalAccount.last4 : null,
        bankAccountId: typeof externalAccount?.id === 'string' ? externalAccount.id : null,
        bankName: typeof externalAccount?.bank_name === 'string' ? externalAccount.bank_name : null,
      };
    },
    async listPayouts({ accountId, limit = 20, nextToken }) {
      const boundedLimit = Math.max(1, Math.min(100, Number.isInteger(limit) ? limit : 20));
      const query = new URLSearchParams({ limit: String(boundedLimit) });
      query.append('expand[]', 'data.destination');
      if (nextToken) query.set('starting_after', nextToken);
      const payload = await stripeRequest(
        `https://api.stripe.com/v1/payouts?${query.toString()}`,
        { method: 'GET', headers: { 'stripe-account': accountId } },
        'STRIPE_PAYOUTS_READ_FAILED',
        'Stripe payout history could not be refreshed',
      );
      const data = Array.isArray(payload.data) ? payload.data : [];
      const items = data.flatMap(item => {
        if (!item
          || typeof item.id !== 'string'
          || !item.id.startsWith('po_')
          || !Number.isSafeInteger(item.amount)
          || item.amount <= 0
          || item.currency !== 'mxn') return [];
        const scheduledAt = Number.isFinite(item.created) ? new Date(item.created * 1000).toISOString() : null;
        const estimatedArrivalAt = Number.isFinite(item.arrival_date)
          ? new Date(item.arrival_date * 1000).toISOString()
          : null;
        const destination = item.destination && typeof item.destination === 'object'
          ? item.destination
          : null;
        return [{
          id: item.id,
          amountCents: item.amount,
          currency: typeof item.currency === 'string' ? item.currency.toUpperCase() : 'MXN',
          status: item.status === 'paid' ? 'PAID' : item.status === 'failed' ? 'FAILED' : item.status === 'canceled' ? 'CANCELED' : 'IN_TRANSIT',
          scheduledAt,
          paidAt: null,
          estimatedArrivalAt,
          failureReason: typeof item.failure_message === 'string'
            ? item.failure_message
            : typeof item.failure_code === 'string' ? item.failure_code : null,
          destinationLast4: typeof destination?.last4 === 'string' && /^\d{4}$/.test(destination.last4)
            ? destination.last4
            : typeof item.metadata?.destination_last4 === 'string' && /^\d{4}$/.test(item.metadata.destination_last4)
              ? item.metadata.destination_last4
              : null,
          destinationBankName: typeof destination?.bank_name === 'string' ? destination.bank_name : null,
        }];
      });
      return {
        items,
        nextToken: payload.has_more === true && data.length
          ? (typeof data.at(-1)?.id === 'string' ? data.at(-1).id : null)
          : null,
      };
    },
    async getBalance(accountId, currency = 'MXN') {
      const payload = await stripeRequest(
        'https://api.stripe.com/v1/balance',
        { method: 'GET', headers: { 'stripe-account': accountId } },
        'STRIPE_BALANCE_READ_FAILED',
        'Stripe connected balance could not be refreshed',
      );
      const normalizedCurrency = String(currency).trim().toLowerCase();
      const amountFor = entries => (Array.isArray(entries) ? entries : [])
        .filter(item => item?.currency === normalizedCurrency && Number.isSafeInteger(item.amount))
        .reduce((sum, item) => sum + item.amount, 0);
      return {
        availableCents: amountFor(payload.available),
        pendingCents: amountFor(payload.pending),
        currency: normalizedCurrency.toUpperCase(),
      };
    },
    async getPlatformBalance(currency = 'MXN') {
      const payload = await stripeRequest(
        'https://api.stripe.com/v1/balance',
        { method: 'GET' },
        'STRIPE_PLATFORM_BALANCE_READ_FAILED',
        'Stripe platform balance could not be refreshed',
      );
      const normalizedCurrency = String(currency).trim().toLowerCase();
      const availableCents = (Array.isArray(payload.available) ? payload.available : [])
        .filter(item => item?.currency === normalizedCurrency && Number.isSafeInteger(item.amount))
        .reduce((sum, item) => sum + item.amount, 0);
      return { availableCents, currency: normalizedCurrency.toUpperCase() };
    },
    async findPayout({ accountId, amountCents, currency = 'MXN', canonicalPayoutId, transferId, attempt = 0 }) {
      const matches = [];
      const cursors = new Set();
      let cursor;
      // Exhaust the bounded history before concluding that no payout exists.
      // Stopping at the first match could miss a duplicate on a later page.
      for (let page = 0; page < 1000; page += 1) {
        const query = new URLSearchParams({ limit: '100' });
        if (cursor) query.set('starting_after', cursor);
        const payload = await stripeRequest(
          `https://api.stripe.com/v1/payouts?${query}`,
          { method: 'GET', headers: { 'stripe-account': accountId } },
          'STRIPE_PAYOUT_RECONCILIATION_FAILED', 'Stripe bank payout state could not be reconciled',
        );
        if (!Array.isArray(payload.data)) throw unavailable('STRIPE_PAYOUT_RECONCILIATION_FAILED', 'Invalid bank payout history');
        matches.push(...payload.data.filter(item => item?.metadata?.canonical_payout_id === canonicalPayoutId
          && String(item.metadata.payout_attempt ?? '0') === String(attempt)));
        if (payload.has_more !== true) break;
        cursor = payload.data.at(-1)?.id;
        if (!cursor?.startsWith('po_') || cursors.has(cursor) || page === 999) {
          throw unavailable('STRIPE_PAYOUT_RECONCILIATION_FAILED', 'Stripe returned an incomplete bank payout reconciliation');
        }
        cursors.add(cursor);
      }
      if (matches.length > 1) {
        throw unavailable('STRIPE_PAYOUT_DUPLICATE', 'Stripe contains multiple bank payouts for one canonical payout');
      }
      if (!matches.length) return null;
      const payout = matches[0];
      const expectedCurrency = String(currency).trim().toLowerCase();
      if (payout.amount !== amountCents || payout.currency !== expectedCurrency
        || transferId && payout.metadata?.transfer_id !== transferId) {
        throw unavailable('STRIPE_PAYOUT_CONFLICT', 'Stripe bank payout amount conflicts with the canonical payout');
      }
      if (!payout.id?.startsWith('po_') || !['pending', 'in_transit', 'paid', 'failed', 'canceled'].includes(payout.status)) {
        throw unavailable('STRIPE_PAYOUT_CONFLICT', 'Stripe returned an invalid bank payout');
      }
      return {
        payoutId: payout.id,
        accountId,
        amountCents: payout.amount,
        currency: payout.currency.toUpperCase(),
        status: payout.status,
        ...(['failed', 'canceled'].includes(payout.status) ? {
          failureBalanceTransaction: payout.failure_balance_transaction ?? null,
          failureCode: payout.failure_code ?? null,
          destinationId: typeof payout.destination === 'string' ? payout.destination : payout.destination?.id ?? null,
        } : {}),
        reconciled: true,
      };
    },
    async getPayout({ accountId, payoutId, amountCents, currency = 'MXN', canonicalPayoutId, transferId, attempt = 0 }) {
      if (!/^po_[A-Za-z0-9_]+$/.test(payoutId)) throw unavailable('STRIPE_PAYOUT_INVALID', 'Invalid payout reference');
      const payout = await stripeRequest(`https://api.stripe.com/v1/payouts/${payoutId}`, {
        method: 'GET', headers: { 'stripe-account': accountId },
      }, 'STRIPE_PAYOUT_RECONCILIATION_FAILED', 'Stripe bank payout could not be refreshed');
      if (payout.id !== payoutId || payout.amount !== amountCents || payout.currency !== currency.toLowerCase()
        || payout.metadata?.canonical_payout_id !== canonicalPayoutId || payout.metadata?.transfer_id !== transferId
        || String(payout.metadata?.payout_attempt ?? '0') !== String(attempt)
        || !['pending', 'in_transit', 'paid', 'failed', 'canceled'].includes(payout.status)) {
        throw unavailable('STRIPE_PAYOUT_CONFLICT', 'Bank payout evidence conflicts with its reservation');
      }
      return {
        payoutId, accountId, amountCents, currency: currency.toUpperCase(), status: payout.status,
        failureBalanceTransaction: payout.failure_balance_transaction ?? null,
        failureCode: payout.failure_code ?? null, reconciled: true,
        destinationId: typeof payout.destination === 'string' ? payout.destination : payout.destination?.id ?? null,
      };
    },
    async confirmPayoutReturn({ accountId, payoutId, failureBalanceTransaction, amountCents, currency = 'MXN' }) {
      if (!/^txn_[A-Za-z0-9_]+$/.test(failureBalanceTransaction ?? '')) return false;
      const transaction = await stripeRequest(`https://api.stripe.com/v1/balance_transactions/${failureBalanceTransaction}`, {
        method: 'GET', headers: { 'stripe-account': accountId },
      }, 'STRIPE_PAYOUT_RETURN_UNCONFIRMED', 'The bank payout return could not be confirmed');
      return transaction.id === failureBalanceTransaction && transaction.source === payoutId
        && ['payout_failure', 'payout_cancel'].includes(transaction.type)
        && transaction.currency === currency.toLowerCase() && transaction.amount === amountCents
        && transaction.net >= amountCents && transaction.status === 'available';
    },
    async createPayout({ accountId, amountCents, currency = 'MXN', canonicalPayoutId, transferId, destinationLast4, bankAccountId, idempotencyKey, attempt = 0 }) {
      if (!Number.isSafeInteger(amountCents) || amountCents <= 0) {
        throw unavailable('STRIPE_PAYOUT_INVALID', 'Stripe bank payout amount must be a positive integer');
      }
      const form = new URLSearchParams({
        amount: String(amountCents),
        currency: String(currency).trim().toLowerCase(),
        source_type: 'card',
        'metadata[canonical_payout_id]': canonicalPayoutId,
        'metadata[transfer_id]': transferId,
      });
      if (attempt > 0) form.set('metadata[payout_attempt]', String(attempt));
      if (bankAccountId) {
        if (!/^ba_[A-Za-z0-9_]+$/.test(bankAccountId)) throw unavailable('STRIPE_PAYOUT_INVALID', 'Invalid bank destination');
        form.set('destination', bankAccountId);
      }
      if (typeof destinationLast4 === 'string' && /^\d{4}$/.test(destinationLast4)) {
        form.set('metadata[destination_last4]', destinationLast4);
      }
      const payload = await stripeRequest('https://api.stripe.com/v1/payouts', {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          'idempotency-key': idempotencyKey,
          'stripe-account': accountId,
        },
        body: form.toString(),
      }, 'STRIPE_PAYOUT_FAILED', 'Stripe did not create the driver bank payout');
      const expectedCurrency = String(currency).trim().toLowerCase();
      if (typeof payload.id !== 'string'
        || !payload.id.startsWith('po_')
        || payload.amount !== amountCents
        || payload.currency !== expectedCurrency
        || payload.metadata?.canonical_payout_id !== canonicalPayoutId
        || payload.metadata?.transfer_id !== transferId
        || String(payload.metadata?.payout_attempt ?? '0') !== String(attempt)
        || payload.status === 'failed'
        || payload.status === 'canceled') {
        throw unavailable('STRIPE_PAYOUT_FAILED', 'Stripe returned an invalid driver bank payout');
      }
      return {
        payoutId: payload.id,
        accountId,
        amountCents: payload.amount,
        currency: payload.currency.toUpperCase(),
        status: payload.status,
        reconciled: false,
      };
    },
    async findTransfer({ accountId, amountCents, currency = 'MXN', transferGroup }) {
      const query = new URLSearchParams({
        destination: accountId,
        transfer_group: transferGroup,
        limit: '100',
      });
      const payload = await stripeRequest(
        `https://api.stripe.com/v1/transfers?${query.toString()}`,
        { method: 'GET' },
        'STRIPE_TRANSFER_RECONCILIATION_FAILED',
        'Stripe transfer state could not be reconciled',
      );
      if (!Array.isArray(payload.data) || payload.has_more === true) {
        throw unavailable('STRIPE_TRANSFER_RECONCILIATION_FAILED', 'Stripe returned an incomplete transfer reconciliation');
      }
      const matches = payload.data.filter(transfer => transfer
        && typeof transfer.id === 'string'
        && transfer.id.startsWith('tr_')
        && transfer.destination === accountId
        && transfer.transfer_group === transferGroup);
      if (matches.length > 1) {
        throw unavailable('STRIPE_TRANSFER_DUPLICATE', 'Stripe contains multiple transfers for one canonical payout');
      }
      if (!matches.length) return null;
      const transfer = matches[0];
      const expectedCurrency = String(currency).trim().toLowerCase();
      if (transfer.reversed !== false || transfer.amount_reversed !== 0) {
        throw unavailable('STRIPE_TRANSFER_REVERSED', 'Stripe transfer was reversed and requires reconciliation');
      }
      if (transfer.amount !== amountCents || transfer.currency !== expectedCurrency) {
        throw unavailable('STRIPE_TRANSFER_CONFLICT', 'Stripe transfer amount conflicts with the canonical payout');
      }
      return {
        transferId: transfer.id,
        accountId,
        amountCents: transfer.amount,
        currency: transfer.currency.toUpperCase(),
        reconciled: true,
      };
    },
    async createTransfer({ accountId, amountCents, currency = 'MXN', idempotencyKey, transferGroup, metadata = {} }) {
      if (!Number.isSafeInteger(amountCents) || amountCents <= 0) {
        throw unavailable('STRIPE_TRANSFER_INVALID', 'Stripe transfer amount must be a positive integer');
      }
      const form = new URLSearchParams({
        amount: String(amountCents),
        currency: String(currency).trim().toLowerCase(),
        destination: accountId,
        transfer_group: transferGroup,
      });
      Object.entries(metadata).forEach(([key, value]) => {
        if (value !== undefined && value !== null) form.set(`metadata[${key}]`, String(value));
      });
      const payload = await stripeRequest('https://api.stripe.com/v1/transfers', {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          'idempotency-key': idempotencyKey,
        },
        body: form.toString(),
      }, 'STRIPE_TRANSFER_FAILED', 'Stripe did not create the driver transfer');
      if (typeof payload.id !== 'string'
        || !payload.id.startsWith('tr_')
        || payload.destination !== accountId
        || payload.transfer_group !== transferGroup
        || payload.amount !== amountCents
        || payload.currency !== String(currency).trim().toLowerCase()
        || payload.reversed !== false
        || payload.amount_reversed !== 0) {
        throw unavailable('STRIPE_TRANSFER_FAILED', 'Stripe returned an invalid driver transfer');
      }
      return {
        transferId: payload.id,
        accountId,
        amountCents: payload.amount,
        currency: payload.currency.toUpperCase(),
        reconciled: false,
      };
    },
  };
}
