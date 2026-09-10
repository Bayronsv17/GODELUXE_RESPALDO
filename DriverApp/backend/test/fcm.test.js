import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import test from 'node:test';
import { createFcmAdapter, createFcmCredentialProvider } from '../src/adapters/fcm.js';

const privateKey = generateKeyPairSync('rsa', { modulusLength: 2048 })
  .privateKey.export({ type: 'pkcs8', format: 'pem' });

test('loads the backend-only service account by Secrets Manager ARN', async () => {
  class GetSecretValueCommand { constructor(input) { this.input = input; } }
  let commandInput;
  const credentialsProvider = createFcmCredentialProvider({
    region: 'us-east-1', fcm: { serviceAccountSecretArn: 'arn:aws:secretsmanager:region:account:secret:fcm' },
  }, {
    sdk: { GetSecretValueCommand, SecretsManagerClient: class {} },
    client: { async send(command) {
      commandInput = command.input;
      return { SecretString: JSON.stringify({ project_id: 'project-1', client_email: 'push@example.test', private_key: privateKey }) };
    } },
  });

  const credentials = await credentialsProvider();

  assert.deepEqual(commandInput, { SecretId: 'arn:aws:secretsmanager:region:account:secret:fcm' });
  assert.equal(credentials.projectId, 'project-1');
  assert.equal(credentials.clientEmail, 'push@example.test');
  assert.equal(credentials.privateKey, privateKey);
});

test('exchanges a signed assertion and sends a data-only FCM v1 message', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    if (url === 'https://oauth2.googleapis.com/token') {
      return { ok: true, status: 200, async json() { return { access_token: 'oauth-access-token', expires_in: 3600 }; } };
    }
    return { ok: true, status: 200, async json() { return { name: 'projects/project-1/messages/message-1' }; } };
  };
  const adapter = createFcmAdapter({ fcm: {} }, {
    credentialsProvider: async () => ({
      projectId: 'project-1', clientEmail: 'push@example.test', privateKey, tokenUri: 'https://oauth2.googleapis.com/token',
    }),
    fetchImpl,
    clock: () => Date.parse('2026-01-02T03:04:30.000Z'),
  });
  const data = {
    type: 'NEW_ORDER', orderId: 'order-1', offerId: 'offer-1', offerKind: 'INITIAL',
    orderType: 'Go Select', createdAt: '2026-01-02T03:04:05.000Z', expiresAt: '2026-01-02T03:05:05.000Z',
  };

  const result = await adapter.send({ token: 'internal-session-token', data, ttlSeconds: 60, collapseKey: 'order-order-1' });

  assert.deepEqual(result, { messageId: 'projects/project-1/messages/message-1' });
  assert.equal(calls.length, 2);
  assert.equal(calls[1].url, 'https://fcm.googleapis.com/v1/projects/project-1/messages:send');
  assert.equal(calls[1].init.headers.authorization, 'Bearer oauth-access-token');
  const body = JSON.parse(calls[1].init.body);
  assert.deepEqual(body.message.data, data);
  assert.equal(body.message.token, 'internal-session-token');
  assert.equal(body.message.android.priority, 'HIGH');
  assert.equal(body.message.apns.headers['apns-collapse-id'], 'order-order-1');
  assert.equal(calls[0].init.body.includes(privateKey), false);
  assert.equal(calls[1].init.body.includes(privateKey), false);
  assert.equal(calls[1].init.body.includes('push@example.test'), false);
});

test('shares one OAuth exchange across concurrent FCM sends', async () => {
  let authCalls = 0;
  let sendCalls = 0;
  const fetchImpl = async url => {
    if (url === 'https://oauth2.googleapis.com/token') {
      authCalls += 1;
      await Promise.resolve();
      return { ok: true, status: 200, async json() { return { access_token: 'shared-token', expires_in: 3600 }; } };
    }
    sendCalls += 1;
    return { ok: true, status: 200, async json() { return { name: `message-${sendCalls}` }; } };
  };
  const adapter = createFcmAdapter({ fcm: {} }, {
    credentialsProvider: async () => ({
      projectId: 'project-1', clientEmail: 'push@example.test', privateKey, tokenUri: 'https://oauth2.googleapis.com/token',
    }),
    fetchImpl,
    clock: () => Date.parse('2026-01-02T03:04:30.000Z'),
  });
  const input = {
    data: {
      type: 'NEW_ORDER', orderId: 'order-1', offerId: 'offer-1', offerKind: 'INITIAL',
      orderType: 'Go Select', createdAt: '2026-01-02T03:04:05.000Z', expiresAt: '2026-01-02T03:05:05.000Z',
    },
    ttlSeconds: 60,
    collapseKey: 'order-order-1',
  };

  await Promise.all([
    adapter.send({ ...input, token: 'session-token-a' }),
    adapter.send({ ...input, token: 'session-token-b' }),
  ]);

  assert.equal(authCalls, 1);
  assert.equal(sendCalls, 2);
});
