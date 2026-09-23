import assert from 'node:assert/strict';
import test from 'node:test';
import { createRouter } from '../src/router.js';
import { AdminDriverService } from '../src/admin/service.js';
import { createAdminRepository } from '../src/admin/repository.js';
import { createDocumentStore, ownedDocumentKey } from '../src/admin/documents.js';
import { decisionBody, DOCUMENT_FIELDS } from '../src/admin/contracts.js';
import { requireAdminIdentity } from '../src/admin/auth.js';

const adminConfig = { issuer: 'https://admin-issuer', appClientIds: ['panel-client'], groupName: 'DRIVER_REVIEWERS' };
const event = (method, path, body, claims = {}) => ({
  rawPath: path, body: body === undefined ? undefined : JSON.stringify(body),
  requestContext: { http: { method }, authorizer: { jwt: { claims: {
    sub: 'reviewer-1', iss: adminConfig.issuer, client_id: 'panel-client', token_use: 'access',
    'cognito:groups': '[DRIVER_REVIEWERS]', ...claims,
  } } } },
});
const tables = { provider: 'Provider', profile: 'Profile', user: 'User', audit: 'Audit', idempotency: 'Idempotency' };
const now = '2026-09-05T12:00:00.000Z';
const key = (type, sub = 'driver-sub') => `${type === 'profilePhoto' ? 'protected' : 'private'}/us-east-1:00000000-0000-0000-0000-000000000001/providers/${sub}/${type}-1.jpg`;
function fixture() {
  let provider = { id: 'provider-legacy', userId: 'driver-sub', username: 'Test Driver', status: 'PENDING_APPROVAL', statusIndex: 'PENDING_APPROVAL', updatedAt: now };
  let profile = { driverSub: 'driver-sub', userId: 'driver-sub', firstName: 'Test', lastName: 'Driver', phone: '555',
    city: 'Test', curp: 'TEST', vehicleModel: 'Model', vehiclePlate: 'PLATE', vehicleTier: 'Go Taxi', updatedAt: now,
    documents: Object.fromEntries(Object.entries(DOCUMENT_FIELDS).filter(([type]) => type !== 'ineBack').map(([type, field]) => [field, key(type)])) };
  const receipts = new Map(); const decisions = new Map(); const audit = []; const transactions = [];
  const snapshot = { etag: '"abc"', bytes: 200, mimeType: 'image/jpeg', versionId: 's3-version' };
  const repository = {
    getProvider: async id => id === provider.id ? provider : null,
    getProfile: async sub => sub === 'driver-sub' ? profile : null,
    getUser: async id => ({ id, username: 'Test', email: 'test@example.com', privateField: 'hidden' }),
    getReceipt: async token => receipts.get(`ADMIN_DOCUMENT#${token}`),
    getDecision: async scope => decisions.get(scope),
    listProviders: async () => ({ items: [provider], nextToken: null }),
    listAudit: async () => ({ items: audit, nextToken: null }),
    recordDocumentAccess: async (receipt, entry) => { receipts.set(receipt.scopeKey, receipt); audit.push(entry); },
    transact: async items => {
      transactions.push(items);
      const item = items.find(item => item.Put?.TableName === tables.idempotency).Put.Item;
      decisions.set(item.scopeKey, item);
      audit.push(items.find(item => item.Put?.TableName === tables.audit).Put.Item);
      provider = { ...provider, ...item.result };
    },
  };
  const documents = { preview: async () => ({ snapshot: { ...snapshot }, url: 'https://signed.example/secret' }), metadata: async () => ({ ...snapshot }) };
  const service = new AdminDriverService({ repository, documents, tables,
    driverRepository: { listCarsByDriver: async () => [] }, clock: () => new Date(now) });
  const router = createRouter({ service: {}, authConfig: { issuer: 'https://driver-issuer', appClientIds: ['driver-client'] }, adminService: service, adminConfig });
  return { service, repository, router, receipts, audit, transactions, documents, snapshot,
    setProvider: value => { provider = { ...provider, ...value }; }, setProfile: value => { profile = value === null ? null : { ...profile, ...value }; } };
}
async function approval(f) {
  const detail = await f.service.detail('provider-legacy');
  const documentReviewTokens = {};
  for (const { type } of detail.documents) documentReviewTokens[type] = (await f.service.documentUrl('reviewer-1', detail.driverId, type)).reviewToken;
  return { expectedVersion: detail.version, idempotencyKey: 'approve-1', documentReviewTokens,
    checks: { identityMatches: true, licenseValid: true, vehicleMatches: true } };
}

test('all administrative routes reject driver JWTs, spoofed roles, missing authorizer and wrong issuer/audience', async () => {
  const f = fixture();
  const paths = ['/admin/drivers', '/admin/drivers/provider-legacy', '/admin/drivers/provider-legacy/documents',
    '/admin/drivers/provider-legacy/documents/license/url', '/admin/drivers/provider-legacy/audit',
    '/admin/drivers/provider-legacy/approve', '/admin/drivers/provider-legacy/reject', '/admin/drivers/provider-legacy/request-correction'];
  for (const path of paths) {
    for (const claims of [
      { 'cognito:groups': '', 'custom:role': 'ADMIN' }, { 'cognito:groups': 'NOT_DRIVER_REVIEWERS' },
      { iss: 'https://other-issuer' }, { client_id: 'driver-client' }, { sub: '' },
    ]) assert.ok([401, 403].includes((await f.router(event('GET', path, undefined, claims))).statusCode));
    const request = event('GET', path); delete request.requestContext.authorizer;
    assert.equal((await f.router(request)).statusCode, 401);
  }
  for (const groups of [['DRIVER_REVIEWERS'], '["DRIVER_REVIEWERS"]', 'DRIVER_REVIEWERS', '[OTHER, DRIVER_REVIEWERS]']) {
    assert.equal(requireAdminIdentity(event('GET', '/', undefined, { 'cognito:groups': groups }), adminConfig).sub, 'reviewer-1');
  }
});

test('detail resolves legacy Provider.id to profile.userId and excludes private storage keys and extra user fields', async () => {
  const f = fixture(); const response = await f.router(event('GET', '/admin/drivers/provider-legacy'));
  assert.equal(response.statusCode, 200); assert.equal(response.headers['cache-control'], 'no-store');
  const detail = JSON.parse(response.body);
  assert.equal(detail.userId, 'driver-sub'); assert.equal(detail.profile.firstName, 'Test');
  assert.equal(detail.provider.status, 'PENDING_APPROVAL'); assert.equal(detail.documents.length, 4);
  assert.equal(response.body.includes('private/'), false); assert.equal(response.body.includes('privateField'), false);
  assert.equal((await f.router(event('GET', '/admin/drivers/unknown'))).statusCode, 404);
  f.setProfile({ userId: 'foreign' });
  assert.equal((await f.router(event('GET', '/admin/drivers/provider-legacy'))).statusCode, 409);
});

test('new registrations show both INE sides and require reviewing both before approval', async () => {
  const f = fixture();
  const profile = await f.repository.getProfile('driver-sub');
  f.setProfile({ documents: { ...profile.documents, ineBackPhotoUri: key('ineBack') } });
  const dossier = await f.service.detail('provider-legacy');
  assert.equal(dossier.documents.length, 5);
  assert.equal(dossier.documents.find(item => item.type === 'ineBack')?.present, true);
  const input = await approval(f);
  const missingBack = { ...input, documentReviewTokens: { ...input.documentReviewTokens } };
  delete missingBack.documentReviewTokens.ineBack;
  assert.equal((await f.router(event('POST', '/admin/drivers/provider-legacy/approve', missingBack))).statusCode, 409);
  assert.equal((await f.router(event('POST', '/admin/drivers/provider-legacy/approve', input))).statusCode, 200);
});

test('strict routes reject invalid IDs, unsupported document types, query fields and methods', async () => {
  const f = fixture();
  assert.equal((await f.router(event('DELETE', '/admin/drivers/provider-legacy'))).statusCode, 405);
  assert.equal((await f.router(event('GET', '/admin/drivers/provider-legacy/documents/insurance/url'))).statusCode, 400);
  assert.equal((await f.router(event('GET', '/admin/drivers/%2e%2e'))).statusCode, 400);
  assert.equal((await f.router(event('GET', '/admin/drivers/provider-legacy/suspend'))).statusCode, 404);
  const request = event('GET', '/admin/drivers'); request.queryStringParameters = { limit: '500' };
  assert.equal((await f.router(request)).statusCode, 400);
  request.queryStringParameters = { status: 'SUSPENDED' }; assert.equal((await f.router(request)).statusCode, 400);
});

test('approval writes Provider status/index, audit and idempotency atomically with profile and provider conditions', async () => {
  const f = fixture(); const input = await approval(f);
  const response = await f.router(event('POST', '/admin/drivers/provider-legacy/approve', input));
  assert.equal(response.statusCode, 200); assert.equal(JSON.parse(response.body).status, 'APPROVED');
  assert.equal(f.transactions.length, 1); const transaction = f.transactions[0];
  assert.equal(transaction.length, 4);
  const update = transaction[0].Update;
  assert.equal(update.Key.id, 'provider-legacy');
  assert.match(update.UpdateExpression, /statusIndex = :status/);
  assert.equal(update.ExpressionAttributeValues[':status'], 'APPROVED');
  assert.match(update.ConditionExpression, /#s/);
  assert.deepEqual(transaction[1].ConditionCheck.Key, { driverSub: 'driver-sub' });
  assert.ok(Object.values(transaction[1].ConditionCheck.ExpressionAttributeValues).some(value => value?.licensePhotoUri));
  assert.equal(f.audit.at(-1).actorSub, 'reviewer-1'); assert.equal(f.audit.at(-1).details.checks.licenseValid, true);
  assert.equal(JSON.stringify(f.audit).includes('signed.example'), false);
  assert.equal(JSON.stringify(f.audit).includes('private/'), false);
  const retry = await f.router(event('POST', '/admin/drivers/provider-legacy/approve', input));
  assert.equal(JSON.parse(retry.body).replayed, true); assert.equal(f.transactions.length, 1);
  const reused = await f.router(event('POST', '/admin/drivers/provider-legacy/approve', { ...input, comment: 'Changed' }));
  assert.equal(reused.statusCode, 409);
});

test('approval rejects stale profiles, replaced objects, foreign/expired receipts, blocked drivers and missing documents', async () => {
  const cases = [
    f => f.setProfile({ vehiclePlate: 'CHANGED' }),
    f => { f.snapshot.etag = '"replaced"'; },
    f => { for (const receipt of f.receipts.values()) receipt.actorSub = 'other-reviewer'; },
    f => { for (const receipt of f.receipts.values()) receipt.expiresAt = 0; },
    f => { for (const receipt of f.receipts.values()) receipt.type = 'wrong'; },
    f => { for (const receipt of f.receipts.values()) receipt.providerId = 'another-driver'; },
    f => f.setProvider({ isBlocked: true }),
    f => f.setProfile({ documents: {} }),
  ];
  for (const change of cases) {
    const f = fixture(); const input = await approval(f); change(f);
    const response = await f.router(event('POST', '/admin/drivers/provider-legacy/approve', input));
    assert.equal(response.statusCode, 409); assert.equal(f.transactions.length, 0);
  }
});

test('request correction uses REJECTED with a reason supported by DriverApp; missing profile can be rejected', async () => {
  const f = fixture(); f.setProfile(null);
  const detail = await f.service.detail('provider-legacy');
  const input = { expectedVersion: detail.version, idempotencyKey: 'correction-1', reason: 'Sube la licencia legible', documentType: 'license' };
  const response = await f.router(event('POST', '/admin/drivers/provider-legacy/request-correction', input));
  assert.equal(response.statusCode, 200); const result = JSON.parse(response.body);
  assert.equal(result.status, 'REJECTED'); assert.equal(result.rejectionReason, input.reason);
  assert.equal(result.reviewAction, 'request-correction');
  assert.match(f.transactions[0][1].ConditionCheck.ConditionExpression, /attribute_not_exists/);
  assert.throws(() => decisionBody({ ...input, reason: '' }, 'reject'));
  assert.throws(() => decisionBody({ ...input, isBlocked: false }, 'reject'));
});

test('approval cannot skip human confirmations or the four document receipts', async () => {
  const f = fixture(); const input = await approval(f);
  for (const checks of [undefined, {}, { ...input.checks, licenseValid: false }]) {
    assert.equal((await f.router(event('POST', '/admin/drivers/provider-legacy/approve', { ...input, checks }))).statusCode, 400);
  }
  assert.equal((await f.router(event('POST', '/admin/drivers/provider-legacy/approve', { ...input, documentReviewTokens: {} }))).statusCode, 400);
});

test('concurrent transaction conflicts do not return false success and identical retries replay', async () => {
  const f = fixture(); const input = await approval(f);
  f.repository.transact = async () => { throw Object.assign(new Error('changed'), { code: 'DRIVER_STATE_CHANGED' }); };
  await assert.rejects(f.service.decide('reviewer-1', 'provider-legacy', 'approve', input), error => error.code === 'DRIVER_STATE_CHANGED');
  assert.equal(f.audit.filter(entry => entry.operation === 'ADMIN_DRIVER_APPROVE').length, 0);
});

test('bounded scans preserve empty pages and reject cursors reused with another filter', async () => {
  const sent = []; const client = { send: async command => { sent.push(command.input); return { Items: [], LastEvaluatedKey: { id: 'next' } }; } };
  const repo = createAdminRepository({ tables, region: 'us-east-1' }, client);
  const page = await repo.listProviders({ status: 'PENDING_APPROVAL', limit: 25 });
  assert.deepEqual(page.items, []); assert.ok(page.nextToken); assert.equal(sent.length, 1); assert.equal(sent[0].Limit, 25);
  await repo.listProviders({ status: 'PENDING_APPROVAL', limit: 25, nextToken: page.nextToken });
  assert.deepEqual(sent[1].ExclusiveStartKey, { id: 'next' });
  await assert.rejects(repo.listProviders({ status: 'APPROVED', limit: 25, nextToken: page.nextToken }), error => error.code === 'INVALID_NEXT_TOKEN');
  await assert.rejects(repo.listAudit('driver-sub', { limit: 25, nextToken: page.nextToken }), error => error.code === 'INVALID_NEXT_TOKEN');
});

test('private document ownership rejects public keys, foreign drivers, traversal and arbitrary URLs', () => {
  for (const path of [key('license', 'foreign'), key('license').replace('private/', 'public/'), 'https://example.com/doc.jpg',
    key('license').replace('license-1.jpg', '../license.jpg'), key('license') + '?x=1']) {
    assert.throws(() => ownedDocumentKey({ userId: 'driver-sub', documents: { licensePhotoUri: path } }, 'license'));
  }
});

test('S3 preview validates JPEG and signs only the configured bucket/object for five minutes', async () => {
  const sent = [];
  const client = { send: async command => {
    sent.push(command.input);
    return command.constructor.name === 'HeadObjectCommand'
      ? { ContentType: 'image/jpeg', ContentLength: 100, ETag: '"etag"', VersionId: 'v1' }
      : { Body: { transformToByteArray: async () => new Uint8Array([255, 216, 255]) } };
  } };
  const store = createDocumentStore({ admin: { documentsBucket: 'private-docs' }, region: 'us-east-1' }, client,
    async (_client, command, options) => {
      assert.equal(command.input.Bucket, 'private-docs'); assert.equal(command.input.Key, key('license'));
      assert.equal(command.input.VersionId, 'v1'); assert.equal(command.input.ResponseCacheControl, 'private, no-store');
      assert.equal(options.expiresIn, 300); return 'https://signed.example';
    });
  const result = await store.preview(key('license'), 'license');
  assert.equal(result.snapshot.versionId, 'v1'); assert.equal(sent[1].IfMatch, '"etag"');
  const invalid = createDocumentStore({ admin: { documentsBucket: 'private-docs' } }, { send: async () => ({ ContentType: 'text/html', ContentLength: 20, ETag: 'bad' }) });
  await assert.rejects(invalid.metadata(key('license')), error => error.code === 'DOCUMENT_INVALID');
});

test('saved INE sides are read from separate driver-owned private objects', async () => {
  const front = key('ine');
  const back = front.replace('ine-1.jpg', 'ine-back-1.jpg');
  const requested = [];
  const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0x00, 0xff, 0xd9]);
  const store = createDocumentStore({ admin: { documentsBucket: 'private-docs' }, region: 'us-east-1' }, {
    async send(command) {
      requested.push(command.input.Key);
      return command.constructor.name === 'HeadObjectCommand'
        ? { ContentType: 'image/jpeg', ContentLength: bytes.length, ETag: '"etag"' }
        : { Body: { transformToByteArray: async () => bytes } };
    },
  });
  const profile = { userId: 'driver-sub', documents: { inePhotoUri: front, ineBackPhotoUri: back } };

  assert.deepEqual(await store.readIdentityDocument(profile, 'front'), bytes);
  assert.deepEqual(await store.readIdentityDocument(profile, 'back'), bytes);
  assert.deepEqual(requested, [front, front, back, back]);
  await assert.rejects(store.readIdentityDocument({ ...profile, documents: { ...profile.documents, ineBackPhotoUri: key('ine', 'foreign') } }, 'back'), error => error.code === 'DOCUMENT_NOT_OWNED');
});
