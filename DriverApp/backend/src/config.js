import { AppError } from './errors.js';

const REQUIRED = Object.freeze([
  'AWS_REGION', 'COGNITO_ISSUER', 'COGNITO_DRIVER_APP_CLIENT_IDS',
  'ORDER_TABLE_NAME', 'CAR_TABLE_NAME', 'USER_TABLE_NAME', 'PROVIDER_TABLE_NAME', 'PAYOUT_TABLE_NAME',
  'DRIVER_BALANCE_TABLE_NAME', 'DRIVER_BALANCE_MOVEMENT_TABLE_NAME', 'MESSAGE_TABLE_NAME',
  'DRIVER_LOCK_TABLE_NAME', 'DRIVER_RUNTIME_TABLE_NAME', 'DRIVER_AUDIT_TABLE_NAME',
  'DRIVER_IDEMPOTENCY_TABLE_NAME', 'DRIVER_TRIP_HISTORY_TABLE_NAME',
  'DRIVER_EVENT_OUTBOX_TABLE_NAME', 'DRIVER_LOCATION_OUTBOX_TABLE_NAME',
  'DRIVER_OFFER_DECLINE_TABLE_NAME', 'DRIVER_SESSION_TABLE_NAME', 'APPSYNC_GRAPHQL_URL',
  'DRIVER_PROFILE_TABLE_NAME', 'DRIVER_SOS_ALERT_TABLE_NAME', 'ADMIN_NOTIFICATION_TABLE_NAME',
  'FINANCIAL_LEDGER_CUTOVER_AT',
]);

export function loadConfig(env = process.env, options = {}) {
  const missing = REQUIRED.filter(name => typeof env[name] !== 'string' || env[name].trim() === '');
  if (options.requirePassengerAuth) {
    for (const name of ['COGNITO_PASSENGER_ISSUER', 'COGNITO_PASSENGER_APP_CLIENT_IDS']) {
      if (typeof env[name] !== 'string' || env[name].trim() === '') missing.push(name);
    }
  }
  if (options.requireFcmConfig && (typeof env.FCM_SERVICE_ACCOUNT_SECRET_ARN !== 'string' || env.FCM_SERVICE_ACCOUNT_SECRET_ARN.trim() === '')) {
    missing.push('FCM_SERVICE_ACCOUNT_SECRET_ARN');
  }
  if (options.requireStripeWebhookConfig) {
    for (const name of ['STRIPE_SECRET_ARN', 'STRIPE_CONNECT_WEBHOOK_SECRET_ARN']) {
      if (typeof env[name] !== 'string' || env[name].trim() === '') missing.push(name);
    }
  }
  if (missing.length) throw new AppError(500, 'CONFIG_INVALID', 'Required backend configuration is missing', { missing: [...new Set(missing)].sort() });
  const parseClientIds = (value, name) => {
    const clientIds = value.split(',').map(item => item.trim()).filter(Boolean);
    if (!clientIds.length) throw new AppError(500, 'CONFIG_INVALID', `${name} must contain at least one client id`);
    return clientIds;
  };
  const appClientIds = parseClientIds(env.COGNITO_DRIVER_APP_CLIENT_IDS, 'COGNITO_DRIVER_APP_CLIENT_IDS');
  const passengerAuth = options.requirePassengerAuth
    ? (() => {
      const requiredGroup = env.COGNITO_PASSENGER_GROUP?.trim() || null;
      if (requiredGroup && !/^[A-Za-z0-9_-]{1,128}$/.test(requiredGroup)) {
        throw new AppError(500, 'CONFIG_INVALID', 'COGNITO_PASSENGER_GROUP must be a valid Cognito group name');
      }
      return {
        issuer: env.COGNITO_PASSENGER_ISSUER.replace(/\/$/, ''),
        appClientIds: parseClientIds(env.COGNITO_PASSENGER_APP_CLIENT_IDS, 'COGNITO_PASSENGER_APP_CLIENT_IDS'),
        requiredGroup,
      };
    })()
    : null;
  const declineTtlSeconds = Number(env.OFFER_DECLINE_TTL_SECONDS ?? 300);
  if (!Number.isInteger(declineTtlSeconds) || declineTtlSeconds < 30 || declineTtlSeconds > 86400) {
    throw new AppError(500, 'CONFIG_INVALID', 'OFFER_DECLINE_TTL_SECONDS must be an integer from 30 to 86400');
  }
  const offerTtlSeconds = Number(env.ORDER_OFFER_TTL_SECONDS ?? 60);
  if (!Number.isInteger(offerTtlSeconds) || offerTtlSeconds < 15 || offerTtlSeconds > 300) {
    throw new AppError(500, 'CONFIG_INVALID', 'ORDER_OFFER_TTL_SECONDS must be an integer from 15 to 300');
  }
  const cancellationSweepLimit = Number(env.CANCELLATION_SWEEP_LIMIT ?? 25);
  if (!Number.isInteger(cancellationSweepLimit) || cancellationSweepLimit < 1 || cancellationSweepLimit > 100) {
    throw new AppError(500, 'CONFIG_INVALID', 'CANCELLATION_SWEEP_LIMIT must be an integer from 1 to 100');
  }
  const cashDebtLimitCents = Number(env.CASH_DEBT_LIMIT_CENTS ?? 50000);
  if (!Number.isSafeInteger(cashDebtLimitCents) || cashDebtLimitCents < 10000 || cashDebtLimitCents > 1000000) {
    throw new AppError(500, 'CONFIG_INVALID', 'CASH_DEBT_LIMIT_CENTS must be integer cents from 10000 to 1000000');
  }
  const financialLedgerCutoverAt = env.FINANCIAL_LEDGER_CUTOVER_AT?.trim();
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(financialLedgerCutoverAt ?? '')
    || new Date(financialLedgerCutoverAt).toISOString() !== financialLedgerCutoverAt) {
    throw new AppError(500, 'CONFIG_INVALID', 'FINANCIAL_LEDGER_CUTOVER_AT must be a canonical UTC ISO timestamp');
  }
  const stripeSecretArn = env.STRIPE_SECRET_ARN?.trim() || null;
  if (stripeSecretArn && !/^arn:[^:]+:secretsmanager:[^:]+:\d{12}:secret:.+/.test(stripeSecretArn)) {
    throw new AppError(500, 'CONFIG_INVALID', 'STRIPE_SECRET_ARN must be a Secrets Manager ARN');
  }
  const onboardingReturnOrigins = (env.STRIPE_ONBOARDING_RETURN_ORIGINS ?? '')
    .split(',')
    .map(value => value.trim())
    .filter(Boolean)
    .map(value => {
      try {
        const url = new URL(value);
        if (url.protocol !== 'https:' || url.origin !== value.replace(/\/$/, '')) throw new Error();
        return url.origin;
      } catch {
        throw new AppError(500, 'CONFIG_INVALID', 'STRIPE_ONBOARDING_RETURN_ORIGINS must contain HTTPS origins without paths');
      }
    });
  const stripeWebhookSecretArn = env.STRIPE_CONNECT_WEBHOOK_SECRET_ARN?.trim() || null;
  if (stripeWebhookSecretArn && !/^arn:[^:]+:secretsmanager:[^:]+:\d{12}:secret:.+/.test(stripeWebhookSecretArn)) {
    throw new AppError(500, 'CONFIG_INVALID', 'STRIPE_CONNECT_WEBHOOK_SECRET_ARN must be a Secrets Manager ARN');
  }
  const expectedLivemodeRaw = env.STRIPE_EXPECTED_LIVEMODE?.trim().toLowerCase() || 'false';
  if (!['true', 'false'].includes(expectedLivemodeRaw)) {
    throw new AppError(500, 'CONFIG_INVALID', 'STRIPE_EXPECTED_LIVEMODE must be true or false');
  }
  return Object.freeze({
    region: env.AWS_REGION,
    auth: { issuer: env.COGNITO_ISSUER.replace(/\/$/, ''), appClientIds },
    passengerAuth,
    admin: {
      issuer: (env.COGNITO_ADMIN_ISSUER?.trim() || env.COGNITO_ISSUER).replace(/\/$/, ''),
      appClientIds: (env.COGNITO_ADMIN_APP_CLIENT_ID?.trim() || env.COGNITO_DRIVER_APP_CLIENT_IDS).split(',').map(value => value.trim()).filter(Boolean),
      groupName: env.COGNITO_ADMIN_GROUP?.trim() || 'DRIVER_REVIEWERS',
      documentsBucket: env.DRIVER_DOCUMENTS_BUCKET_NAME?.trim() || null,
    },
    declineTtlSeconds,
    cashDebtLimitCents,
    financialLedgerCutoverAt,
    tables: {
      order: env.ORDER_TABLE_NAME, car: env.CAR_TABLE_NAME, user: env.USER_TABLE_NAME, provider: env.PROVIDER_TABLE_NAME,
      payout: env.PAYOUT_TABLE_NAME, balance: env.DRIVER_BALANCE_TABLE_NAME,
      balanceMovement: env.DRIVER_BALANCE_MOVEMENT_TABLE_NAME, message: env.MESSAGE_TABLE_NAME,
      lock: env.DRIVER_LOCK_TABLE_NAME, runtime: env.DRIVER_RUNTIME_TABLE_NAME, audit: env.DRIVER_AUDIT_TABLE_NAME,
      idempotency: env.DRIVER_IDEMPOTENCY_TABLE_NAME, tripHistory: env.DRIVER_TRIP_HISTORY_TABLE_NAME,
      eventOutbox: env.DRIVER_EVENT_OUTBOX_TABLE_NAME, locationOutbox: env.DRIVER_LOCATION_OUTBOX_TABLE_NAME,
      offerDecline: env.DRIVER_OFFER_DECLINE_TABLE_NAME, session: env.DRIVER_SESSION_TABLE_NAME,
      profile: env.DRIVER_PROFILE_TABLE_NAME, sosAlert: env.DRIVER_SOS_ALERT_TABLE_NAME,
      adminNotification: env.ADMIN_NOTIFICATION_TABLE_NAME,
    },
    indexes: {
      orderStatus: env.ORDER_STATUS_INDEX_NAME, carUser: env.CAR_USER_INDEX_NAME,
      providerUser: env.PROVIDER_USER_INDEX_NAME, payoutProvider: env.PAYOUT_PROVIDER_INDEX_NAME,
      balanceProvider: env.DRIVER_BALANCE_PROVIDER_INDEX_NAME,
    },
    appsyncGraphqlUrl: env.APPSYNC_GRAPHQL_URL,
    // API key is backend-only. It is never shipped in DriverApp; when absent,
    // AppSync projection uses the Lambda execution role (SigV4/IAM).
    appsyncApiKey: env.APPSYNC_API_KEY?.trim() || null,
    stripe: {
      secretArn: stripeSecretArn,
      webhookSecretArn: stripeWebhookSecretArn,
      expectedLivemode: expectedLivemodeRaw === 'true',
      onboardingReturnOrigins,
      driverBusinessUrl: env.STRIPE_DRIVER_BUSINESS_URL?.trim() || null,
    },
    fcm: {
      serviceAccountSecretArn: env.FCM_SERVICE_ACCOUNT_SECRET_ARN?.trim() || null,
      offerTtlSeconds,
    },
    reconciliation: { cancellationSweepLimit },
  });
}

export { REQUIRED as REQUIRED_ENV_VARS };
