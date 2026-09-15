import { normalizeServiceType } from '../push/order-offer.js';

let documentSdkPromise;
const loadDocumentSdk = () => documentSdkPromise ??= Promise.all([
  import('@aws-sdk/client-dynamodb'),
  import('@aws-sdk/lib-dynamodb'),
]).then(([clientSdk, documentSdk]) => ({ ...clientSdk, ...documentSdk }));

export async function createDynamoPushTargetRepository(config, repository, injectedClient, injectedSdk) {
  const { DynamoDBClient, DynamoDBDocumentClient, ScanCommand } = injectedSdk ?? await loadDocumentSdk();
  const client = injectedClient ?? DynamoDBDocumentClient.from(new DynamoDBClient({ region: config.region }), {
    marshallOptions: { removeUndefinedValues: true },
  });

  const listAvailableRuntime = async () => {
    const items = [];
    let exclusiveStartKey;
    for (let page = 0; page < 10 && items.length < 500; page += 1) {
      const response = await client.send(new ScanCommand({
        TableName: config.tables.runtime,
        FilterExpression: '#available = :true AND attribute_exists(#carId)',
        ExpressionAttributeNames: { '#available': 'isAvailable', '#carId': 'carId' },
        ExpressionAttributeValues: { ':true': true },
        Limit: 100,
        ...(exclusiveStartKey ? { ExclusiveStartKey: exclusiveStartKey } : {}),
      }));
      items.push(...(response.Items ?? []));
      exclusiveStartKey = response.LastEvaluatedKey;
      if (!exclusiveStartKey) break;
    }
    return items.slice(0, 500);
  };

  return {
    async listEligiblePushTargets(orderType, paymentProvider) {
      const canonicalType = normalizeServiceType(orderType);
      if (!canonicalType) return [];
      const runtimes = (await listAvailableRuntime()).filter(runtime =>
        runtime?.isAvailable === true
        && typeof runtime.driverSub === 'string'
        && typeof runtime.carId === 'string',
      );
      const targets = [];
      const seenTokens = new Set();

      // Resolve in small groups to avoid a notification burst turning into a
      // DynamoDB read burst. Provider and session are always driver-sub scoped.
      for (let offset = 0; offset < runtimes.length; offset += 25) {
        const group = runtimes.slice(offset, offset + 25);
        const resolved = await Promise.all(group.map(async runtime => {
          const [car, provider, session, balance] = await Promise.all([
            repository.getCar(runtime.carId),
            repository.getProvider(runtime.driverSub),
            repository.getDriverSession(runtime.driverSub),
            repository.getDriverBalance(runtime.driverSub),
          ]);
          return { runtime, car, provider, session, balance };
        }));

        for (const { runtime, car, provider, session, balance } of resolved) {
          const fcmToken = typeof session?.fcmToken === 'string' ? session.fcmToken.trim() : '';
          const eligible = car?.userId === runtime.driverSub
            && car.isActive === true
            && !car.orderID
            && normalizeServiceType(car.type) === canonicalType
            && provider?.status === 'APPROVED'
            && provider.isBlocked !== true
            && (!paymentProvider || (
              provider.stripeAccountStatus === 'ACTIVE'
              && provider.stripePayoutsEnabled === true
              && provider.stripeBackupMethodStatus === 'ACTIVE'
            ))
            && (paymentProvider !== 'CASH' || (
              (balance?.availableCents ?? balance?.saldoTarjetaCents ?? 0)
              + (balance?.reservedPayoutCents ?? 0)
              - (balance?.cashCommissionDueCents ?? balance?.comisionEfectivoPendienteCents ?? 0)
              > -(config.cashDebtLimitCents ?? 50000)
            ))
            && typeof session?.sessionId === 'string'
            && typeof session?.sessionTokenHash === 'string'
            && Boolean(fcmToken);
          if (!eligible || seenTokens.has(fcmToken)) continue;
          seenTokens.add(fcmToken);
          targets.push({ driverSub: runtime.driverSub, carId: car.id, fcmToken, latitude: car.latitude, longitude: car.longitude });
        }
      }
      return targets;
    },
  };
}
