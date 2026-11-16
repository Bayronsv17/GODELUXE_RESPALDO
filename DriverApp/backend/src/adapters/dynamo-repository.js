import { AppError, badRequest } from '../errors.js';
import { randomUUID } from 'node:crypto';
import { isFinancialOrderEligible } from '../financial/cutover.js';
import { isPendingOfferFresh, normalizeServiceType, pendingOfferTimestamp, readyPaymentChannel } from '../push/order-offer.js';

import { withinPickupRadius } from '../pickup-radius.js';

let sdkPromise;
const loadSdk = () => sdkPromise ??= Promise.all([
  import('@aws-sdk/client-dynamodb'), import('@aws-sdk/lib-dynamodb'),
]).then(([clientSdk, documentSdk]) => ({ ...clientSdk, ...documentSdk }));

const encodeToken = key => key ? Buffer.from(JSON.stringify(key)).toString('base64url') : null;
const decodeToken = token => {
  if (!token) return undefined;
  try {
    const parsed = JSON.parse(Buffer.from(token, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
    return parsed;
  } catch {
    throw badRequest('INVALID_NEXT_TOKEN', 'nextToken is invalid');
  }
};
const distanceKm = (aLat, aLng, bLat, bLng) => {
  const radians = degrees => degrees * Math.PI / 180;
  const dLat = radians(bLat - aLat); const dLng = radians(bLng - aLng);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(radians(aLat)) * Math.cos(radians(bLat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
};

export async function createDynamoRepository(config, injectedClient, injectedSdk) {
  // The optional SDK injection keeps repository contract tests independent of
  // AWS credentials and network access while production still loads the real
  // AWS SDK lazily.
  const {
    BatchGetCommand, DynamoDBClient, DynamoDBDocumentClient, GetCommand, PutCommand,
    QueryCommand, ScanCommand, TransactWriteCommand, UpdateCommand,
  } = injectedSdk ?? await loadSdk();
  const client = injectedClient ?? DynamoDBDocumentClient.from(new DynamoDBClient({ region: config.region }), {
    marshallOptions: { removeUndefinedValues: true },
  });
  const send = command => client.send(command);

  const isIndexUnavailable = error => Boolean(
    error?.name === 'ResourceNotFoundException'
    || error?.name === 'ValidationException' && /index|key schema/i.test(error?.message ?? ''),
  );

  const scanFor = async ({ tableName, filterExpression, expressionAttributeNames, expressionAttributeValues, limit = 100, maxItems = 2 }) => {
    const items = [];
    let exclusiveStartKey;
    do {
      const response = await send(new ScanCommand({
        TableName: tableName,
        ...(filterExpression ? { FilterExpression: filterExpression } : {}),
        ...(expressionAttributeNames ? { ExpressionAttributeNames: expressionAttributeNames } : {}),
        ...(expressionAttributeValues ? { ExpressionAttributeValues: expressionAttributeValues } : {}),
        Limit: limit,
        ...(exclusiveStartKey ? { ExclusiveStartKey: exclusiveStartKey } : {}),
      }));
      items.push(...(response.Items ?? []));
      exclusiveStartKey = response.LastEvaluatedKey;
      if (items.length >= maxItems || !exclusiveStartKey) break;
    } while (true);
    return items.slice(0, maxItems);
  };

  const scanOffers = async (query) => {
    const items = [];
    let exclusiveStartKey = decodeToken(query.nextToken);
    let lastEvaluatedKey;
    // A Scan with a filter is a compatibility path for the currently
    // deployed Order table, which has no status GSI. Keep each page bounded
    // and stop after enough matching offers rather than loading the table.
    for (let page = 0; page < 25; page += 1) {
      const response = await send(new ScanCommand({
        TableName: config.tables.order,
        FilterExpression: '#status = :pending',
        ConsistentRead: true,
        ExpressionAttributeNames: { '#status': 'status' },
        ExpressionAttributeValues: { ':pending': 'PENDING' },
        Limit: query.limit,
        ...(exclusiveStartKey ? { ExclusiveStartKey: exclusiveStartKey } : {}),
      }));
      items.push(...(response.Items ?? []));
      lastEvaluatedKey = response.LastEvaluatedKey;
      if (items.length >= query.limit || !lastEvaluatedKey) break;
      exclusiveStartKey = lastEvaluatedKey;
    }
    return { Items: items, LastEvaluatedKey: lastEvaluatedKey };
  };

  const getDeclinedOrderIds = async driverSub => {
    if (!config.tables.offerDecline) return new Set();
    const nowEpoch = Math.floor(Date.now() / 1000);
    try {
      const response = await send(new QueryCommand({
        TableName: config.tables.offerDecline,
        KeyConditionExpression: 'driverSub = :driverSub',
        ExpressionAttributeValues: { ':driverSub': driverSub, ':now': nowEpoch },
        // TTL is a DynamoDB reserved word, including in an empty table query.
        FilterExpression: '#ttl > :now',
        ExpressionAttributeNames: { '#ttl': 'ttl' },
        ProjectionExpression: 'orderId',
      }));
      return new Set((response.Items ?? []).map(item => item.orderId).filter(Boolean));
    } catch (error) {
      // A missing internal decline table must not make read-only offer
      // discovery fail while the infrastructure stack is being promoted.
      if (isIndexUnavailable(error) || error?.name === 'ResourceNotFoundException') return new Set();
      throw error;
    }
  };

  const queryByIndexOrScan = async ({ tableName, indexName, keyName, keyValue, limit = 2 }) => {
    if (indexName) {
      try {
        return await send(new QueryCommand({
          TableName: tableName,
          IndexName: indexName,
          KeyConditionExpression: '#key = :value',
          ExpressionAttributeNames: { '#key': keyName },
          ExpressionAttributeValues: { ':value': keyValue },
          Limit: limit,
        }));
      } catch (error) {
        if (!isIndexUnavailable(error)) throw error;
        // Fall through to a bounded scan for deployments whose canonical
        // table was created without the legacy GSI.
      }
    }
    const items = await scanFor({
      tableName,
      filterExpression: '#key = :value',
      expressionAttributeNames: { '#key': keyName },
      expressionAttributeValues: { ':value': keyValue },
      limit: 100,
      maxItems: limit,
    });
    return { Items: items };
  };

  return {
    async getProvider(driverSub) {
      // Most Gen2 deployments use the Cognito sub as Provider.id. Read that
      // key first, then use the userId index/scan for older records.
      const direct = await send(new GetCommand({
        TableName: config.tables.provider, Key: { id: driverSub }, ConsistentRead: true,
      }));
      if (direct.Item && (!direct.Item.userId || direct.Item.userId === driverSub)) return direct.Item;
      const response = await queryByIndexOrScan({
        tableName: config.tables.provider,
        indexName: config.indexes.providerUser,
        keyName: 'userId',
        keyValue: driverSub,
        limit: 2,
      });
      if ((response.Items?.length ?? 0) > 1) throw new AppError(409, 'DUPLICATE_PROVIDER_PROFILE', 'Multiple provider profiles share the same Cognito subject');
      return response.Items?.[0] ?? null;
    },
    async reserveStripeCreation(providerId, driverSub, fingerprint, now) {
      if (!/^[a-f0-9]{64}$/.test(fingerprint)) throw badRequest('INVALID_FIELD', 'Invalid Stripe creation fingerprint');
      try {
        const response = await send(new UpdateCommand({
          TableName: config.tables.provider, Key: { id: providerId },
          UpdateExpression: 'SET stripeCreationRequestHash = if_not_exists(stripeCreationRequestHash, :fingerprint), stripeCreationKey = if_not_exists(stripeCreationKey, :key), #updatedAt = :now',
          ConditionExpression: '#userId = :driverSub AND (attribute_not_exists(stripeAccountId) OR attribute_type(stripeAccountId, :nullType)) AND (attribute_not_exists(stripeCreationRequestHash) OR stripeCreationRequestHash = :fingerprint)',
          ExpressionAttributeNames: { '#userId': 'userId', '#updatedAt': 'updatedAt' },
          ExpressionAttributeValues: { ':driverSub': driverSub, ':fingerprint': fingerprint, ':key': `connect-recovery-v1:${randomUUID()}`, ':now': now, ':nullType': 'NULL' },
          ReturnValues: 'ALL_NEW',
        }));
        const saved = response.Attributes;
        if (saved?.userId === driverSub && saved.stripeCreationRequestHash === fingerprint && typeof saved.stripeCreationKey === 'string') return saved.stripeCreationKey;
      } catch (error) {
        if (error?.name !== 'ConditionalCheckFailedException') throw error;
      }
      throw new AppError(409, 'STRIPE_ACCOUNT_BINDING_FAILED', 'GO DELUXE necesita revisar un intento anterior antes de activar los depósitos.');
    },
    async attachStripeAccount(providerId, driverSub, accountId, now) {
      try {
        const response = await send(new UpdateCommand({
          TableName: config.tables.provider,
          Key: { id: providerId },
          UpdateExpression: 'SET stripeAccountId = :accountId, stripeAccountStatus = :status, stripeChargesEnabled = :false, stripePayoutsEnabled = :false, #updatedAt = :now',
          ConditionExpression: '#userId = :driverSub AND (attribute_not_exists(stripeAccountId) OR attribute_type(stripeAccountId, :nullType))',
          ExpressionAttributeNames: { '#userId': 'userId', '#updatedAt': 'updatedAt' },
          ExpressionAttributeValues: {
            ':driverSub': driverSub,
            ':accountId': accountId,
            ':status': 'PENDING_VERIFICATION',
            ':false': false,
            ':now': now,
            ':nullType': 'NULL',
          },
          ReturnValues: 'ALL_NEW',
        }));
        return response.Attributes ?? null;
      } catch (error) {
        if (error?.name === 'ConditionalCheckFailedException') return null;
        throw error;
      }
    },
    async attachStripeBackupCustomer(providerId, driverSub, customerId, consent, now) {
      try {
        const response = await send(new UpdateCommand({
          TableName: config.tables.provider,
          Key: { id: providerId },
          UpdateExpression: [
            'SET stripeBackupCustomerId = :customerId',
            'stripeBackupConsentAt = :consentAt',
            'stripeBackupTermsVersion = :termsVersion',
            'stripeBackupMethodStatus = if_not_exists(stripeBackupMethodStatus, :pending)',
            '#updatedAt = :now',
          ].join(', '),
          ConditionExpression: '#userId = :driverSub AND (attribute_not_exists(stripeBackupCustomerId) OR stripeBackupCustomerId = :customerId)',
          ExpressionAttributeNames: { '#userId': 'userId', '#updatedAt': 'updatedAt' },
          ExpressionAttributeValues: {
            ':driverSub': driverSub,
            ':customerId': customerId,
            ':consentAt': consent.acceptedAt,
            ':termsVersion': consent.termsVersion,
            ':pending': 'PENDING',
            ':now': now,
          },
          ReturnValues: 'ALL_NEW',
        }));
        return response.Attributes ?? null;
      } catch (error) {
        if (error?.name === 'ConditionalCheckFailedException') return null;
        throw error;
      }
    },
    async confirmStripeBackupMethod({ provider, evidence, idempotencyKey, now }) {
      const result = {
        backupMethod: {
          status: 'ACTIVE',
          brand: evidence.brand,
          last4: evidence.last4,
          expMonth: evidence.expMonth,
          expYear: evidence.expYear,
        },
      };
      const scopeKey = `${provider.userId}#${idempotencyKey}`;
      try {
        await send(new TransactWriteCommand({ TransactItems: [
          {
            Put: {
              TableName: config.tables.idempotency,
              Item: { scopeKey, driverSub: provider.userId, operation: 'CONFIRM_BACKUP_METHOD', result, createdAt: now },
              ConditionExpression: 'attribute_not_exists(scopeKey)',
            },
          },
          {
            Update: {
              TableName: config.tables.provider,
              Key: { id: provider.id },
              UpdateExpression: [
                'SET stripeBackupMethodId = :paymentMethodId',
                'stripeBackupSetupIntentId = :setupIntentId',
                'stripeBackupMethodStatus = :active',
                'stripeBackupMethodBrand = :brand',
                'stripeBackupMethodLast4 = :last4',
                'stripeBackupMethodExpMonth = :expMonth',
                'stripeBackupMethodExpYear = :expYear',
                'stripeBackupVerifiedAt = :now',
                '#updatedAt = :now',
              ].join(', '),
              ConditionExpression: '#userId = :driverSub AND stripeBackupCustomerId = :customerId AND attribute_exists(stripeBackupConsentAt)',
              ExpressionAttributeNames: { '#userId': 'userId', '#updatedAt': 'updatedAt' },
              ExpressionAttributeValues: {
                ':driverSub': provider.userId,
                ':customerId': evidence.customerId,
                ':paymentMethodId': evidence.paymentMethodId,
                ':setupIntentId': evidence.setupIntentId,
                ':active': 'ACTIVE',
                ':brand': evidence.brand,
                ':last4': evidence.last4,
                ':expMonth': evidence.expMonth,
                ':expYear': evidence.expYear,
                ':now': now,
              },
            },
          },
          {
            Put: {
              TableName: config.tables.audit,
              Item: {
                id: `STRIPE_BACKUP_METHOD#${evidence.setupIntentId}`,
                actorRole: 'DRIVER',
                operation: 'STRIPE_BACKUP_METHOD_CONFIRMED',
                driverSub: provider.userId,
                setupIntentId: evidence.setupIntentId,
                paymentMethodLast4: evidence.last4,
                termsVersion: provider.stripeBackupTermsVersion,
                occurredAt: now,
              },
              ConditionExpression: 'attribute_not_exists(#id)',
              ExpressionAttributeNames: { '#id': 'id' },
            },
          },
        ] }));
        return { ...result, replayed: false };
      } catch (error) {
        if (error?.name !== 'TransactionCanceledException' && error?.name !== 'ConditionalCheckFailedException') throw error;
        const existing = (await send(new GetCommand({
          TableName: config.tables.idempotency,
          Key: { scopeKey },
          ConsistentRead: true,
        }))).Item;
        if (existing?.operation === 'CONFIRM_BACKUP_METHOD') return { ...existing.result, replayed: true };
        const currentProvider = (await send(new GetCommand({
          TableName: config.tables.provider,
          Key: { id: provider.id },
          ConsistentRead: true,
        }))).Item;
        if (currentProvider?.userId === provider.userId
          && currentProvider.stripeBackupCustomerId === evidence.customerId
          && currentProvider.stripeBackupSetupIntentId === evidence.setupIntentId
          && currentProvider.stripeBackupMethodId === evidence.paymentMethodId
          && currentProvider.stripeBackupMethodStatus === 'ACTIVE') {
          return { ...result, replayed: true };
        }
        throw new AppError(409, 'STRIPE_BACKUP_CONFIRM_CONFLICT', 'Backup card confirmation could not be committed');
      }
    },
    async syncStripeAccount(providerId, driverSub, account) {
      try {
        const response = await send(new UpdateCommand({
          TableName: config.tables.provider,
          Key: { id: providerId },
          UpdateExpression: [
            'SET stripeAccountStatus = :status',
            'stripeChargesEnabled = :chargesEnabled',
            'stripePayoutsEnabled = :payoutsEnabled',
            'stripeDetailsSubmitted = :detailsSubmitted',
            'stripeRequirements = :requirements',
            'stripeDisabledReason = :disabledReason',
            'stripeCurrentDeadline = :currentDeadline',
            'stripeExternalAccountLast4 = :bankLast4',
            'bankName = :bankName',
            'stripeOnboardingCompletedAt = :completedAt',
            '#updatedAt = :now',
          ].join(', '),
          ConditionExpression: '#userId = :driverSub AND stripeAccountId = :accountId',
          ExpressionAttributeNames: { '#userId': 'userId', '#updatedAt': 'updatedAt' },
          ExpressionAttributeValues: {
            ':driverSub': driverSub,
            ':accountId': account.accountId,
            ':status': account.status,
            ':chargesEnabled': account.chargesEnabled,
            ':payoutsEnabled': account.payoutsEnabled,
            ':detailsSubmitted': account.detailsSubmitted,
            ':requirements': account.requirements,
            ':disabledReason': account.disabledReason,
            ':currentDeadline': account.currentDeadline,
            ':bankLast4': account.bankLast4,
            ':bankName': account.bankName,
            ':completedAt': account.detailsSubmitted ? account.refreshedAt : null,
            ':now': account.refreshedAt,
          },
          ReturnValues: 'ALL_NEW',
        }));
        return response.Attributes ?? null;
      } catch (error) {
        if (error?.name === 'ConditionalCheckFailedException') {
          throw new AppError(409, 'STRIPE_ACCOUNT_SYNC_CONFLICT', 'Connected account changed while Stripe status was refreshed');
        }
        throw error;
      }
    },
    async applyStripeAccountWebhook({ provider, account, event }) {
      const mode = event.livemode ? 'live' : 'test';
      const scopeKey = `STRIPE_WEBHOOK#${mode}#${event.id}`;
      const idempotency = {
        scopeKey,
        driverSub: provider.userId,
        operation: 'STRIPE_ACCOUNT_UPDATED',
        stripeEventId: event.id,
        stripeAccountId: account.accountId,
        livemode: event.livemode,
        payloadSha256: event.payloadSha256,
        createdAt: event.receivedAt,
      };
      try {
        await send(new TransactWriteCommand({ TransactItems: [
          {
            Put: {
              TableName: config.tables.idempotency,
              Item: idempotency,
              ConditionExpression: 'attribute_not_exists(scopeKey)',
            },
          },
          {
            Update: {
              TableName: config.tables.provider,
              Key: { id: provider.id },
              UpdateExpression: [
                'SET stripeAccountStatus = :status',
                'stripeChargesEnabled = :chargesEnabled',
                'stripePayoutsEnabled = :payoutsEnabled',
                'stripeDetailsSubmitted = :detailsSubmitted',
                'stripeRequirements = :requirements',
                'stripeDisabledReason = :disabledReason',
                'stripeCurrentDeadline = :currentDeadline',
                'stripeExternalAccountLast4 = :bankLast4',
                'bankName = :bankName',
                'stripeOnboardingCompletedAt = :completedAt',
                'stripeStatusRefreshedAt = :now',
                '#updatedAt = :now',
              ].join(', '),
              ConditionExpression: '#userId = :driverSub AND stripeAccountId = :accountId',
              ExpressionAttributeNames: { '#userId': 'userId', '#updatedAt': 'updatedAt' },
              ExpressionAttributeValues: {
                ':driverSub': provider.userId,
                ':accountId': account.accountId,
                ':status': account.status,
                ':chargesEnabled': account.chargesEnabled,
                ':payoutsEnabled': account.payoutsEnabled,
                ':detailsSubmitted': account.detailsSubmitted,
                ':requirements': account.requirements,
                ':disabledReason': account.disabledReason,
                ':currentDeadline': account.currentDeadline,
                ':bankLast4': account.bankLast4,
                ':bankName': account.bankName,
                ':completedAt': account.detailsSubmitted ? account.refreshedAt : null,
                ':now': account.refreshedAt,
              },
            },
          },
          {
            Put: {
              TableName: config.tables.audit,
              Item: {
                id: `STRIPE_WEBHOOK#${mode}#${event.id}`,
                actorRole: 'SYSTEM',
                operation: 'STRIPE_ACCOUNT_UPDATED',
                driverSub: provider.userId,
                stripeAccountId: account.accountId,
                stripeEventId: event.id,
                stripeEventType: event.type,
                livemode: event.livemode,
                stripeCreated: event.created,
                payloadSha256: event.payloadSha256,
                occurredAt: event.receivedAt,
              },
              ConditionExpression: 'attribute_not_exists(#id)',
              ExpressionAttributeNames: { '#id': 'id' },
            },
          },
        ] }));
        return { account, replayed: false };
      } catch (error) {
        if (error?.name !== 'TransactionCanceledException' && error?.name !== 'ConditionalCheckFailedException') throw error;
        const existing = (await send(new GetCommand({
          TableName: config.tables.idempotency,
          Key: { scopeKey },
          ConsistentRead: true,
        }))).Item;
        if (existing?.stripeEventId === event.id
          && existing.stripeAccountId === account.accountId
          && existing.livemode === event.livemode
          && existing.payloadSha256 === event.payloadSha256) {
          return { account, replayed: true };
        }
        throw new AppError(409, 'STRIPE_WEBHOOK_CONFLICT', 'Stripe account event could not be committed atomically');
      }
    },
    async listPendingPayoutTransfers({ limit = 25, nextToken } = {}) {
      const response = await send(new ScanCommand({
        TableName: config.tables.payout,
        FilterExpression: '#status = :pending AND attribute_not_exists(transferId)',
        ExpressionAttributeNames: { '#status': 'status' },
        ExpressionAttributeValues: { ':pending': 'PENDING' },
        ProjectionExpression: 'id, providerUserId, destinationAccountId, amountCents, currency, #status, scheduledAt',
        Limit: Math.max(1, Math.min(100, limit)),
        ExclusiveStartKey: decodeToken(nextToken),
      }));
      return { items: response.Items ?? [], nextToken: encodeToken(response.LastEvaluatedKey) };
    },
    async listPendingPayoutInitiations({ limit = 25, nextToken } = {}) {
      const response = await send(new ScanCommand({
        TableName: config.tables.payout,
        FilterExpression: 'begins_with(id, :weekly) AND #status IN (:inTransit, :failed, :canceled, :paid) AND attribute_exists(transferId)',
        ExpressionAttributeNames: { '#status': 'status' },
        ExpressionAttributeValues: { ':weekly': 'WEEKLY#', ':inTransit': 'IN_TRANSIT', ':failed': 'FAILED', ':canceled': 'CANCELED', ':paid': 'PAID' },
        ProjectionExpression: 'id, providerUserId, destinationAccountId, destinationLast4, bankDestinationId, amountCents, currency, #status, scheduledAt, transferId, stripePayoutId, payoutAttempt, retryRunDate',
        Limit: Math.max(1, Math.min(100, limit)),
        ExclusiveStartKey: decodeToken(nextToken),
      }));
      return { items: response.Items ?? [], nextToken: encodeToken(response.LastEvaluatedKey) };
    },
    async listUnrecordedPayoutTransfers(driverSub) {
      const items = [];
      let next;
      for (let page = 0; page < 100; page += 1) {
        const response = await send(new ScanCommand({
          TableName: config.tables.payout, ConsistentRead: true,
          FilterExpression: 'providerUserId = :driverSub AND #status = :pending AND attribute_not_exists(transferId)',
          ExpressionAttributeNames: { '#status': 'status' },
          ExpressionAttributeValues: { ':driverSub': driverSub, ':pending': 'PENDING' },
          ProjectionExpression: 'id, providerUserId, destinationAccountId, amountCents, currency, #status',
          Limit: 100, ExclusiveStartKey: next,
        }));
        items.push(...(response.Items ?? []));
        next = response.LastEvaluatedKey;
        if (!next) return items;
      }
      throw new AppError(503, 'WALLET_RECONCILIATION_PENDING', 'Tu saldo se está conciliando. Actualiza de nuevo en unos momentos.');
    },
    async getWeeklyPayoutCursor(scope) {
      const item = (await send(new GetCommand({
        TableName: config.tables.runtime,
        Key: { driverSub: `SYSTEM#WEEKLY_PAYOUT#${scope}` },
        ConsistentRead: true,
      }))).Item;
      return typeof item?.nextToken === 'string' && item.nextToken ? item.nextToken : null;
    },
    async saveWeeklyPayoutCursor(scope, nextToken, updatedAt) {
      await send(new PutCommand({
        TableName: config.tables.runtime,
        Item: {
          driverSub: `SYSTEM#WEEKLY_PAYOUT#${scope}`,
          kind: 'WEEKLY_PAYOUT_CURSOR',
          scope,
          nextToken: nextToken ?? null,
          updatedAt,
        },
      }));
    },
    async getFinancialReconciliationCursor() {
      const item = (await send(new GetCommand({
        TableName: config.tables.runtime,
        Key: { driverSub: 'SYSTEM#FINANCIAL_RECONCILIATION' },
        ConsistentRead: true,
      }))).Item;
      return typeof item?.nextToken === 'string' && item.nextToken ? item.nextToken : null;
    },
    async saveFinancialReconciliationCursor(nextToken, updatedAt) {
      await send(new PutCommand({
        TableName: config.tables.runtime,
        Item: {
          driverSub: 'SYSTEM#FINANCIAL_RECONCILIATION',
          kind: 'FINANCIAL_RECONCILIATION_CURSOR',
          nextToken: nextToken ?? null,
          updatedAt,
        },
      }));
    },
    async listFinancialProjectionCandidates({ limit = 25, nextToken, cutoverAt } = {}) {
      if (typeof cutoverAt !== 'string' || !Number.isFinite(Date.parse(cutoverAt))) {
        throw new AppError(500, 'FINANCIAL_CUTOVER_REQUIRED', 'Financial reconciliation requires a valid ledger cutover timestamp');
      }
      const response = await send(new ScanCommand({
        TableName: config.tables.order,
        FilterExpression: '#createdAt >= :cutoverAt AND #status = :completed AND (#provider = :cash OR ((#provider = :stripe OR #provider = :card) AND #paymentStatus IN (:captured, :refunded, :partiallyRefunded, :disputeOpen, :disputeReview, :disputeWon, :disputeLost)))',
        ExpressionAttributeNames: {
          '#createdAt': 'createdAt', '#status': 'status', '#provider': 'paymentProvider', '#paymentStatus': 'paymentStatus',
        },
        ExpressionAttributeValues: {
          ':cutoverAt': cutoverAt,
          ':completed': 'COMPLETED', ':cash': 'CASH', ':captured': 'CAPTURED', ':stripe': 'STRIPE', ':card': 'CARD',
          ':refunded': 'REFUNDED', ':partiallyRefunded': 'PARTIALLY_REFUNDED',
          ':disputeOpen': 'DISPUTE_OPEN', ':disputeReview': 'DISPUTE_UNDER_REVIEW',
          ':disputeWon': 'DISPUTE_WON', ':disputeLost': 'DISPUTE_LOST',
        },
        ProjectionExpression: [
          'id', 'carId', '#status', '#provider', '#paymentStatus', 'paymentIntentId',
          'currency', 'amountCapturedCents', 'platformFeeAmountCents', 'providerEarningsAmountCents',
          'refundAmountCents', 'refundStatus', 'disputeId', 'disputeStatus',
          'disputeAmountCents', 'disputeLostAmountCents', 'orderCompromised',
          'createdAt', 'updatedAt', 'paymentCapturedAt',
        ].join(', '),
        Limit: Math.max(1, Math.min(100, limit)),
        ExclusiveStartKey: decodeToken(nextToken),
      }));
      return { items: response.Items ?? [], nextToken: encodeToken(response.LastEvaluatedKey) };
    },
    async listPayoutCandidates({ limit = 25, nextToken } = {}) {
      const response = await send(new ScanCommand({
        TableName: config.tables.balance,
        FilterExpression: '#available > :zero AND (attribute_not_exists(#blocked) OR #blocked = :false)',
        ExpressionAttributeNames: { '#available': 'availableCents', '#blocked': 'isBlocked' },
        ExpressionAttributeValues: { ':zero': 0, ':false': false },
        ProjectionExpression: 'providerUserId, availableCents, cashCommissionDueCents, saldoTarjetaCents, comisionEfectivoPendienteCents, currency, updatedAt, #blocked',
        Limit: Math.max(1, Math.min(100, limit)),
        ExclusiveStartKey: decodeToken(nextToken),
      }));
      return { items: response.Items ?? [], nextToken: encodeToken(response.LastEvaluatedKey) };
    },
    async settleCashCommission({ driverSub, amountCents, balanceUpdatedAt, settlementId, occurredAt }) {
      if (!Number.isSafeInteger(amountCents) || amountCents <= 0 || !balanceUpdatedAt) {
        throw new AppError(409, 'CASH_COMMISSION_OFFSET_INVALID', 'Cash commission offset requires a positive amount and balance revision');
      }
      const movement = {
        id: settlementId,
        providerUserId: driverSub,
        type: 'CASH_COMMISSION_OFFSET',
        direction: 'OFFSET',
        amountCents,
        currency: 'MXN',
        occurredAt,
        occurredAtKey: `${occurredAt}#${settlementId}`,
        sourceBalanceUpdatedAt: balanceUpdatedAt,
        createdAt: occurredAt,
      };
      try {
        await send(new TransactWriteCommand({ TransactItems: [
          {
            Put: {
              TableName: config.tables.balanceMovement,
              Item: movement,
              ConditionExpression: 'attribute_not_exists(#id)',
              ExpressionAttributeNames: { '#id': 'id' },
            },
          },
          {
            Update: {
              TableName: config.tables.balance,
              Key: { providerUserId: driverSub },
              UpdateExpression: 'SET #updatedAt = :now ADD #available :negativeAmount, #cashDue :negativeAmount',
              ConditionExpression: '#updatedAt = :expectedUpdatedAt AND #available >= :amount AND #cashDue >= :amount AND #currency = :currency',
              ExpressionAttributeNames: {
                '#available': 'availableCents', '#cashDue': 'cashCommissionDueCents',
                '#currency': 'currency', '#updatedAt': 'updatedAt',
              },
              ExpressionAttributeValues: {
                ':amount': amountCents,
                ':negativeAmount': -amountCents,
                ':currency': 'MXN',
                ':expectedUpdatedAt': balanceUpdatedAt,
                ':now': occurredAt,
              },
            },
          },
          {
            Put: {
              TableName: config.tables.audit,
              Item: {
                id: `CASH_COMMISSION_OFFSET#${settlementId}`,
                actorRole: 'SYSTEM', operation: 'CASH_COMMISSION_OFFSET', driverSub,
                amountCents, currency: 'MXN', occurredAt,
              },
              ConditionExpression: 'attribute_not_exists(#id)',
              ExpressionAttributeNames: { '#id': 'id' },
            },
          },
        ] }));
        return { movement, replayed: false };
      } catch (error) {
        if (error?.name !== 'TransactionCanceledException' && error?.name !== 'ConditionalCheckFailedException') throw error;
        const existing = (await send(new GetCommand({
          TableName: config.tables.balanceMovement,
          Key: { id: settlementId },
          ConsistentRead: true,
        }))).Item;
        if (existing?.providerUserId === driverSub
          && existing.type === 'CASH_COMMISSION_OFFSET'
          && existing.amountCents === amountCents
          && existing.sourceBalanceUpdatedAt === balanceUpdatedAt) {
          return { movement: existing, replayed: true };
        }
        throw new AppError(409, 'CASH_COMMISSION_OFFSET_CONFLICT', 'Cash commission could not be offset against the canonical balance');
      }
    },
    async reserveWeeklyPayout({ payoutId, provider, balance, amountCents, currency, expectedCashCommissionDueCents, scheduledAt }) {
      const expectedCashDue = Number.isSafeInteger(expectedCashCommissionDueCents)
        ? expectedCashCommissionDueCents
        : Number.isSafeInteger(balance?.cashCommissionDueCents) ? balance.cashCommissionDueCents : 0;
      if (expectedCashDue < 0) throw new AppError(409, 'PAYOUT_CASH_COMMISSION_INVALID', 'Cash commission balance is invalid');
      const payout = {
        id: payoutId,
        providerUserId: provider.userId,
        destinationAccountId: provider.stripeAccountId,
        destinationLast4: provider.stripeExternalAccountLast4 ?? null,
        amountCents,
        currency,
        status: 'PENDING',
        scheduledAt,
      };
      const movementId = `PAYOUT_RESERVATION#${payoutId}`;
      try {
        await send(new TransactWriteCommand({
          TransactItems: [
            {
              ConditionCheck: {
                TableName: config.tables.provider,
                Key: { id: provider.id },
                ConditionExpression: '#userId = :driverSub AND stripeAccountId = :accountId AND stripePayoutsEnabled = :true',
                ExpressionAttributeNames: { '#userId': 'userId' },
                ExpressionAttributeValues: {
                  ':driverSub': provider.userId,
                  ':accountId': provider.stripeAccountId,
                  ':true': true,
                },
              },
            },
            {
              Put: {
                TableName: config.tables.payout,
                Item: payout,
                ConditionExpression: 'attribute_not_exists(#id)',
                ExpressionAttributeNames: { '#id': 'id' },
              },
            },
            {
              Put: {
                TableName: config.tables.balanceMovement,
                Item: {
                  id: movementId,
                  providerUserId: provider.userId,
                  type: 'WEEKLY_PAYOUT_RESERVED',
                  direction: 'DEBIT',
                  amountCents,
                  currency,
                  payoutId,
                  occurredAt: scheduledAt,
                  occurredAtKey: `${scheduledAt}#${movementId}`,
                  createdAt: scheduledAt,
                },
                ConditionExpression: 'attribute_not_exists(#id)',
                ExpressionAttributeNames: { '#id': 'id' },
              },
            },
            {
              Update: {
                TableName: config.tables.balance,
                Key: { providerUserId: provider.userId },
                UpdateExpression: 'SET #updatedAt = :now, #reserved = if_not_exists(#reserved, :zero) + :amount ADD #available :negativeAmount',
                ConditionExpression: [
                  '#available >= :amount',
                  '(attribute_not_exists(#currency) OR #currency = :currency)',
                  expectedCashDue === 0
                    ? '(attribute_not_exists(#cashDue) OR #cashDue = :expectedCashDue)'
                    : '#cashDue = :expectedCashDue',
                ].join(' AND '),
                ExpressionAttributeNames: {
                  '#available': 'availableCents',
                  '#reserved': 'reservedPayoutCents',
                  '#cashDue': 'cashCommissionDueCents',
                  '#currency': 'currency',
                  '#updatedAt': 'updatedAt',
                },
                ExpressionAttributeValues: {
                  ':zero': 0,
                  ':amount': amountCents,
                  ':negativeAmount': -amountCents,
                  ':currency': currency,
                  ':expectedCashDue': expectedCashDue,
                  ':now': scheduledAt,
                },
              },
            },
            {
              Put: {
                TableName: config.tables.audit,
                Item: {
                  id: `WEEKLY_PAYOUT_RESERVED#${payoutId}`,
                  actorRole: 'SYSTEM',
                  operation: 'WEEKLY_PAYOUT_RESERVED',
                  driverSub: provider.userId,
                  payoutId,
                  amountCents,
                  currency,
                  occurredAt: scheduledAt,
                },
                ConditionExpression: 'attribute_not_exists(#id)',
                ExpressionAttributeNames: { '#id': 'id' },
              },
            },
          ],
        }));
        return { ...payout, replayed: false };
      } catch (error) {
        if (error?.name !== 'TransactionCanceledException' && error?.name !== 'ConditionalCheckFailedException') throw error;
        const existing = (await send(new GetCommand({
          TableName: config.tables.payout,
          Key: { id: payoutId },
          ConsistentRead: true,
        }))).Item;
        // One transfer is scheduled per driver and UTC payout date. Earnings
        // credited after that reservation remain in Balance for the next run;
        // they must never mutate the amount of an already idempotent Stripe
        // request.
        const exactReplay = existing
          && existing.providerUserId === payout.providerUserId
          && existing.destinationAccountId === payout.destinationAccountId
          && existing.currency === payout.currency
          && Number.isSafeInteger(existing.amountCents)
          && existing.amountCents > 0
          && ['PENDING', 'IN_TRANSIT', 'PAID', 'FAILED', 'CANCELED'].includes(existing.status);
        if (exactReplay) return { ...existing, replayed: true };
        throw new AppError(409, 'PAYOUT_RESERVATION_CONFLICT', 'Weekly payout could not reserve the canonical driver balance');
      }
    },
    async markPayoutTransferred(payoutId, transferId, transferredAt) {
      const before = (await send(new GetCommand({
        TableName: config.tables.payout,
        Key: { id: payoutId },
        ConsistentRead: true,
      }))).Item;
      if (before?.transferId === transferId && ['IN_TRANSIT', 'PAID'].includes(before.status)) {
        return { ...before, replayed: true };
      }
      if (!before
        || before.status !== 'PENDING'
        || before.transferId
        || !before.providerUserId
        || !Number.isSafeInteger(before.amountCents)
        || before.amountCents <= 0) {
        throw new AppError(409, 'PAYOUT_TRANSFER_CONFLICT', 'Weekly payout reservation is not eligible for transfer');
      }
      try {
        await send(new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: config.tables.payout,
                Key: { id: payoutId },
                UpdateExpression: 'SET transferId = :transferId, #status = :inTransit, transferredAt = :transferredAt',
                ConditionExpression: '#status = :pending AND attribute_not_exists(transferId) AND providerUserId = :driverSub AND amountCents = :amount',
                ExpressionAttributeNames: { '#status': 'status' },
                ExpressionAttributeValues: {
                  ':pending': 'PENDING',
                  ':inTransit': 'IN_TRANSIT',
                  ':transferId': transferId,
                  ':transferredAt': transferredAt,
                  ':driverSub': before.providerUserId,
                  ':amount': before.amountCents,
                },
              },
            },
            {
              Update: {
                TableName: config.tables.balance,
                Key: { providerUserId: before.providerUserId },
                UpdateExpression: 'SET #updatedAt = :now ADD #reserved :negativeAmount',
                ConditionExpression: '#reserved >= :amount',
                ExpressionAttributeNames: { '#reserved': 'reservedPayoutCents', '#updatedAt': 'updatedAt' },
                ExpressionAttributeValues: {
                  ':amount': before.amountCents,
                  ':negativeAmount': -before.amountCents,
                  ':now': transferredAt,
                },
              },
            },
            {
              Put: {
                TableName: config.tables.audit,
                Item: {
                  id: `WEEKLY_PAYOUT_TRANSFERRED#${payoutId}`,
                  actorRole: 'SYSTEM',
                  operation: 'WEEKLY_PAYOUT_TRANSFERRED',
                  driverSub: before.providerUserId,
                  payoutId,
                  transferId,
                  amountCents: before.amountCents,
                  currency: before.currency,
                  occurredAt: transferredAt,
                },
                ConditionExpression: 'attribute_not_exists(#id)',
                ExpressionAttributeNames: { '#id': 'id' },
              },
            },
          ],
        }));
        return {
          ...before,
          transferId,
          status: 'IN_TRANSIT',
          transferredAt,
          replayed: false,
        };
      } catch (error) {
        if (error?.name !== 'ConditionalCheckFailedException' && error?.name !== 'TransactionCanceledException') throw error;
        const existing = (await send(new GetCommand({
          TableName: config.tables.payout,
          Key: { id: payoutId },
          ConsistentRead: true,
        }))).Item;
        if (existing?.transferId === transferId && ['IN_TRANSIT', 'PAID'].includes(existing.status)) {
          return { ...existing, replayed: true };
        }
        throw new AppError(409, 'PAYOUT_TRANSFER_CONFLICT', 'Weekly payout transfer evidence conflicts with the canonical payout');
      }
    },
    async markPayoutInitiated(payoutId, transferId, stripePayoutId, payoutInitiatedAt, attempt = 0) {
      const before = (await send(new GetCommand({
        TableName: config.tables.payout,
        Key: { id: payoutId },
        ConsistentRead: true,
      }))).Item;
      if (before?.transferId === transferId
        && before?.stripePayoutId === stripePayoutId
        && (before.payoutAttempt ?? 0) === attempt
        && ['IN_TRANSIT', 'PAID'].includes(before.status)) {
        return { ...before, replayed: true };
      }
      if (!before
        || before.status !== 'IN_TRANSIT'
        || before.transferId !== transferId
        || before.stripePayoutId
        || (before.payoutAttempt ?? 0) !== attempt
        || !stripePayoutId?.startsWith('po_')) {
        throw new AppError(409, 'PAYOUT_INITIATION_CONFLICT', 'Weekly bank payout evidence conflicts with the canonical transfer');
      }
      try {
        await send(new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: config.tables.payout,
                Key: { id: payoutId },
                UpdateExpression: 'SET stripePayoutId = :stripePayoutId, payoutInitiatedAt = :payoutInitiatedAt',
                ConditionExpression: '#status = :inTransit AND transferId = :transferId AND attribute_not_exists(stripePayoutId) AND '
                  + (attempt === 0 ? '(attribute_not_exists(payoutAttempt) OR payoutAttempt = :attempt)' : 'payoutAttempt = :attempt'),
                ExpressionAttributeNames: { '#status': 'status' },
                ExpressionAttributeValues: {
                  ':inTransit': 'IN_TRANSIT',
                  ':transferId': transferId,
                  ':stripePayoutId': stripePayoutId,
                  ':payoutInitiatedAt': payoutInitiatedAt,
                  ':attempt': attempt,
                },
              },
            },
            {
              Put: {
                TableName: config.tables.audit,
                Item: {
                  id: `WEEKLY_PAYOUT_BANK_INITIATED#${payoutId}${attempt ? `#${attempt}` : ''}`,
                  actorRole: 'SYSTEM',
                  operation: 'WEEKLY_PAYOUT_BANK_INITIATED',
                  driverSub: before.providerUserId,
                  payoutId,
                  transferId,
                  stripePayoutId,
                  amountCents: before.amountCents,
                  currency: before.currency,
                  occurredAt: payoutInitiatedAt,
                },
                ConditionExpression: 'attribute_not_exists(#id)',
                ExpressionAttributeNames: { '#id': 'id' },
              },
            },
          ],
        }));
        return { ...before, stripePayoutId, payoutInitiatedAt, replayed: false };
      } catch (error) {
        if (error?.name !== 'ConditionalCheckFailedException' && error?.name !== 'TransactionCanceledException') throw error;
        const existing = (await send(new GetCommand({
          TableName: config.tables.payout,
          Key: { id: payoutId },
          ConsistentRead: true,
        }))).Item;
        if (existing?.transferId === transferId
          && existing?.stripePayoutId === stripePayoutId
          && (existing.payoutAttempt ?? 0) === attempt
          && ['IN_TRANSIT', 'PAID'].includes(existing.status)) {
          return { ...existing, replayed: true };
        }
        throw new AppError(409, 'PAYOUT_INITIATION_CONFLICT', 'Weekly bank payout evidence conflicts with the canonical transfer');
      }
    },
    async observeBankPayout(payout, bankPayout, observedAt) {
      const status = { pending: 'IN_TRANSIT', in_transit: 'IN_TRANSIT', paid: 'PAID', failed: 'FAILED', canceled: 'CANCELED' }[bankPayout.status];
      if (!status || bankPayout.payoutId !== payout.stripePayoutId
        || bankPayout.amountCents !== payout.amountCents || bankPayout.currency !== payout.currency) {
        throw new AppError(409, 'PAYOUT_OBSERVATION_CONFLICT', 'Bank payout observation does not match its reservation');
      }
      const attempt = payout.payoutAttempt ?? 0;
      const names = { '#status': 'status' };
      const values = {
        ':status': status, ':stripeId': payout.stripePayoutId, ':transferId': payout.transferId,
        ':amount': payout.amountCents, ':driverSub': payout.providerUserId, ':account': payout.destinationAccountId,
        ':attempt': attempt, ':observed': observedAt,
        ':failureCode': bankPayout.failureCode ?? null,
        ':failureTransaction': bankPayout.failureBalanceTransaction ?? null,
      };
      let update = 'SET #status = :status, bankObservedAt = :observed, failureCode = :failureCode, failureBalanceTransaction = :failureTransaction';
      if (status === 'PAID') { update += ', paidAt = if_not_exists(paidAt, :observed)'; }
      else { update += ' REMOVE paidAt'; }
      // A stale pending observation must not roll a terminal state backwards.
      let condition = 'stripePayoutId = :stripeId AND transferId = :transferId AND amountCents = :amount '
        + 'AND providerUserId = :driverSub AND destinationAccountId = :account AND '
        + (attempt === 0 ? '(attribute_not_exists(payoutAttempt) OR payoutAttempt = :attempt)' : 'payoutAttempt = :attempt');
      if (status === 'IN_TRANSIT') { condition += ' AND #status = :status'; }
      else if (status === 'PAID') {
        condition += ' AND #status IN (:status, :inTransit)'; values[':inTransit'] = 'IN_TRANSIT';
      }
      try {
        const response = await send(new UpdateCommand({
          TableName: config.tables.payout, Key: { id: payout.id }, UpdateExpression: update,
          ConditionExpression: condition, ExpressionAttributeNames: names,
          ExpressionAttributeValues: values, ReturnValues: 'ALL_NEW',
        }));
        return response.Attributes;
      } catch (error) {
        if (error?.name !== 'ConditionalCheckFailedException') throw error;
        throw new AppError(409, 'PAYOUT_OBSERVATION_CONFLICT', 'Bank payout changed during reconciliation');
      }
    },
    async prepareBankPayoutRetry(payout, bankPayout, runDate, now, { bankAccountId, bankLast4 } = {}) {
      const attempt = payout.payoutAttempt ?? 0;
      if (bankPayout.status !== 'failed' || !bankPayout.failureBalanceTransaction
        || bankPayout.payoutId !== payout.stripePayoutId || !Number.isSafeInteger(attempt) || attempt < 0
        || !/^ba_[A-Za-z0-9_]+$/.test(bankAccountId ?? '')) {
        throw new AppError(409, 'PAYOUT_RETRY_CONFLICT', 'A bank retry requires a confirmed failed payout');
      }
      try {
        await send(new TransactWriteCommand({ TransactItems: [
          { Update: {
            TableName: config.tables.payout, Key: { id: payout.id },
            UpdateExpression: 'SET #status = :inTransit, payoutAttempt = :next, previousStripePayoutId = :previous, '
              + 'retryRunDate = :runDate, bankRetryPreparedAt = :now, bankDestinationId = :bankId, destinationLast4 = :last4 '
              + 'REMOVE stripePayoutId, payoutInitiatedAt, paidAt',
            ConditionExpression: '#status = :failed AND stripePayoutId = :previous AND transferId = :transferId '
              + 'AND providerUserId = :driverSub AND destinationAccountId = :account AND amountCents = :amount '
              + 'AND failureBalanceTransaction = :return AND (attribute_not_exists(retryRunDate) OR retryRunDate <> :runDate) AND '
              + (attempt === 0 ? '(attribute_not_exists(payoutAttempt) OR payoutAttempt = :attempt)' : 'payoutAttempt = :attempt'),
            ExpressionAttributeNames: { '#status': 'status' },
            ExpressionAttributeValues: {
              ':inTransit': 'IN_TRANSIT', ':failed': 'FAILED', ':next': attempt + 1, ':attempt': attempt,
              ':previous': payout.stripePayoutId, ':transferId': payout.transferId, ':driverSub': payout.providerUserId,
              ':account': payout.destinationAccountId, ':amount': payout.amountCents,
              ':return': bankPayout.failureBalanceTransaction, ':runDate': runDate, ':now': now,
              ':bankId': bankAccountId, ':last4': bankLast4 ?? null,
            },
          } },
          { Put: {
            TableName: config.tables.audit,
            Item: {
              id: `WEEKLY_PAYOUT_BANK_RETRY#${payout.id}#${attempt + 1}`, actorRole: 'SYSTEM',
              operation: 'WEEKLY_PAYOUT_BANK_RETRY', driverSub: payout.providerUserId, payoutId: payout.id,
              previousStripePayoutId: payout.stripePayoutId, transferId: payout.transferId,
              failureBalanceTransaction: bankPayout.failureBalanceTransaction,
              bankDestinationId: bankAccountId,
              amountCents: payout.amountCents, currency: payout.currency, occurredAt: now,
            },
            ConditionExpression: 'attribute_not_exists(#id)', ExpressionAttributeNames: { '#id': 'id' },
          } },
        ] }));
      } catch (error) {
        if (!['TransactionCanceledException', 'ConditionalCheckFailedException'].includes(error?.name)) throw error;
        const existing = (await send(new GetCommand({ TableName: config.tables.payout, Key: { id: payout.id }, ConsistentRead: true }))).Item;
        if (existing?.previousStripePayoutId === payout.stripePayoutId && existing.payoutAttempt === attempt + 1
          && existing.transferId === payout.transferId && existing.retryRunDate === runDate) return existing;
        throw new AppError(409, 'PAYOUT_RETRY_CONFLICT', 'Bank payout retry changed concurrently');
      }
      const retry = { ...payout, status: 'IN_TRANSIT', payoutAttempt: attempt + 1, retryRunDate: runDate,
        bankDestinationId: bankAccountId, destinationLast4: bankLast4 ?? null };
      delete retry.stripePayoutId;
      return retry;
    },
    async getCar(carId) {
      return (await send(new GetCommand({ TableName: config.tables.car, Key: { id: carId }, ConsistentRead: true }))).Item ?? null;
    },
    async getDriverBalance(driverSub) {
      return (await send(new GetCommand({
        TableName: config.tables.balance,
        Key: { providerUserId: driverSub },
        ConsistentRead: true,
      }))).Item ?? null;
    },
    async listCarsByDriver(driverSub) {
      const response = await queryByIndexOrScan({
        tableName: config.tables.car,
        indexName: config.indexes.carUser,
        keyName: 'userId',
        keyValue: driverSub,
        limit: 2,
      });
      return (response.Items ?? []).filter(car => car?.userId === driverSub);
    },
    async getOrder(orderId) {
      return (await send(new GetCommand({ TableName: config.tables.order, Key: { id: orderId }, ConsistentRead: true }))).Item ?? null;
    },
    async getDriverRatingSummary(driverSub) {
      // Use the same backend-owned driver history that Conductor uses for its
      // own rating. Each entry is then checked against the canonical Order;
      // the client receives only an aggregate, never reviews or commenters.
      const seenOrderIds = new Set();
      let ratingTotal = 0;
      let ratingCount = 0;
      let exclusiveStartKey;

      for (let page = 0; page < 100; page += 1) {
        const history = await send(new QueryCommand({
          TableName: config.tables.tripHistory,
          KeyConditionExpression: '#driverSub = :driverSub',
          ExpressionAttributeNames: {
            '#driverSub': 'driverSub', '#orderId': 'orderId', '#carId': 'carId',
          },
          ExpressionAttributeValues: { ':driverSub': driverSub },
          ProjectionExpression: '#orderId, #carId',
          ConsistentRead: true,
          ScanIndexForward: false,
          Limit: 100,
          ...(exclusiveStartKey ? { ExclusiveStartKey: exclusiveStartKey } : {}),
        }));
        const historyByOrderId = new Map();
        for (const item of history.Items ?? []) {
          if (typeof item?.orderId === 'string' && typeof item?.carId === 'string' && !seenOrderIds.has(item.orderId)) {
            seenOrderIds.add(item.orderId);
            historyByOrderId.set(item.orderId, item);
          }
        }

        let pendingKeys = Array.from(historyByOrderId, ([id]) => ({ id }));
        const ordersById = new Map();
        for (let attempt = 0; pendingKeys.length && attempt < 3; attempt += 1) {
          const response = await send(new BatchGetCommand({
            RequestItems: {
              [config.tables.order]: {
                Keys: pendingKeys,
                ConsistentRead: true,
                ProjectionExpression: '#id, #status, #carId, #providerRating',
                ExpressionAttributeNames: {
                  '#id': 'id', '#status': 'status', '#carId': 'carId', '#providerRating': 'providerRating',
                },
              },
            },
          }));
          for (const order of response.Responses?.[config.tables.order] ?? []) {
            if (typeof order?.id === 'string') ordersById.set(order.id, order);
          }
          pendingKeys = response.UnprocessedKeys?.[config.tables.order]?.Keys ?? [];
        }
        if (pendingKeys.length) {
          throw new AppError(503, 'DRIVER_RATING_UNAVAILABLE', 'Driver rating is temporarily unavailable');
        }

        for (const [orderId, historyItem] of historyByOrderId) {
          const order = ordersById.get(orderId);
          const rating = order?.providerRating;
          if (order?.status === 'COMPLETED'
            && order.carId === historyItem.carId
            && Number.isInteger(rating)
            && rating >= 1
            && rating <= 5) {
            ratingTotal += rating;
            ratingCount += 1;
          }
        }

        exclusiveStartKey = history.LastEvaluatedKey;
        if (!exclusiveStartKey) return { ratingTotal, ratingCount };
      }
      // Never return a partial average when a very large history cannot be
      // read within the bounded Lambda work budget.
      throw new AppError(503, 'DRIVER_RATING_UNAVAILABLE', 'Driver rating is temporarily unavailable');
    },
    async getDriverProfile(driverSub) {
      return (await send(new GetCommand({
        TableName: config.tables.profile,
        Key: { driverSub },
        ConsistentRead: true,
      }))).Item ?? null;
    },
    async listMessages(orderId, query) {
      const response = await send(new ScanCommand({
        TableName: config.tables.message,
        FilterExpression: '#orderId = :orderId',
        ProjectionExpression: '#id, #orderId, #senderId, #senderRole, #content, #iv, #createdAt',
        ExpressionAttributeNames: {
          '#id': 'id',
          '#orderId': 'orderId',
          '#senderId': 'senderId',
          '#senderRole': 'senderRole',
          '#content': 'content',
          '#iv': 'iv',
          '#createdAt': 'createdAt',
        },
        ExpressionAttributeValues: { ':orderId': orderId },
        // DynamoDB applies Scan Limit before FilterExpression. Keep it equal
        // to the API page size so no matching rows are sliced away behind the
        // returned LastEvaluatedKey.
        Limit: query.limit,
        ...(query.nextToken ? { ExclusiveStartKey: decodeToken(query.nextToken) } : {}),
      }));
      const items = (response.Items ?? [])
        .filter(message => message?.orderId === orderId)
        .sort((first, second) => String(first.createdAt ?? '').localeCompare(String(second.createdAt ?? '')));
      return { items, nextToken: encodeToken(response.LastEvaluatedKey) };
    },
    async getFinancialMovement(projectionId) {
      return (await send(new GetCommand({
        TableName: config.tables.balanceMovement,
        Key: { id: projectionId },
        ConsistentRead: true,
      }))).Item ?? null;
    },
    async listCancelledOrders({ limit, nextToken }) {
      const response = await send(new ScanCommand({
        TableName: config.tables.order,
        FilterExpression: '#status = :cancelled AND attribute_exists(#carId)',
        ExpressionAttributeNames: { '#status': 'status', '#carId': 'carId' },
        ExpressionAttributeValues: { ':cancelled': 'CANCELLED' },
        // Limit applies to evaluated items. Keeping it equal to the configured
        // sweep size guarantees both bounded reads and a cursor that never
        // skips matching results discarded by an application-side slice.
        Limit: limit,
        ...(nextToken ? { ExclusiveStartKey: decodeToken(nextToken) } : {}),
      }));
      return {
        items: (response.Items ?? []).filter(order => typeof order.carId === 'string' && order.carId).slice(0, limit),
        nextToken: encodeToken(response.LastEvaluatedKey),
      };
    },
    async getCancellationSweepCursor() {
      const item = (await send(new GetCommand({
        TableName: config.tables.idempotency,
        Key: { scopeKey: 'SYSTEM#PASSENGER_CANCELLATION_SWEEP_CURSOR' },
        ConsistentRead: true,
      }))).Item;
      return typeof item?.nextToken === 'string' ? item.nextToken : null;
    },
    async setCancellationSweepCursor(nextToken, now) {
      await send(new PutCommand({
        TableName: config.tables.idempotency,
        Item: {
          scopeKey: 'SYSTEM#PASSENGER_CANCELLATION_SWEEP_CURSOR',
          operation: 'PASSENGER_CANCELLATION_SWEEP_CURSOR',
          nextToken: nextToken ?? null,
          updatedAt: now,
        },
      }));
    },
    async listActiveCars({ latitude, longitude, radiusKm = 10, limit = 50 }) {
      const response = await send(new ScanCommand({
        TableName: config.tables.car,
        FilterExpression: '#active = :true AND (attribute_not_exists(#orderId) OR attribute_type(#orderId, :nullType)) AND attribute_exists(#lat) AND attribute_exists(#lng)',
        ExpressionAttributeNames: { '#active': 'isActive', '#orderId': 'orderID', '#lat': 'latitude', '#lng': 'longitude' },
        ExpressionAttributeValues: { ':true': true, ':nullType': 'NULL' },
        Limit: Math.min(Math.max(limit * 5, 50), 500),
      }));
      return (response.Items ?? [])
        .filter(car => !car.orderID)
        .filter(car => Number.isFinite(car.latitude) && Number.isFinite(car.longitude))
        .map(car => ({ ...car, distanceToPickupKm: distanceKm(latitude, longitude, car.latitude, car.longitude) }))
        .filter(car => car.distanceToPickupKm <= radiusKm)
        .sort((a, b) => a.distanceToPickupKm - b.distanceToPickupKm)
        .slice(0, limit);
    },
    async getDriverLock(driverSub) {
      const item = (await send(new GetCommand({ TableName: config.tables.lock, Key: { driverSub }, ConsistentRead: true }))).Item ?? null;
      return item?.state === 'RELEASED' ? null : item;
    },
    async getDriverSession(driverSub) {
      if (!config.tables.session) return null;
      return (await send(new GetCommand({ TableName: config.tables.session, Key: { driverSub }, ConsistentRead: true }))).Item ?? null;
    },
    async claimDriverSession(driverSub, session) {
      if (!config.tables.session) throw new AppError(503, 'SESSION_NOT_CONFIGURED', 'Driver session storage is not configured');
      await send(new PutCommand({
        TableName: config.tables.session,
        Item: { driverSub, ...session },
      }));
      return { driverSub, ...session };
    },
    async touchDriverSession(driverSub, expected, patch = {}) {
      if (!config.tables.session) throw new AppError(503, 'SESSION_NOT_CONFIGURED', 'Driver session storage is not configured');
      const names = { '#sessionId': 'sessionId', '#tokenHash': 'sessionTokenHash', '#lastSeenAt': 'lastSeenAt' };
      const values = { ':sessionId': expected.sessionId, ':tokenHash': expected.sessionTokenHash, ':lastSeenAt': patch.lastSeenAt };
      let updateExpression = 'SET #lastSeenAt = :lastSeenAt';
      if (patch.fcmToken) {
        names['#fcmToken'] = 'fcmToken';
        values[':fcmToken'] = patch.fcmToken;
        updateExpression += ', #fcmToken = :fcmToken';
      } else if (patch.clearFcmToken) {
        names['#fcmToken'] = 'fcmToken';
        updateExpression += ' REMOVE #fcmToken';
      }
      try {
        const response = await send(new UpdateCommand({
          TableName: config.tables.session,
          Key: { driverSub },
          UpdateExpression: updateExpression,
          ConditionExpression: '#sessionId = :sessionId AND #tokenHash = :tokenHash',
          ExpressionAttributeNames: names,
          ExpressionAttributeValues: values,
          ReturnValues: 'ALL_NEW',
        }));
        return response.Attributes ?? null;
      } catch (error) {
        if (error?.name === 'ConditionalCheckFailedException') return null;
        throw error;
      }
    },
    async releaseDriverSession(driverSub, expected) {
      if (!config.tables.session) return false;
      try {
        await send(new UpdateCommand({
          TableName: config.tables.session,
          Key: { driverSub },
          UpdateExpression: 'REMOVE sessionId, sessionTokenHash, startedAt, lastSeenAt, fcmToken',
          ConditionExpression: '#sessionId = :sessionId AND #tokenHash = :tokenHash',
          ExpressionAttributeNames: { '#sessionId': 'sessionId', '#tokenHash': 'sessionTokenHash' },
          ExpressionAttributeValues: { ':sessionId': expected.sessionId, ':tokenHash': expected.sessionTokenHash },
        }));
        return true;
      } catch (error) {
        if (error?.name === 'ConditionalCheckFailedException') return false;
        throw error;
      }
    },
    async getIdempotency(driverSub, key) {
      return (await send(new GetCommand({ TableName: config.tables.idempotency, Key: { scopeKey: `${driverSub}#${key}` }, ConsistentRead: true }))).Item ?? null;
    },
    async recordIdempotency(driverSub, key, operation, result, now) {
      try {
        await send(new PutCommand({
          TableName: config.tables.idempotency,
          Item: { scopeKey: `${driverSub}#${key}`, driverSub, operation, result, createdAt: now },
          ConditionExpression: 'attribute_not_exists(scopeKey)',
        }));
      } catch (error) {
        if (error?.name === 'ConditionalCheckFailedException') {
          throw Object.assign(new Error('Concurrent idempotency conflict'), { code: 'TRANSACTION_CONFLICT' });
        }
        throw error;
      }
    },
    async executeTransaction(plan) {
      try {
        await send(new TransactWriteCommand({ TransactItems: plan.transactItems }));
      } catch (error) {
        if (error?.name === 'TransactionCanceledException' || error?.name === 'ConditionalCheckFailedException') {
          throw Object.assign(new Error('Conditional transaction conflict'), { code: 'TRANSACTION_CONFLICT', cause: error });
        }
        throw error;
      }
    },
    async listOffers(driverSub, query) {
      const declined = await getDeclinedOrderIds(driverSub);
      const items = [];
      let pageToken = query.nextToken;
      let lastEvaluatedKey;
      for (let page = 0; page < 25 && items.length < query.limit; page += 1) {
        const offers = config.indexes.orderStatus
          ? await send(new QueryCommand({
            TableName: config.tables.order, IndexName: config.indexes.orderStatus,
            KeyConditionExpression: '#status = :pending', ExpressionAttributeNames: { '#status': 'status' },
            ExpressionAttributeValues: { ':pending': 'PENDING' }, Limit: query.limit,
            ExclusiveStartKey: decodeToken(pageToken), ScanIndexForward: false,
          })).catch(error => {
            if (!isIndexUnavailable(error)) throw error;
            return scanOffers({ ...query, nextToken: pageToken });
          })
          : await scanOffers({ ...query, nextToken: pageToken });
        for (const candidate of offers.Items ?? []) {
          // A status GSI can lag behind a cancellation or assignment. Read the
          // canonical row before exposing it as an actionable offer.
          const order = config.indexes.orderStatus
            ? (await send(new GetCommand({ TableName: config.tables.order, Key: { id: candidate.id }, ConsistentRead: true }))).Item
            : candidate;
          if (!order) continue;
          if (declined.has(order.id) || order.status !== 'PENDING' || order.carId) continue;
          if (query.offerTtlSeconds && !isPendingOfferFresh(order, {
            now: Date.parse(query.now ?? ''),
            ttlSeconds: query.offerTtlSeconds,
          })) continue;
          if (!isFinancialOrderEligible(order.createdAt, query.cutoverAt)) continue;
          if (query.vehicleTier && normalizeServiceType(order.type) !== query.vehicleTier) continue;
          const paymentProvider = readyPaymentChannel(order);
          if (!paymentProvider) continue;
          if (query.cashTripsAllowed === false && paymentProvider === 'CASH') continue;
          if (!withinPickupRadius(query.lat, query.lng, order.originLatitude, order.originLongitude)) continue;
          items.push(order);
          if (items.length >= query.limit) break;
        }
        lastEvaluatedKey = offers.LastEvaluatedKey;
        if (!lastEvaluatedKey) break;
        pageToken = encodeToken(lastEvaluatedKey);
      }
      return { items: items.map(order => ({
        ...order,
        ...(query.offerTtlSeconds ? { offerExpiresAt: new Date(pendingOfferTimestamp(order) + query.offerTtlSeconds * 1000).toISOString() } : {}),
        ...(query.lat !== undefined ? { distanceToPickupKm: distanceKm(query.lat, query.lng, order.originLatitude, order.originLongitude) } : {}),
      })), nextToken: encodeToken(lastEvaluatedKey) };
    },
    async getWallet(driverSub, provider) {
      let balances = { Items: [] };
      if (config.tables.balance) {
        const direct = await send(new GetCommand({
          TableName: config.tables.balance,
          Key: { providerUserId: driverSub },
          ConsistentRead: true,
        }));
        balances = direct.Item ? { Items: [direct.Item] } : await queryByIndexOrScan({
          tableName: config.tables.balance,
          indexName: config.indexes.balanceProvider,
          keyName: 'providerUserId',
          keyValue: driverSub,
          limit: 100,
        });
      }
      balances.Items?.sort((a, b) => String(b.weekStart ?? '').localeCompare(String(a.weekStart ?? '')));
      const balance = balances.Items?.[0] ?? null;
      const availableCents = balance?.availableCents ?? balance?.saldoTarjetaCents ?? 0;
      const pendingCents = balance?.reservedPayoutCents ?? (provider.pendingPayoutCents ?? 0);
      const cashCommissionDueCents = balance?.cashCommissionDueCents ?? balance?.comisionEfectivoPendienteCents ?? 0;
      if (!Number.isSafeInteger(availableCents)
        || !Number.isSafeInteger(pendingCents) || pendingCents < 0
        || !Number.isSafeInteger(cashCommissionDueCents) || cashCommissionDueCents < 0) {
        throw new AppError(409, 'DRIVER_BALANCE_INVALID', 'Driver balance requires financial reconciliation');
      }
      const netBalanceCents = availableCents + pendingCents - cashCommissionDueCents;
      const accountStatus = ['NOT_CONNECTED', 'PENDING_VERIFICATION', 'VERIFIED', 'RESTRICTED', 'ACTIVE'].includes(provider.stripeAccountStatus)
        ? provider.stripeAccountStatus
        : provider.stripeAccountId ? 'PENDING_VERIFICATION' : 'NOT_CONNECTED';
      return {
        availableCents,
        pendingCents,
        cashCommissionDueCents,
        currency: 'MXN',
        isBlocked: provider.isBlocked === true || balance?.isBlocked === true,
        cashPolicy: {
          debtLimitCents: -(config.cashDebtLimitCents ?? 50000),
          netBalanceCents,
          cashTripsAllowed: netBalanceCents > -(config.cashDebtLimitCents ?? 50000),
        },
        backupMethod: {
          status: provider.stripeBackupMethodStatus === 'ACTIVE' ? 'ACTIVE' : 'NOT_CONFIGURED',
          brand: provider.stripeBackupMethodBrand ?? null,
          last4: provider.stripeBackupMethodLast4 ?? null,
          expMonth: provider.stripeBackupMethodExpMonth ?? null,
          expYear: provider.stripeBackupMethodExpYear ?? null,
        },
        account: {
          status: accountStatus,
          ...(provider.stripeAccountId ? { accountId: provider.stripeAccountId } : {}),
          chargesEnabled: provider.stripeChargesEnabled === true, payoutsEnabled: provider.stripePayoutsEnabled === true,
          requirements: provider.stripeRequirements ?? null,
          bankLast4: provider.stripeExternalAccountLast4 ?? null, bankName: provider.bankName ?? null,
        },
      };
    },
    async getTripHistory(driverSub, query) {
      if (!config.tables.tripHistory) return { items: [], nextToken: null };
      const names = { '#driverSub': 'driverSub' };
      const values = { ':driverSub': driverSub };
      let key = '#driverSub = :driverSub';
      if (query.fromDate) { key += ' AND orderCreatedAt >= :fromDate'; values[':fromDate'] = query.fromDate; }
      const history = await send(new QueryCommand({
        TableName: config.tables.tripHistory, KeyConditionExpression: key,
        ExpressionAttributeNames: names, ExpressionAttributeValues: values,
        Limit: query.limit, ExclusiveStartKey: decodeToken(query.nextToken), ScanIndexForward: false,
      }));
      const ids = (history.Items ?? []).map(item => item.orderId).filter(Boolean);
      if (!ids.length) return { items: [], nextToken: encodeToken(history.LastEvaluatedKey) };
      const response = await send(new BatchGetCommand({ RequestItems: { [config.tables.order]: { Keys: ids.map(id => ({ id })), ConsistentRead: true } } }));
      const byId = new Map((response.Responses?.[config.tables.order] ?? []).map(order => [order.id, order]));
      return { items: ids.map(id => byId.get(id)).filter(order => order?.carId && order), nextToken: encodeToken(history.LastEvaluatedKey) };
    },
    async getPayouts(driverSub, query) {
      if (!config.tables.payout) return { items: [], nextToken: null };
      const response = config.indexes.payoutProvider
        ? await send(new QueryCommand({
          TableName: config.tables.payout, IndexName: config.indexes.payoutProvider,
          KeyConditionExpression: 'providerUserId = :driverSub', ExpressionAttributeValues: { ':driverSub': driverSub },
          Limit: query.limit, ExclusiveStartKey: decodeToken(query.nextToken), ScanIndexForward: false,
        })).catch(async error => {
          if (!isIndexUnavailable(error)) throw error;
          const items = await scanFor({
            tableName: config.tables.payout,
            filterExpression: 'providerUserId = :driverSub',
            expressionAttributeValues: { ':driverSub': driverSub },
            limit: query.limit,
            maxItems: query.limit,
          });
          return { Items: items, LastEvaluatedKey: undefined };
        })
        : await scanFor({
          tableName: config.tables.payout,
          filterExpression: 'providerUserId = :driverSub',
          expressionAttributeValues: { ':driverSub': driverSub },
          limit: query.limit,
          maxItems: query.limit,
        }).then(items => ({ Items: items, LastEvaluatedKey: undefined }));
      return {
        items: (response.Items ?? []).map(item => ({
          id: item.id, amountCents: item.amountCents, currency: item.currency, status: item.status,
          scheduledAt: item.scheduledAt ?? null, paidAt: item.paidAt ?? null, failureReason: item.failureReason ?? null,
          destinationLast4: item.destinationLast4 ?? null, destinationBankName: item.destinationBankName ?? null,
        })),
        nextToken: encodeToken(response.LastEvaluatedKey),
      };
    },
  };
}
