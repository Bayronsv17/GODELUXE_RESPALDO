import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, ScanCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { badRequest, conflict } from '../errors.js';
import { digest } from './model.js';

const encode = (key, scope) => key ? Buffer.from(JSON.stringify({ key, scope })).toString('base64url') : null;
const decode = (token, scope) => {
  if (!token) return undefined;
  try {
    const value = JSON.parse(Buffer.from(token, 'base64url').toString('utf8'));
    if (value.scope !== scope || !value.key || typeof value.key.id !== 'string' || Object.keys(value.key).length !== 1) throw new Error();
    return value.key;
  } catch { throw badRequest('INVALID_NEXT_TOKEN', 'Cursor belongs to another query or is invalid'); }
};

export function createAdminRepository(config, injectedClient) {
  const client = injectedClient ?? DynamoDBDocumentClient.from(new DynamoDBClient({ region: config.region }), {
    marshallOptions: { removeUndefinedValues: true },
  });
  const get = async (TableName, Key) => (await client.send(new GetCommand({ TableName, Key, ConsistentRead: true }))).Item ?? null;
  const transact = async transactItems => {
    try { await client.send(new TransactWriteCommand({ TransactItems: transactItems })); }
    catch (error) {
      if (error.name === 'TransactionCanceledException' && error.CancellationReasons?.some(reason => reason.Code === 'ConditionalCheckFailed')) {
        throw conflict('DRIVER_STATE_CHANGED', 'The review changed; reload the driver detail');
      }
      throw error;
    }
  };
  return {
    getProvider: id => get(config.tables.provider, { id }),
    getProfile: driverSub => get(config.tables.profile, { driverSub }),
    getUser: id => get(config.tables.user, { id }),
    getReceipt: token => get(config.tables.idempotency, { scopeKey: `ADMIN_DOCUMENT#${token}` }),
    getDecision: scopeKey => get(config.tables.idempotency, { scopeKey }),
    async listProviders({ status, limit, nextToken }) {
      const scope = `providers:${status}`;
      // The current canonical Provider table has no status index. One bounded
      // scan page, with the real cursor: a filtered page may be empty.
      const response = await client.send(new ScanCommand({
        TableName: config.tables.provider, Limit: limit, ConsistentRead: true,
        FilterExpression: '#status = :status',
        ProjectionExpression: 'id, userId, username, email, #status, vehicleModel, vehiclePlate, vehicleTier, createdAt, updatedAt',
        ExpressionAttributeNames: { '#status': 'status' }, ExpressionAttributeValues: { ':status': status },
        ExclusiveStartKey: decode(nextToken, scope),
      }));
      return { items: response.Items ?? [], nextToken: encode(response.LastEvaluatedKey, scope) };
    },
    async listAudit(driverSub, { limit, nextToken }) {
      const scope = `audit:${driverSub}`;
      const response = await client.send(new ScanCommand({
        TableName: config.tables.audit, Limit: limit, ConsistentRead: true,
        FilterExpression: 'driverSub = :sub OR (actorSub = :sub AND actorRole = :driver)',
        ExpressionAttributeValues: { ':sub': driverSub, ':driver': 'DRIVER' },
        ExclusiveStartKey: decode(nextToken, scope),
      }));
      return { items: response.Items ?? [], nextToken: encode(response.LastEvaluatedKey, scope) };
    },
    async recordDocumentAccess(receipt, audit) {
      await transact([
        { Put: { TableName: config.tables.idempotency, Item: receipt, ConditionExpression: 'attribute_not_exists(scopeKey)' } },
        { Put: { TableName: config.tables.audit, Item: audit, ConditionExpression: 'attribute_not_exists(id)' } },
      ]);
    },
    transact,
  };
}

export const decisionScope = (actorSub, providerId, key) => `ADMIN_REVIEW#${digest({ actorSub, providerId, key })}`;
