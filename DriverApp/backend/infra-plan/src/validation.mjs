const TOP_LEVEL_KEYS = Object.freeze([
  'schemaVersion', 'environment', 'awsAccountId', 'apiId', 'apiName', 'region',
  'userPoolId', 'passengerClientId', 'driverClientId', 'previousState',
]);
const AUTH_TYPES = new Set(['AMAZON_COGNITO_USER_POOLS', 'API_KEY', 'AWS_IAM', 'OPENID_CONNECT', 'AWS_LAMBDA']);
const PROVIDER_KEYS = Object.freeze(['authenticationType', 'userPoolConfig', 'openIDConnectConfig', 'lambdaAuthorizerConfig']);
const SECRET_KEY_PATTERN = /(?:secret|password|credential|authorization|accesskey|privatekey|token|apikey)/i;
const SECRET_VALUE_PATTERNS = [
  /^sk_(?:live|test)_/i,
  /^da2-[A-Za-z0-9_-]+$/,
  /^(?:AKIA|ASIA)[A-Z0-9]{12,}$/,
  /^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/,
  /-----BEGIN [A-Z ]+PRIVATE KEY-----/,
];

function fail(code, details) { const error = new Error(code); error.code = code; error.details = details; throw error; }
function exactKeys(value, allowed, path) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('INVALID_OBJECT', path);
  const unknown = Object.keys(value).filter(key => !allowed.includes(key));
  if (unknown.length) fail('UNKNOWN_FIELDS', { path, fields: unknown.sort() });
}
function requiredString(value, code, max = 2048) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) fail(code);
  return value.trim();
}
const optionalString = (value, code, max) => value === undefined ? undefined : requiredString(value, code, max);
function optionalInteger(value, code, min, max) {
  if (value === undefined) return undefined;
  if (!Number.isInteger(value) || value < min || value > max) fail(code);
  return value;
}
function inspectForSecrets(value, path = '$') {
  if (Array.isArray(value)) { value.forEach((item, index) => inspectForSecrets(item, `${path}[${index}]`)); return; }
  if (!value || typeof value !== 'object') {
    if (typeof value === 'string' && SECRET_VALUE_PATTERNS.some(pattern => pattern.test(value))) fail('SECRET_LIKE_VALUE_REJECTED', path);
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    if (SECRET_KEY_PATTERN.test(key)) fail('SECRET_FIELD_REJECTED', `${path}.${key}`);
    inspectForSecrets(child, `${path}.${key}`);
  }
}
function validateRegion(value, code = 'INVALID_REGION') {
  const region = requiredString(value, code, 64);
  if (!/^[a-z]{2}(?:-gov)?-[a-z]+(?:-[a-z]+)?-\d+$/.test(region)) fail(code);
  return region;
}
function validateUserPoolConfig(value, expectedRegion, path, { isDefault }) {
  exactKeys(value, isDefault
    ? ['userPoolId', 'awsRegion', 'defaultAction', 'appIdClientRegex']
    : ['userPoolId', 'awsRegion', 'appIdClientRegex'], path);
  const userPoolId = requiredString(value.userPoolId, 'INVALID_PREVIOUS_USER_POOL_ID', 128);
  const awsRegion = validateRegion(value.awsRegion, 'INVALID_PREVIOUS_AWS_REGION');
  if (!userPoolId.startsWith(`${awsRegion}_`)) fail('PREVIOUS_USER_POOL_REGION_MISMATCH');
  if (isDefault && !['ALLOW', 'DENY'].includes(value.defaultAction)) fail('INVALID_PREVIOUS_DEFAULT_ACTION');
  const appIdClientRegex = optionalString(value.appIdClientRegex, 'INVALID_PREVIOUS_CLIENT_REGEX', 512);
  if (expectedRegion && awsRegion !== expectedRegion) fail('PREVIOUS_STATE_REGION_MISMATCH');
  return {
    userPoolId,
    awsRegion,
    ...(isDefault ? { defaultAction: value.defaultAction } : {}),
    ...(appIdClientRegex === undefined ? {} : { appIdClientRegex }),
  };
}
function validateOpenIdConnectConfig(value, path) {
  exactKeys(value, ['issuer', 'clientId', 'iatTTL', 'authTTL'], path);
  const issuer = requiredString(value.issuer, 'INVALID_OIDC_ISSUER', 2048);
  let parsed; try { parsed = new URL(issuer); } catch { fail('INVALID_OIDC_ISSUER'); }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.hash) fail('INVALID_OIDC_ISSUER');
  const clientId = optionalString(value.clientId, 'INVALID_OIDC_CLIENT_ID', 256);
  const iatTTL = optionalInteger(value.iatTTL, 'INVALID_OIDC_IAT_TTL', 0, 86_400_000);
  const authTTL = optionalInteger(value.authTTL, 'INVALID_OIDC_AUTH_TTL', 0, 86_400_000);
  return { issuer, ...(clientId === undefined ? {} : { clientId }), ...(iatTTL === undefined ? {} : { iatTTL }), ...(authTTL === undefined ? {} : { authTTL }) };
}
function validateLambdaAuthorizerConfig(value, region, accountId, path) {
  exactKeys(value, ['authorizerUri', 'authorizerResultTtlInSeconds', 'identityValidationExpression'], path);
  const authorizerUri = requiredString(value.authorizerUri, 'INVALID_LAMBDA_AUTHORIZER_URI', 2048);
  const partition = region.startsWith('us-gov-') ? 'aws-us-gov' : 'aws';
  const arn = new RegExp(`^arn:${partition}:lambda:${region}:${accountId}:function:[A-Za-z0-9-_]+(?::(?:[A-Za-z0-9-_]+|[1-9][0-9]*))?$`);
  if (!arn.test(authorizerUri)) fail('INVALID_LAMBDA_AUTHORIZER_URI');
  const authorizerResultTtlInSeconds = optionalInteger(value.authorizerResultTtlInSeconds, 'INVALID_LAMBDA_AUTHORIZER_TTL', 0, 3600);
  const identityValidationExpression = optionalString(value.identityValidationExpression, 'INVALID_LAMBDA_IDENTITY_EXPRESSION', 512);
  return { authorizerUri, ...(authorizerResultTtlInSeconds === undefined ? {} : { authorizerResultTtlInSeconds }), ...(identityValidationExpression === undefined ? {} : { identityValidationExpression }) };
}

export function validateAuthenticationProvider(value, { region, accountId, path = '$.authenticationProvider', isDefault = false }) {
  exactKeys(value, PROVIDER_KEYS, path);
  if (!AUTH_TYPES.has(value.authenticationType)) fail('INVALID_AUTH_TYPE', { path });
  const configured = PROVIDER_KEYS.slice(1).filter(key => value[key] !== undefined);
  const expectedConfig = { AMAZON_COGNITO_USER_POOLS: 'userPoolConfig', OPENID_CONNECT: 'openIDConnectConfig', AWS_LAMBDA: 'lambdaAuthorizerConfig' }[value.authenticationType];
  if (expectedConfig && (configured.length !== 1 || configured[0] !== expectedConfig)) fail('AUTH_PROVIDER_CONFIG_MISMATCH', { path });
  if (!expectedConfig && configured.length) fail('AUTH_PROVIDER_CONFIG_NOT_ALLOWED', { path });
  if (expectedConfig === 'userPoolConfig') return { authenticationType: value.authenticationType, userPoolConfig: validateUserPoolConfig(value.userPoolConfig, region, `${path}.userPoolConfig`, { isDefault }) };
  if (expectedConfig === 'openIDConnectConfig') return { authenticationType: value.authenticationType, openIDConnectConfig: validateOpenIdConnectConfig(value.openIDConnectConfig, `${path}.openIDConnectConfig`) };
  if (expectedConfig === 'lambdaAuthorizerConfig') return { authenticationType: value.authenticationType, lambdaAuthorizerConfig: validateLambdaAuthorizerConfig(value.lambdaAuthorizerConfig, region, accountId, `${path}.lambdaAuthorizerConfig`) };
  return { authenticationType: value.authenticationType };
}

function validatePreviousState(value, context) {
  if (value === undefined) return { value: null, complete: false, missing: ['previousState'] };
  exactKeys(value, [...PROVIDER_KEYS, 'additionalAuthenticationProviders'], '$.previousState');
  const { additionalAuthenticationProviders: rawAdditional, ...rawDefault } = value;
  const defaultAuthentication = validateAuthenticationProvider(rawDefault, { ...context, path: '$.previousState', isDefault: true });
  if (!Array.isArray(rawAdditional)) {
    return { value: { ...defaultAuthentication, additionalAuthenticationProviders: null }, complete: false, missing: ['previousState.additionalAuthenticationProviders'] };
  }
  if (rawAdditional.length > 4) fail('TOO_MANY_ADDITIONAL_AUTH_PROVIDERS');
  const additionalAuthenticationProviders = rawAdditional.map((provider, index) => validateAuthenticationProvider(provider, { ...context, path: `$.previousState.additionalAuthenticationProviders[${index}]`, isDefault: false }));
  const types = additionalAuthenticationProviders.map(provider => provider.authenticationType);
  if (new Set(types).size !== types.length || types.includes(defaultAuthentication.authenticationType)) fail('DUPLICATE_AUTHENTICATION_TYPE');
  return { value: { ...defaultAuthentication, additionalAuthenticationProviders }, complete: true, missing: [] };
}

export function validateInput(input) {
  inspectForSecrets(input);
  exactKeys(input, TOP_LEVEL_KEYS, '$');
  if (input.schemaVersion !== 1) fail('UNSUPPORTED_SCHEMA_VERSION');
  if (input.environment !== 'sandbox') fail('ENVIRONMENT_MUST_BE_SANDBOX');
  const awsAccountId = requiredString(input.awsAccountId, 'INVALID_AWS_ACCOUNT_ID', 12);
  const apiId = requiredString(input.apiId, 'INVALID_API_ID', 64);
  const apiName = requiredString(input.apiName, 'INVALID_API_NAME', 128);
  const region = validateRegion(input.region);
  const userPoolId = requiredString(input.userPoolId, 'INVALID_USER_POOL_ID', 128);
  const passengerClientId = requiredString(input.passengerClientId, 'INVALID_PASSENGER_CLIENT_ID', 128);
  const driverClientId = requiredString(input.driverClientId, 'INVALID_DRIVER_CLIENT_ID', 128);
  if (!/^\d{12}$/.test(awsAccountId)) fail('INVALID_AWS_ACCOUNT_ID');
  if (!/^[a-z0-9]{20,64}$/.test(apiId)) fail('INVALID_API_ID');
  if (!/^[\p{L}\p{N}_.:/()\- ]+$/u.test(apiName)) fail('INVALID_API_NAME');
  if (!userPoolId.startsWith(`${region}_`) || !/^[a-z0-9-]+_[A-Za-z0-9]+$/.test(userPoolId)) fail('USER_POOL_REGION_MISMATCH');
  if (!/^[a-z0-9]{20,128}$/.test(passengerClientId)) fail('INVALID_PASSENGER_CLIENT_ID');
  if (!/^[a-z0-9]{20,128}$/.test(driverClientId)) fail('INVALID_DRIVER_CLIENT_ID');
  if (passengerClientId === driverClientId) fail('CLIENT_IDS_MUST_BE_DISTINCT');
  const previous = validatePreviousState(input.previousState, { region, accountId: awsAccountId });
  return { schemaVersion: 1, environment: 'sandbox', awsAccountId, apiId, apiName, region, userPoolId, passengerClientId, driverClientId, previousState: previous.value, previousStateComplete: previous.complete, missingPreviousStateFields: previous.missing };
}
