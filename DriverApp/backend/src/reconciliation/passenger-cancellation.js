import { conflict } from '../errors.js';

const ACTIVE = new Set(['ACCEPTED', 'ARRIVED', 'IN_PROGRESS']);
const stringAttribute = value => {
  if (typeof value === 'string') return value.trim() || null;
  if (value && typeof value === 'object' && typeof value.S === 'string') return value.S.trim() || null;
  return null;
};

const cancellationFromValues = ({ orderId, carId, createdAt, updatedAt, source, sourceEventId }) => {
  if (!orderId || !carId || !Number.isFinite(Date.parse(createdAt ?? '')) || !Number.isFinite(Date.parse(updatedAt ?? ''))) return null;
  return {
    orderId,
    carId,
    createdAt,
    updatedAt,
    source,
    sourceEventId,
    reconciliationId: `${orderId}#${updatedAt}`,
  };
};

export function parsePassengerCancellationRecord(record) {
  if (record?.eventName !== 'MODIFY' || !record.dynamodb?.OldImage || !record.dynamodb?.NewImage) return null;
  const before = record.dynamodb.OldImage;
  const after = record.dynamodb.NewImage;
  const previousStatus = stringAttribute(before.status);
  const nextStatus = stringAttribute(after.status);
  const previousCarId = stringAttribute(before.carId);
  const nextCarId = stringAttribute(after.carId);
  if (!ACTIVE.has(previousStatus) || nextStatus !== 'CANCELLED' || !previousCarId || previousCarId !== nextCarId) return null;
  return cancellationFromValues({
    orderId: stringAttribute(after.id),
    carId: nextCarId,
    createdAt: stringAttribute(after.createdAt) ?? stringAttribute(before.createdAt),
    updatedAt: stringAttribute(after.updatedAt),
    source: 'ORDER_STREAM',
    sourceEventId: String(record.eventID ?? record.dynamodb.SequenceNumber ?? 'unknown'),
  });
}

export function cancellationFromOrder(order) {
  if (order?.status !== 'CANCELLED') return null;
  return cancellationFromValues({
    orderId: typeof order.id === 'string' ? order.id : null,
    carId: typeof order.carId === 'string' ? order.carId : null,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    source: 'SCHEDULED_SWEEP',
    sourceEventId: `sweep:${order.id ?? 'unknown'}:${order.updatedAt ?? 'unknown'}`,
  });
}

export function buildPassengerCancellationPlan({ tables, cancellation, driverSub, car, releaseCar, deleteLock, lockAlreadyReleased = false, now }) {
  const result = {
    orderId: cancellation.orderId,
    carId: cancellation.carId,
    status: 'CANCELLED',
    releasedCar: releaseCar,
    releasedLock: deleteLock,
    reconciledAt: now,
  };
  const transactItems = [
    {
      Put: {
        TableName: tables.idempotency,
        Item: {
          scopeKey: `SYSTEM#${cancellation.reconciliationId}`,
          operation: 'RECONCILE_PASSENGER_CANCELLATION',
          result,
          createdAt: now,
        },
        ConditionExpression: 'attribute_not_exists(scopeKey)',
      },
    },
    {
      ConditionCheck: {
        TableName: tables.order,
        Key: { id: cancellation.orderId },
        ConditionExpression: '#status = :cancelled AND #carId = :carId AND #updatedAt = :cancelledAt',
        ExpressionAttributeNames: { '#status': 'status', '#carId': 'carId', '#updatedAt': 'updatedAt' },
        ExpressionAttributeValues: { ':cancelled': 'CANCELLED', ':carId': cancellation.carId, ':cancelledAt': cancellation.updatedAt },
      },
    },
  ];

  if (releaseCar) {
    transactItems.push({
      Update: {
        TableName: tables.car,
        Key: { id: cancellation.carId },
        UpdateExpression: 'SET #orderID = :null, #isActive = :false, #updatedAt = :now',
        ConditionExpression: '#userId = :driverSub AND #orderID = :orderId',
        ExpressionAttributeNames: { '#orderID': 'orderID', '#isActive': 'isActive', '#updatedAt': 'updatedAt', '#userId': 'userId' },
        ExpressionAttributeValues: { ':driverSub': driverSub, ':orderId': cancellation.orderId, ':null': null, ':false': false, ':now': now },
      },
    });
  } else {
    transactItems.push({
      ConditionCheck: {
        TableName: tables.car,
        Key: { id: cancellation.carId },
        ConditionExpression: '#userId = :driverSub AND (attribute_not_exists(#orderID) OR attribute_type(#orderID, :nullType))',
        ExpressionAttributeNames: { '#userId': 'userId', '#orderID': 'orderID' },
        ExpressionAttributeValues: { ':driverSub': driverSub, ':nullType': 'NULL' },
      },
    });
  }

  if (deleteLock) {
    transactItems.push({
      Delete: {
        TableName: tables.lock,
        Key: { driverSub },
        ConditionExpression: 'orderId = :orderId AND carId = :carId',
        ExpressionAttributeValues: { ':orderId': cancellation.orderId, ':carId': cancellation.carId },
      },
    });
  } else if (lockAlreadyReleased) {
    transactItems.push({
      ConditionCheck: {
        TableName: tables.lock,
        Key: { driverSub },
        ConditionExpression: '#state = :released AND orderId = :orderId AND carId = :carId',
        ExpressionAttributeNames: { '#state': 'state' },
        ExpressionAttributeValues: { ':released': 'RELEASED', ':orderId': cancellation.orderId, ':carId': cancellation.carId },
      },
    });
  } else {
    transactItems.push({
      ConditionCheck: {
        TableName: tables.lock,
        Key: { driverSub },
        ConditionExpression: 'attribute_not_exists(driverSub)',
      },
    });
  }

  transactItems.push(
    {
      Update: {
        TableName: tables.tripHistory,
        Key: { driverSub, orderCreatedAt: `${cancellation.createdAt}#${cancellation.orderId}` },
        UpdateExpression: 'SET orderId = :orderId, carId = :carId, #status = :cancelled, #updatedAt = :now',
        ExpressionAttributeNames: { '#status': 'status', '#updatedAt': 'updatedAt' },
        ExpressionAttributeValues: { ':orderId': cancellation.orderId, ':carId': cancellation.carId, ':cancelled': 'CANCELLED', ':now': now },
      },
    },
    {
      Put: {
        TableName: tables.audit,
        Item: {
          id: `PASSENGER_CANCEL#${cancellation.reconciliationId}`,
          actorRole: 'SYSTEM',
          operation: 'RECONCILE_PASSENGER_CANCELLATION',
          orderId: cancellation.orderId,
          carId: cancellation.carId,
          driverSub,
          source: cancellation.source,
          sourceEventId: cancellation.sourceEventId,
          occurredAt: now,
        },
        ConditionExpression: 'attribute_not_exists(#id)',
        ExpressionAttributeNames: { '#id': 'id' },
      },
    },
    ...(releaseCar ? [{
      Put: {
        TableName: tables.locationOutbox,
        Item: {
          id: `PASSENGER_CANCEL#${cancellation.reconciliationId}`,
          driverSub,
          carId: cancellation.carId,
          isAvailable: false,
          carIsActive: false,
          orderID: null,
          latitude: car?.latitude,
          longitude: car?.longitude,
          heading: car?.heading,
          occurredAt: now,
          status: 'PENDING',
        },
        ConditionExpression: 'attribute_not_exists(#id)',
        ExpressionAttributeNames: { '#id': 'id' },
      },
    }] : []),
  );
  return { operation: 'RECONCILE_PASSENGER_CANCELLATION', result, transactItems };
}

const lockMatches = (lock, cancellation) => lock?.orderId === cancellation.orderId && lock?.carId === cancellation.carId;
const orderStillMatches = (order, cancellation) => order?.status === 'CANCELLED'
  && order.carId === cancellation.carId
  && order.updatedAt === cancellation.updatedAt;

const nextTimestamp = (clock, ...observed) => {
  let nextMs = clock().getTime();
  for (const value of observed) {
    const parsed = typeof value === 'string' ? Date.parse(value) : Number.NaN;
    if (Number.isFinite(parsed) && nextMs <= parsed) nextMs = parsed + 1;
  }
  return new Date(nextMs).toISOString();
};

export class PassengerCancellationReconciler {
  constructor({ repository, tables, clock = () => new Date() }) {
    this.repository = repository;
    this.tables = tables;
    this.clock = clock;
  }

  async reconcile(cancellation) {
    const replay = await this.repository.getIdempotency('SYSTEM', cancellation.reconciliationId);
    if (replay?.operation === 'RECONCILE_PASSENGER_CANCELLATION') return { ...replay.result, replayed: true };

    const order = await this.repository.getOrder(cancellation.orderId);
    if (!orderStillMatches(order, cancellation)) return { stale: true, replayed: false, orderId: cancellation.orderId };
    const car = await this.repository.getCar(cancellation.carId);
    if (!car?.userId) throw conflict('CANCELLATION_CAR_MISSING', 'Cancelled trip vehicle could not be resolved');
    const driverSub = car.userId;
    const lock = await this.repository.getDriverLock(driverSub);
    const releaseCar = car.orderID === cancellation.orderId;
    const carReleased = car.orderID === null || car.orderID === undefined;
    const lockAlreadyReleased = lockMatches(lock, cancellation) && lock.state === 'RELEASED';
    const deleteLock = lockMatches(lock, cancellation) && !lockAlreadyReleased;
    const lockReleased = lock === null || lock === undefined || lockAlreadyReleased;
    if ((!releaseCar && !carReleased) || (!deleteLock && !lockReleased)) {
      return { stale: true, replayed: false, orderId: cancellation.orderId };
    }
    // Availability may already belong to a newer shift. Once both assignment
    // references are released, this cancellation has no authority to stop it.
    // Partial releases below only change references that still match this trip.
    if (carReleased && lockReleased) {
      return {
        orderId: cancellation.orderId,
        carId: cancellation.carId,
        status: 'CANCELLED',
        alreadyReleased: true,
        replayed: false,
      };
    }

    const plan = buildPassengerCancellationPlan({
      tables: this.tables,
      cancellation,
      driverSub,
      car,
      releaseCar,
      deleteLock,
      lockAlreadyReleased,
      now: nextTimestamp(this.clock, car.updatedAt, order.updatedAt),
    });
    try {
      await this.repository.executeTransaction(plan);
      return { ...plan.result, replayed: false };
    } catch (error) {
      if (error?.code !== 'TRANSACTION_CONFLICT') throw error;
      const afterConflict = await this.repository.getIdempotency('SYSTEM', cancellation.reconciliationId);
      if (afterConflict?.operation === 'RECONCILE_PASSENGER_CANCELLATION') return { ...afterConflict.result, replayed: true };
      const [latestOrder, latestCar, latestLock] = await Promise.all([
        this.repository.getOrder(cancellation.orderId),
        this.repository.getCar(cancellation.carId),
        this.repository.getDriverLock(driverSub),
      ]);
      const latestLockReleased = !latestLock || (lockMatches(latestLock, cancellation) && latestLock.state === 'RELEASED');
      if (orderStillMatches(latestOrder, cancellation)
        && (latestCar?.orderID === null || latestCar?.orderID === undefined)
        && latestLockReleased) {
        return {
          orderId: cancellation.orderId,
          carId: cancellation.carId,
          status: 'CANCELLED',
          alreadyReleased: true,
          replayed: false,
        };
      }
      if (!orderStillMatches(latestOrder, cancellation)
        || (latestCar?.orderID && latestCar.orderID !== cancellation.orderId)
        || latestLock && !lockMatches(latestLock, cancellation)) {
        return { stale: true, replayed: false, orderId: cancellation.orderId };
      }
      throw conflict('CANCELLATION_RECONCILIATION_CONFLICT', 'Cancellation reconciliation could not commit safely');
    }
  }
}
