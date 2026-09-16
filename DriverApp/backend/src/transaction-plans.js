import { createHash } from 'node:crypto';
import { isTerminalStatus } from './state-machine.js';
import { buildCashCommissionBalanceUpdate } from './financial/balance-updates.js';
import { prepareCashCompletion } from './financial/cash-completion.js';
import { readyPaymentChannel } from './push/order-offer.js';

const idempotencyPut = ({ tables, driverSub, idempotencyKey, operation, result, now }) => ({
  Put: {
    TableName: tables.idempotency,
    Item: { scopeKey: `${driverSub}#${idempotencyKey}`, driverSub, operation, result, createdAt: now },
    ConditionExpression: 'attribute_not_exists(scopeKey)',
  },
});

const auditPut = ({ tables, driverSub, operation, orderId, carId, now, details = {} }) => ({
  Put: {
    TableName: tables.audit,
    Item: {
      id: `${now}#${driverSub}#${operation}#${orderId ?? carId}`,
      actorSub: driverSub, actorRole: 'DRIVER', operation, orderId, carId, details, occurredAt: now,
    },
    ConditionExpression: 'attribute_not_exists(#id)',
    ExpressionAttributeNames: { '#id': 'id' },
  },
});

const eventPut = ({ tables, eventId, aggregateId, eventType, payload, now }) => ({
  Put: {
    TableName: tables.eventOutbox,
    Item: { id: eventId, aggregateId, eventType, payload, status: 'PENDING', createdAt: now },
    ConditionExpression: 'attribute_not_exists(#id)', ExpressionAttributeNames: { '#id': 'id' },
  },
});

const displayDriverName = provider => {
  for (const candidate of [provider?.username, provider?.name]) {
    if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
  }
  return 'Conductor';
};

export function buildSOSAlertPlan({ tables, driverSub, provider, car, order, input, now }) {
  const alertId = `sos-${createHash('sha256')
    .update(`${driverSub}:${input.idempotencyKey}`)
    .digest('hex')
    .slice(0, 40)}`;
  const secureAlert = {
    alertId,
    driverSub,
    providerId: provider.id,
    driverName: displayDriverName(provider),
    carId: car.id,
    orderId: order?.id ?? null,
    latitude: input.latitude ?? null,
    longitude: input.longitude ?? null,
    status: 'PENDING',
    createdAt: now,
    updatedAt: now,
  };
  const notification = {
    id: alertId,
    type: 'SOS_ALERT',
    title: 'SOS activo de conductor',
    // AdminNotification is readable through the passenger-owned API-key
    // model today. Keep that shared signal free of identity/location PII; the
    // full alert lives in the backend-owned table below.
    message: `Alerta de seguridad recibida. Referencia: ${alertId}`,
    status: 'PENDING',
    createdAt: now,
    updatedAt: now,
    __typename: 'AdminNotification',
  };
  const result = {
    alertId,
    status: notification.status,
    createdAt: now,
    carId: car.id,
    orderId: order?.id ?? null,
  };
  const transactItems = [
    idempotencyPut({ tables, driverSub, idempotencyKey: input.idempotencyKey, operation: 'CREATE_SOS_ALERT', result, now }),
    {
      ConditionCheck: {
        TableName: tables.provider,
        Key: { id: provider.id },
        ConditionExpression: 'attribute_exists(#id) AND (attribute_not_exists(#userId) OR #userId = :driverSub)',
        ExpressionAttributeNames: { '#id': 'id', '#userId': 'userId' },
        ExpressionAttributeValues: { ':driverSub': driverSub },
      },
    },
    {
      ConditionCheck: {
        TableName: tables.car,
        Key: { id: car.id },
        ConditionExpression: '#userId = :driverSub',
        ExpressionAttributeNames: { '#userId': 'userId' },
        ExpressionAttributeValues: { ':driverSub': driverSub },
      },
    },
  ];
  if (order) {
    transactItems.push({
      ConditionCheck: {
        TableName: tables.order,
        Key: { id: order.id },
        ConditionExpression: '#carId = :carId',
        ExpressionAttributeNames: { '#carId': 'carId' },
        ExpressionAttributeValues: { ':carId': car.id },
      },
    });
  }
  transactItems.push(
    {
      Put: {
        TableName: tables.sosAlert,
        Item: secureAlert,
        ConditionExpression: 'attribute_not_exists(alertId)',
      },
    },
    {
      Put: {
        TableName: tables.adminNotification,
        Item: notification,
        ConditionExpression: 'attribute_not_exists(#id)',
        ExpressionAttributeNames: { '#id': 'id' },
      },
    },
    auditPut({
      tables,
      driverSub,
      operation: 'CREATE_SOS_ALERT',
      orderId: order?.id,
      carId: car.id,
      now,
      details: { alertId, hasLocation: input.latitude !== undefined },
    }),
  );
  return { operation: 'CREATE_SOS_ALERT', result, transactItems };
}

export function buildClaimPlan({ tables, driverSub, provider, car, order, balanceSnapshot, idempotencyKey, now }) {
  const cardPayment = readyPaymentChannel(order) === 'CARD';
  const result = {
    orderId: order.id,
    carId: car.id,
    status: 'ACCEPTED',
    updatedAt: now,
    order: { ...order, status: 'ACCEPTED', carId: car.id, lockedAt: now, updatedAt: now },
    car: { ...car, orderID: order.id, isActive: true, updatedAt: now },
  };
  const projection = { orderId: order.id, carId: car.id, status: 'ACCEPTED', updatedAt: now };
  const eventId = `${driverSub}#${idempotencyKey}#realtime`;
  const snapshotCondition = (canonical, legacy, valueName) => {
    if (Number.isSafeInteger(balanceSnapshot?.[canonical])) {
      return { expression: `#${valueName} = :${valueName}`, value: balanceSnapshot[canonical] };
    }
    if (legacy && Number.isSafeInteger(balanceSnapshot?.[legacy])) {
      return { expression: `(attribute_not_exists(#${valueName}) AND #${valueName}Legacy = :${valueName})`, value: balanceSnapshot[legacy], legacy };
    }
    return { expression: `attribute_not_exists(#${valueName})` };
  };
  const availableSnapshot = snapshotCondition('availableCents', 'saldoTarjetaCents', 'available');
  const reservedSnapshot = snapshotCondition('reservedPayoutCents', null, 'reserved');
  const cashDueSnapshot = snapshotCondition('cashCommissionDueCents', 'comisionEfectivoPendienteCents', 'cashDue');
  const cashBalanceCheck = balanceSnapshot === undefined ? [] : [{
    ConditionCheck: balanceSnapshot
      ? {
        TableName: tables.balance,
        Key: { providerUserId: driverSub },
        ConditionExpression: [
          availableSnapshot.expression,
          reservedSnapshot.expression,
          cashDueSnapshot.expression,
          typeof balanceSnapshot.updatedAt === 'string' ? '#updatedAt = :balanceUpdatedAt' : 'attribute_not_exists(#updatedAt)',
        ].join(' AND '),
        ExpressionAttributeNames: {
          '#available': 'availableCents', '#reserved': 'reservedPayoutCents', '#cashDue': 'cashCommissionDueCents', '#updatedAt': 'updatedAt',
          ...(availableSnapshot.legacy ? { '#availableLegacy': availableSnapshot.legacy } : {}),
          ...(cashDueSnapshot.legacy ? { '#cashDueLegacy': cashDueSnapshot.legacy } : {}),
        },
        ExpressionAttributeValues: {
          ...(availableSnapshot.value !== undefined ? { ':available': availableSnapshot.value } : {}),
          ...(reservedSnapshot.value !== undefined ? { ':reserved': reservedSnapshot.value } : {}),
          ...(cashDueSnapshot.value !== undefined ? { ':cashDue': cashDueSnapshot.value } : {}),
          ...(typeof balanceSnapshot.updatedAt === 'string' ? { ':balanceUpdatedAt': balanceSnapshot.updatedAt } : {}),
        },
      }
      : {
        TableName: tables.balance,
        Key: { providerUserId: driverSub },
        ConditionExpression: 'attribute_not_exists(providerUserId)',
      },
  }];
  return {
    operation: 'CLAIM_TRIP', result,
    transactItems: [
      idempotencyPut({ tables, driverSub, idempotencyKey, operation: 'CLAIM_TRIP', result, now }),
      { ConditionCheck: { TableName: tables.provider, Key: { id: provider.id }, ConditionExpression: '#status = :approved AND (attribute_not_exists(isBlocked) OR attribute_type(isBlocked, :nullType) OR isBlocked = :false) AND stripeAccountStatus = :stripeActive AND stripePayoutsEnabled = :true AND stripeBackupMethodStatus = :backupActive', ExpressionAttributeNames: { '#status': 'status' }, ExpressionAttributeValues: { ':approved': 'APPROVED', ':false': false, ':true': true, ':nullType': 'NULL', ':stripeActive': 'ACTIVE', ':backupActive': 'ACTIVE' } } },
      ...cashBalanceCheck,
      { Update: {
        TableName: tables.order, Key: { id: order.id },
        UpdateExpression: 'SET #status = :accepted, #carId = :carId, #updatedAt = :now, lockedAt = :now',
        ConditionExpression: '#status = :pending AND #paymentProvider = :paymentProvider AND (attribute_not_exists(#carId) OR attribute_type(#carId, :nullType))'
          + (cardPayment ? ' AND #paymentStatus = :paymentStatus AND #paymentIntentId = :paymentIntentId' : ''),
        ExpressionAttributeNames: {
          '#status': 'status', '#carId': 'carId', '#updatedAt': 'updatedAt', '#paymentProvider': 'paymentProvider',
          ...(cardPayment ? { '#paymentStatus': 'paymentStatus', '#paymentIntentId': 'paymentIntentId' } : {}),
        },
        ExpressionAttributeValues: {
          ':accepted': 'ACCEPTED', ':pending': 'PENDING', ':paymentProvider': order.paymentProvider, ':carId': car.id, ':now': now, ':nullType': 'NULL',
          ...(cardPayment ? { ':paymentStatus': order.paymentStatus, ':paymentIntentId': order.paymentIntentId } : {}),
        },
      } },
      { Update: { TableName: tables.car, Key: { id: car.id }, UpdateExpression: 'SET #orderID = :orderId, #updatedAt = :now', ConditionExpression: `#userId = :driverSub AND #isActive = :true AND (attribute_not_exists(#orderID) OR attribute_type(#orderID, :nullType)) AND ${typeof car.updatedAt === 'string' ? '#updatedAt = :expectedUpdatedAt' : '(attribute_not_exists(#updatedAt) OR attribute_type(#updatedAt, :nullType))'}`, ExpressionAttributeNames: { '#orderID': 'orderID', '#isActive': 'isActive', '#updatedAt': 'updatedAt', '#userId': 'userId' }, ExpressionAttributeValues: { ':orderId': order.id, ':true': true, ':driverSub': driverSub, ':now': now, ':nullType': 'NULL', ...(typeof car.updatedAt === 'string' ? { ':expectedUpdatedAt': car.updatedAt } : {}) } } },
      { Put: { TableName: tables.lock, Item: { driverSub, orderId: order.id, carId: car.id, state: 'ACTIVE', acquiredAt: now }, ConditionExpression: 'attribute_not_exists(driverSub) OR #state = :released', ExpressionAttributeNames: { '#state': 'state' }, ExpressionAttributeValues: { ':released': 'RELEASED' } } },
      { Put: { TableName: tables.tripHistory, Item: { driverSub, orderCreatedAt: `${order.createdAt ?? now}#${order.id}`, orderId: order.id, carId: car.id, status: 'ACCEPTED', updatedAt: now } } },
      auditPut({ tables, driverSub, operation: 'CLAIM_TRIP', orderId: order.id, carId: car.id, now }),
      eventPut({ tables, eventId, aggregateId: order.id, eventType: 'TRIP_UPDATED', payload: projection, now }),
      { Put: { TableName: tables.locationOutbox, Item: { id: `${driverSub}#${idempotencyKey}#claim-location`, driverSub, carId: car.id, isAvailable: false, carIsActive: true, orderID: order.id, latitude: car.latitude, longitude: car.longitude, heading: car.heading, occurredAt: now, status: 'PENDING' }, ConditionExpression: 'attribute_not_exists(#id)', ExpressionAttributeNames: { '#id': 'id' } } },
    ],
  };
}

export function buildTransitionPlan({ tables, driverSub, car, order, balanceSnapshot, financiallyEligible = true, toStatus, reason, idempotencyKey, now }) {
  const terminal = isTerminalStatus(toStatus);
  const lifecycleFields = toStatus === 'IN_PROGRESS'
    ? { startedAt: now }
    : toStatus === 'COMPLETED'
      ? { completedAt: now }
      : {};
  const cashCompletion = financiallyEligible && toStatus === 'COMPLETED'
    && String(order.paymentProvider ?? '').trim().toUpperCase() === 'CASH';
  if (cashCompletion && balanceSnapshot === undefined) {
    throw Object.assign(new Error('Cash completion requires a consistent driver balance snapshot'), {
      code: 'FINANCIAL_BALANCE_SNAPSHOT_REQUIRED',
    });
  }
  const cashSettlement = cashCompletion ? prepareCashCompletion(order, now) : null;
  const settledOrder = { ...order, ...cashSettlement?.fields };
  const result = {
    orderId: order.id,
    carId: car.id,
    status: toStatus,
    updatedAt: now,
    order: { ...settledOrder, ...lifecycleFields, status: toStatus, carId: car.id, updatedAt: now },
    car: terminal
      ? { ...car, orderID: null, isActive: false, updatedAt: now }
      : { ...car, orderID: order.id, updatedAt: now },
  };
  const projection = { orderId: order.id, carId: car.id, status: toStatus, updatedAt: now };
  let orderCondition = cashCompletion
    ? ' AND #paymentProvider = :paymentProvider AND #captured = :captured AND #fee = :fee AND #earnings = :earnings AND #currency = :currency AND (attribute_not_exists(#paymentIntentId) OR attribute_type(#paymentIntentId, :nullType))'
    : '';
  const settlementNames = {};
  const settlementValues = {};
  const settlementSet = [];
  const lifecycleNames = {};
  const lifecycleValues = {};
  const lifecycleSet = [];
  for (const field of Object.keys(lifecycleFields)) {
    const alias = `#${field}`;
    const value = `:${field}`;
    lifecycleNames[alias] = field;
    lifecycleValues[value] = now;
    lifecycleSet.push(`${alias} = ${value}`);
  }
  if (cashSettlement?.initialized) {
    orderCondition = ' AND #paymentProvider = :paymentProvider AND #currency = :currency AND (attribute_not_exists(#paymentIntentId) OR attribute_type(#paymentIntentId, :nullType))';
    for (const alias of ['captured', 'fee', 'earnings']) {
      orderCondition += ` AND (attribute_not_exists(#${alias}) OR attribute_type(#${alias}, :nullType))`;
      settlementSet.push(`#${alias} = :${alias}`);
    }
    // Guard every source field and the revision: concurrent fare/payment
    // changes must fail the entire transaction, including the commission.
    const observedFields = ['amountAuthorizedCents', 'paymentStatus', 'paymentCapturedAt', 'updatedAt'];
    if (cashSettlement.source === 'fareTotal') observedFields.push('fareTotal');
    for (const field of observedFields) {
      const alias = `#observed_${field}`;
      settlementNames[alias] = field;
      if (order[field] === undefined || order[field] === null) {
        orderCondition += ` AND (attribute_not_exists(${alias}) OR attribute_type(${alias}, :nullType))`;
      } else {
        const value = `:observed_${field}`;
        settlementValues[value] = order[field];
        orderCondition += ` AND ${alias} = ${value}`;
      }
    }
    settlementSet.push('#observed_paymentStatus = :capturedStatus', '#observed_paymentCapturedAt = :now');
    settlementValues[':capturedStatus'] = 'CAPTURED';
  }
  const transactItems = [
    idempotencyPut({ tables, driverSub, idempotencyKey, operation: 'TRANSITION_TRIP', result, now }),
    {
      Update: {
        TableName: tables.order,
        Key: { id: order.id },
        UpdateExpression: `SET #status = :toStatus, #updatedAt = :now${terminal ? '' : ', #carId = :carId'}${lifecycleSet.length ? `, ${lifecycleSet.join(', ')}` : ''}${settlementSet.length ? `, ${settlementSet.join(', ')}` : ''}`,
        ConditionExpression: `#status = :fromStatus AND #carId = :carId${orderCondition}`,
        ExpressionAttributeNames: {
          '#status': 'status', '#updatedAt': 'updatedAt', '#carId': 'carId',
          ...lifecycleNames,
          ...(cashCompletion ? {
            '#paymentProvider': 'paymentProvider', '#captured': 'amountCapturedCents',
            '#fee': 'platformFeeAmountCents', '#earnings': 'providerEarningsAmountCents',
            '#currency': 'currency', '#paymentIntentId': 'paymentIntentId',
          } : {}),
          ...settlementNames,
        },
        ExpressionAttributeValues: {
          ':toStatus': toStatus, ':fromStatus': order.status, ':carId': car.id, ':now': now,
          ...(cashCompletion ? {
            ':paymentProvider': order.paymentProvider, ':captured': settledOrder.amountCapturedCents,
            ':fee': settledOrder.platformFeeAmountCents, ':earnings': settledOrder.providerEarningsAmountCents,
            ':currency': order.currency, ':nullType': 'NULL',
          } : {}),
          ...lifecycleValues,
          ...settlementValues,
        },
      },
    },
    { Update: { TableName: tables.tripHistory, Key: { driverSub, orderCreatedAt: `${order.createdAt ?? order.lockedAt}#${order.id}` }, UpdateExpression: 'SET #status = :toStatus, #updatedAt = :now', ExpressionAttributeNames: { '#status': 'status', '#updatedAt': 'updatedAt' }, ExpressionAttributeValues: { ':toStatus': toStatus, ':now': now } } },
    auditPut({ tables, driverSub, operation: `TRANSITION_${toStatus}`, orderId: order.id, carId: car.id, now, details: reason ? { reason } : {} }),
    eventPut({ tables, eventId: `${driverSub}#${idempotencyKey}#realtime`, aggregateId: order.id, eventType: 'TRIP_UPDATED', payload: projection, now }),
  ];
  if (terminal) {
    transactItems.splice(2, 0,
      { Update: { TableName: tables.car, Key: { id: car.id }, UpdateExpression: 'SET #orderID = :null, #isActive = :false, #updatedAt = :now', ConditionExpression: `#userId = :driverSub AND #orderID = :orderId AND ${typeof car.updatedAt === 'string' ? '#updatedAt = :expectedUpdatedAt' : '(attribute_not_exists(#updatedAt) OR attribute_type(#updatedAt, :nullType))'}`, ExpressionAttributeNames: { '#orderID': 'orderID', '#isActive': 'isActive', '#updatedAt': 'updatedAt', '#userId': 'userId' }, ExpressionAttributeValues: { ':driverSub': driverSub, ':orderId': order.id, ':null': null, ':false': false, ':now': now, ...(typeof car.updatedAt === 'string' ? { ':expectedUpdatedAt': car.updatedAt } : { ':nullType': 'NULL' }) } } },
      { Delete: { TableName: tables.lock, Key: { driverSub }, ConditionExpression: 'orderId = :orderId', ExpressionAttributeValues: { ':orderId': order.id } } },
    );
    transactItems.push({
      Put: {
        TableName: tables.locationOutbox,
        Item: { id: `${driverSub}#${idempotencyKey}#terminal-location`, driverSub, carId: car.id, isAvailable: false, carIsActive: false, orderID: null, latitude: car.latitude, longitude: car.longitude, heading: car.heading, occurredAt: now, status: 'PENDING' },
        ConditionExpression: 'attribute_not_exists(#id)',
        ExpressionAttributeNames: { '#id': 'id' },
      },
    });
  }
  if (cashCompletion) {
    const projectionId = `CASH#${order.id}`;
    const feeCents = settledOrder.platformFeeAmountCents;
    transactItems.push(
      {
        Put: {
          TableName: tables.balanceMovement,
          Item: {
            id: projectionId,
            providerUserId: driverSub,
            orderId: order.id,
            paymentIntentId: null,
            type: 'CASH_COMMISSION',
            direction: 'DEBIT',
            amountCents: feeCents,
            grossAmountCents: settledOrder.amountCapturedCents,
            platformFeeAmountCents: feeCents,
            providerEarningsAmountCents: settledOrder.providerEarningsAmountCents,
            currency: order.currency,
            occurredAt: now,
            occurredAtKey: `${now}#${projectionId}`,
            sourceOrderUpdatedAt: now,
            createdAt: now,
          },
          ConditionExpression: 'attribute_not_exists(#id)',
          ExpressionAttributeNames: { '#id': 'id' },
        },
      },
      {
        Update: {
          ...buildCashCommissionBalanceUpdate({
            tables, driverSub, balanceSnapshot, amountCents: feeCents,
            currency: order.currency, now,
          }),
        },
      },
      {
        Put: {
          TableName: tables.audit,
          Item: {
            id: `FINANCIAL#${projectionId}`,
            actorRole: 'SYSTEM',
            operation: 'CASH_COMMISSION',
            orderId: order.id,
            carId: car.id,
            driverSub,
            paymentIntentId: null,
            amountCents: feeCents,
            currency: order.currency,
            occurredAt: now,
          },
          ConditionExpression: 'attribute_not_exists(#id)',
          ExpressionAttributeNames: { '#id': 'id' },
        },
      },
    );
  }
  return { operation: 'TRANSITION_TRIP', result, transactItems };
}

export function buildDeclinePlan({ tables, driverSub, orderId, carId, idempotencyKey, now, ttl }) {
  const result = { orderId, declined: true, cooldownUntil: new Date(ttl * 1000).toISOString() };
  return {
    operation: 'DECLINE_OFFER', result,
    transactItems: [
      idempotencyPut({ tables, driverSub, idempotencyKey, operation: 'DECLINE_OFFER', result, now }),
      { Put: { TableName: tables.offerDecline, Item: { driverSub, orderId, carId, declinedAt: now, ttl } } },
      auditPut({ tables, driverSub, operation: 'DECLINE_OFFER', orderId, carId, now }),
    ],
  };
}

export function buildDriverProfilePlan({ tables, driverSub, input, idempotencyKey, now }) {
  const profile = {
    driverSub,
    userId: driverSub,
    phone: input.phone,
    firstName: input.firstName,
    lastName: input.lastName,
    city: input.city,
    curp: input.curp,
    ...(input.financialProfile ? { financialProfile: input.financialProfile } : {}),
    ...(input.stripeAgreementAcceptance ? { stripeAgreementAcceptance: input.stripeAgreementAcceptance } : {}),
    vehicleBrand: input.vehicleBrand,
    vehicleModel: input.vehicleModel,
    vehicleYear: input.vehicleYear,
    vehiclePlate: input.vehiclePlate,
    vehicleTier: input.vehicleTier,
    licenseNumberText: input.licenseNumberText,
    autoColor: input.autoColor,
    documents: input.documents,
    createdAt: input.createdAt,
    updatedAt: now,
  };
  const { stripeAgreementAcceptance, driverSub: storedSub, ...publicProfile } = profile;
  const result = { profile: publicProfile };
  return {
    operation: 'UPSERT_DRIVER_PROFILE',
    result,
    transactItems: [
      idempotencyPut({ tables, driverSub, idempotencyKey, operation: 'UPSERT_DRIVER_PROFILE', result, now }),
      {
        Put: {
          TableName: tables.profile,
          Item: profile,
          ConditionExpression: 'attribute_not_exists(driverSub) OR #userId = :driverSub',
          ExpressionAttributeNames: { '#userId': 'userId' },
          ExpressionAttributeValues: { ':driverSub': driverSub },
        },
      },
      auditPut({
        tables,
        driverSub,
        operation: 'UPSERT_DRIVER_PROFILE',
        carId: 'PROFILE',
        now,
        details: { fieldsUpdated: Object.keys(profile).filter(field => !['driverSub', 'userId', 'curp', 'documents'].includes(field)) },
      }),
    ],
  };
}

export function buildDriverCarProvisionPlan({ tables, driverSub, provider, vehicleTier, latitude, longitude, idempotencyKey, now }) {
  const car = {
    id: driverSub,
    userId: driverSub,
    type: vehicleTier,
    isActive: false,
    ...(latitude !== undefined ? { latitude, longitude } : {}),
    createdAt: now,
    updatedAt: now,
  };
  const result = { car, carId: car.id, created: true, updatedAt: now };
  return {
    operation: 'PROVISION_DRIVER_CAR',
    result,
    transactItems: [
      idempotencyPut({ tables, driverSub, idempotencyKey, operation: 'PROVISION_DRIVER_CAR', result, now }),
      {
        ConditionCheck: {
          TableName: tables.provider,
          Key: { id: provider.id },
          ConditionExpression: '#status = :approved AND (attribute_not_exists(isBlocked) OR isBlocked = :false)',
          ExpressionAttributeNames: { '#status': 'status' },
          ExpressionAttributeValues: { ':approved': 'APPROVED', ':false': false },
        },
      },
      {
        Put: {
          TableName: tables.car,
          Item: car,
          ConditionExpression: 'attribute_not_exists(#id)',
          ExpressionAttributeNames: { '#id': 'id' },
        },
      },
      auditPut({ tables, driverSub, operation: 'PROVISION_DRIVER_CAR', carId: car.id, now }),
    ],
  };
}

export function buildDriverOnboardingPlan({ tables, driverSub, existingProvider, profile, email, idempotencyKey, now }) {
  const providerId = existingProvider?.id ?? driverSub;
  const status = existingProvider?.status === 'APPROVED' ? 'APPROVED' : 'PENDING_APPROVAL';
  const username = `${profile.firstName} ${profile.lastName}`.trim() || 'Conductor';
  const result = { providerId, status, userId: driverSub, updatedAt: now };
  const userUpdate = {
    Update: {
      TableName: tables.user,
      Key: { id: driverSub },
      UpdateExpression: 'SET username = :username, email = :email, #updatedAt = :now, #createdAt = if_not_exists(#createdAt, :now), #typename = if_not_exists(#typename, :userType)',
      ConditionExpression: 'attribute_not_exists(#id) OR #id = :driverSub',
      ExpressionAttributeNames: { '#id': 'id', '#createdAt': 'createdAt', '#updatedAt': 'updatedAt', '#typename': '__typename' },
      ExpressionAttributeValues: { ':driverSub': driverSub, ':username': username, ':email': email, ':now': now, ':userType': 'User' },
    },
  };
  const providerWrite = existingProvider
    ? {
      Update: {
        TableName: tables.provider,
        Key: { id: providerId },
        UpdateExpression: 'SET email = :email, username = :username, #status = :nextStatus, statusIndex = :nextStatus, vehicleTier = :vehicleTier, vehicleModel = :vehicleModel, vehiclePlate = :vehiclePlate, profilePhotoUri = :profilePhotoUri, #updatedAt = :now',
        ConditionExpression: '#userId = :driverSub AND #status = :expectedStatus',
        ExpressionAttributeNames: { '#userId': 'userId', '#status': 'status', '#updatedAt': 'updatedAt' },
        ExpressionAttributeValues: {
          ':driverSub': driverSub,
          ':expectedStatus': existingProvider.status,
          ':nextStatus': status,
          ':email': email,
          ':username': username,
          ':vehicleTier': profile.vehicleTier,
          ':vehicleModel': profile.vehicleModel ?? null,
          ':vehiclePlate': profile.vehiclePlate ?? null,
          ':profilePhotoUri': profile.documents?.profilePhotoUri ?? null,
          ':now': now,
        },
      },
    }
    : {
      Put: {
        TableName: tables.provider,
        Item: {
          id: providerId,
          email,
          username,
          status,
          statusIndex: status,
          userId: driverSub,
          vehicleTier: profile.vehicleTier,
          vehicleModel: profile.vehicleModel ?? null,
          vehiclePlate: profile.vehiclePlate ?? null,
          profilePhotoUri: profile.documents?.profilePhotoUri ?? null,
          createdAt: now,
          updatedAt: now,
          __typename: 'Provider',
        },
        ConditionExpression: 'attribute_not_exists(#id)',
        ExpressionAttributeNames: { '#id': 'id' },
      },
    };
  const transactItems = [
    idempotencyPut({ tables, driverSub, idempotencyKey, operation: 'COMPLETE_DRIVER_ONBOARDING', result, now }),
    userUpdate,
    providerWrite,
    auditPut({ tables, driverSub, operation: 'COMPLETE_DRIVER_ONBOARDING', carId: 'PROFILE', now, details: { providerId, status } }),
  ];
  if (status === 'PENDING_APPROVAL') {
    const notificationId = `driver-review-${createHash('sha256').update(`${driverSub}:${profile.createdAt}`).digest('hex').slice(0, 40)}`;
    transactItems.push({
      Put: {
        TableName: tables.adminNotification,
        Item: {
          id: notificationId,
          type: 'PROVIDER_REVIEW_REQUIRED',
          title: 'Nuevo proveedor pendiente',
          message: 'Existe una solicitud de proveedor pendiente de revision.',
          status: 'PENDING',
          createdAt: now,
          updatedAt: now,
          __typename: 'AdminNotification',
        },
        ConditionExpression: 'attribute_not_exists(#id)',
        ExpressionAttributeNames: { '#id': 'id' },
      },
    });
  }
  return { operation: 'COMPLETE_DRIVER_ONBOARDING', result, transactItems };
}

export function buildRuntimePlan({ tables, driverSub, car, input, operation, idempotencyKey, now }) {
  const hasLocation = input.latitude !== undefined;
  const isAvailable = operation === 'UPDATE_AVAILABILITY' ? input.isAvailable : car.isActive && !car.orderID;
  const updatedCar = {
    ...car,
    ...(operation === 'UPDATE_AVAILABILITY' ? { isActive: input.isAvailable } : {}),
    ...(hasLocation ? {
      latitude: input.latitude,
      longitude: input.longitude,
      ...(input.heading !== undefined ? { heading: input.heading } : {}),
    } : {}),
    updatedAt: now,
  };
  const shouldProjectLocation = hasLocation || operation === 'UPDATE_AVAILABILITY';
  const result = {
    carId: car.id, isAvailable, updatedAt: now,
    locationProjection: shouldProjectLocation ? 'PENDING' : 'NOT_REQUESTED',
    car: updatedCar,
  };
  const carSet = ['#updatedAt = :now'];
  const values = { ':now': now, ':driverSub': driverSub, ':expectedIsActive': car.isActive };
  if (!car.orderID || typeof car.updatedAt !== 'string') values[':nullType'] = 'NULL';
  const names = {
    '#updatedAt': 'updatedAt',
    '#userId': 'userId',
    '#isActive': 'isActive',
    '#orderID': 'orderID',
  };
  const stateConditions = [
    '#userId = :driverSub',
    '#isActive = :expectedIsActive',
    car.orderID
      ? '#orderID = :expectedOrderID'
      : '(attribute_not_exists(#orderID) OR attribute_type(#orderID, :nullType))',
    typeof car.updatedAt === 'string'
      ? '#updatedAt = :expectedUpdatedAt'
      : '(attribute_not_exists(#updatedAt) OR attribute_type(#updatedAt, :nullType))',
  ];
  if (car.orderID) values[':expectedOrderID'] = car.orderID;
  if (typeof car.updatedAt === 'string') values[':expectedUpdatedAt'] = car.updatedAt;
  if (operation === 'UPDATE_AVAILABILITY') { carSet.push('#isActive = :isActive'); values[':isActive'] = input.isAvailable; }
  if (hasLocation) {
    carSet.push('latitude = :lat', 'longitude = :lng'); values[':lat'] = input.latitude; values[':lng'] = input.longitude;
    if (input.heading !== undefined) { carSet.push('heading = :heading'); values[':heading'] = input.heading; }
  }
  const transactItems = [
    idempotencyPut({ tables, driverSub, idempotencyKey, operation, result, now }),
    { Update: { TableName: tables.car, Key: { id: car.id }, UpdateExpression: `SET ${carSet.join(', ')}`, ConditionExpression: stateConditions.join(' AND '), ExpressionAttributeNames: names, ExpressionAttributeValues: values } },
    { Put: { TableName: tables.runtime, Item: { driverSub, carId: car.id, isAvailable, latitude: input.latitude, longitude: input.longitude, heading: input.heading, accuracy: input.accuracy, deviceTimestamp: input.timestamp, lastSeenAt: now } } },
    auditPut({ tables, driverSub, operation, carId: car.id, now }),
  ];
  if (shouldProjectLocation) {
    transactItems.push({ Put: { TableName: tables.locationOutbox, Item: { id: `${driverSub}#${idempotencyKey}#location`, driverSub, carId: car.id, isAvailable, carIsActive: updatedCar.isActive, orderID: updatedCar.orderID ?? null, latitude: updatedCar.latitude, longitude: updatedCar.longitude, heading: updatedCar.heading, accuracy: input.accuracy, occurredAt: now, status: 'PENDING' }, ConditionExpression: 'attribute_not_exists(#id)', ExpressionAttributeNames: { '#id': 'id' } } });
  }
  return { operation, result, transactItems };
}

export function buildPassengerFeedbackPlan({ tables, driverSub, car, order, input, now }) {
  const result = { orderId: order.id, rating: input.rating, comment: input.comment ?? null, reviewedAt: now };
  return {
    operation: 'PASSENGER_FEEDBACK', result,
    transactItems: [
      idempotencyPut({ tables, driverSub, idempotencyKey: input.idempotencyKey, operation: 'PASSENGER_FEEDBACK', result, now }),
      { Update: { TableName: tables.order, Key: { id: order.id }, UpdateExpression: 'SET passengerRating = :rating, passengerComment = :comment, passengerReviewedAt = :now, #updatedAt = :now', ConditionExpression: '#status = :completed AND #carId = :carId AND (attribute_not_exists(passengerReviewedAt) OR attribute_type(passengerReviewedAt, :nullType))', ExpressionAttributeNames: { '#status': 'status', '#carId': 'carId', '#updatedAt': 'updatedAt' }, ExpressionAttributeValues: { ':rating': input.rating, ':comment': input.comment ?? null, ':now': now, ':completed': 'COMPLETED', ':carId': car.id, ':nullType': 'NULL' } } },
      auditPut({ tables, driverSub, operation: 'PASSENGER_FEEDBACK', orderId: order.id, carId: car.id, now, details: { rating: input.rating } }),
    ],
  };
}
