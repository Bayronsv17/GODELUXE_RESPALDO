import crypto from 'node:crypto';

const GOOGLE_MESSAGING_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const DEFAULT_TOKEN_URI = 'https://oauth2.googleapis.com/token';

let secretsSdkPromise;
const loadSecretsSdk = () => secretsSdkPromise ??= import('@aws-sdk/client-secrets-manager');

const parseCredentials = raw => {
  let value;
  try { value = JSON.parse(raw); } catch { throw Object.assign(new Error('FCM service account secret is not valid JSON'), { code: 'FCM_SECRET_INVALID' }); }
  const projectId = typeof value?.project_id === 'string' ? value.project_id.trim() : '';
  const clientEmail = typeof value?.client_email === 'string' ? value.client_email.trim() : '';
  const privateKey = typeof value?.private_key === 'string' ? value.private_key.replace(/\\n/g, '\n') : '';
  const tokenUri = typeof value?.token_uri === 'string' && value.token_uri.startsWith('https://') ? value.token_uri : DEFAULT_TOKEN_URI;
  if (!projectId || !clientEmail || !privateKey) {
    throw Object.assign(new Error('FCM service account secret is missing required fields'), { code: 'FCM_SECRET_INVALID' });
  }
  return Object.freeze({ projectId, clientEmail, privateKey, tokenUri });
};

export function createFcmCredentialProvider(config, injected = {}) {
  let credentialsPromise;
  return async () => {
    if (credentialsPromise) return credentialsPromise;
    credentialsPromise = (async () => {
      if (!config.fcm?.serviceAccountSecretArn) throw Object.assign(new Error('FCM secret is not configured'), { code: 'FCM_NOT_CONFIGURED' });
      const sdk = injected.sdk ?? await loadSecretsSdk();
      const client = injected.client ?? new sdk.SecretsManagerClient({ region: config.region });
      const response = await client.send(new sdk.GetSecretValueCommand({ SecretId: config.fcm.serviceAccountSecretArn }));
      const raw = typeof response.SecretString === 'string'
        ? response.SecretString
        : response.SecretBinary ? Buffer.from(response.SecretBinary).toString('utf8') : '';
      return parseCredentials(raw);
    })().catch(error => {
      credentialsPromise = undefined;
      throw error;
    });
    return credentialsPromise;
  };
}

const signedAssertion = (credentials, nowSeconds) => {
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  const unsigned = `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode({
    iss: credentials.clientEmail,
    scope: GOOGLE_MESSAGING_SCOPE,
    aud: credentials.tokenUri,
    iat: nowSeconds,
    exp: nowSeconds + 3600,
  })}`;
  const signature = crypto.createSign('RSA-SHA256').update(unsigned).end().sign(credentials.privateKey).toString('base64url');
  return `${unsigned}.${signature}`;
};

export function createFcmAdapter(config, injected = {}) {
  const credentialsProvider = injected.credentialsProvider ?? createFcmCredentialProvider(config, injected.secrets);
  const fetchImpl = injected.fetchImpl ?? fetch;
  const clock = injected.clock ?? (() => Date.now());
  let accessToken = null;
  let accessTokenExpiresAt = 0;
  let accessTokenPromise = null;

  const getAccessToken = async credentials => {
    const now = clock();
    if (accessToken && now < accessTokenExpiresAt) return accessToken;
    if (!accessTokenPromise) {
      accessTokenPromise = (async () => {
        const assertion = signedAssertion(credentials, Math.floor(now / 1000));
        const response = await fetchImpl(credentials.tokenUri, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
            assertion,
          }).toString(),
        });
        const body = await response.json().catch(() => null);
        if (!response.ok || typeof body?.access_token !== 'string') {
          throw Object.assign(new Error('FCM OAuth token exchange failed'), { code: 'FCM_AUTH_FAILED', statusCode: response.status });
        }
        accessToken = body.access_token;
        const expiresIn = Number.isFinite(Number(body.expires_in)) ? Number(body.expires_in) : 3600;
        accessTokenExpiresAt = now + Math.max(30, expiresIn - 60) * 1000;
        return accessToken;
      })().finally(() => { accessTokenPromise = null; });
    }
    return accessTokenPromise;
  };

  return {
    async send({ token, data, ttlSeconds = 60, collapseKey }) {
      if (typeof token !== 'string' || !token.trim()) throw Object.assign(new Error('FCM target token is missing'), { code: 'FCM_TOKEN_INVALID' });
      const credentials = await credentialsProvider();
      const bearer = await getAccessToken(credentials);
      const expiresAtSeconds = Math.floor(Date.parse(data.expiresAt) / 1000);
      const message = {
        token,
        data,
        android: { priority: 'HIGH', ttl: `${ttlSeconds}s`, collapse_key: collapseKey },
        apns: {
          headers: {
            'apns-collapse-id': collapseKey,
            'apns-expiration': Number.isFinite(expiresAtSeconds) ? String(expiresAtSeconds) : '0',
            'apns-priority': '5',
          },
          payload: { aps: { 'content-available': 1 } },
        },
      };
      const response = await fetchImpl(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(credentials.projectId)}/messages:send`, {
        method: 'POST',
        headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/json' },
        body: JSON.stringify({ message }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || typeof body?.name !== 'string') {
        if (response.status === 401) {
          accessToken = null;
          accessTokenExpiresAt = 0;
        }
        throw Object.assign(new Error('FCM message delivery failed'), { code: 'FCM_SEND_FAILED', statusCode: response.status });
      }
      return { messageId: body.name };
    },
  };
}
