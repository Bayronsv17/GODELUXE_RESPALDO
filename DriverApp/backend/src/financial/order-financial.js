import { createHash } from 'node:crypto';
import { buildAvailableBalanceUpdate, buildCashCommissionBalanceUpdate } from './balance-updates.js';
import { isFinancialOrderEligible } from './cutover.js';

const MAX_AMOUNT_CENTS = 100_000_000;

export class FinancialProjectionError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'FinancialProjectionError';
    this.code = code;
  }
}

const stringAttribute = value => {
  if (typeof value === 'string') return value.trim() || null;
  if (value && typeof value === 'object' && typeof value.S === 'string') return value.S.trim() || null;
  return null;
};
const integerAttribute = value => {
  const raw = typeof value === 'number' ? value : value && typeof value === 'object' && typeof value.N === 'string' ? Number(value.N) : null;
  return Number.isSafeInteger(raw) ? raw : null;
};
const booleanAttribute = value => typeof value === 'boolean'
  ? value
  : value && typeof value === 'object' && typeof value.BOOL === 'boolean' ? value.BOOL : null;
const hasAttribute = (image, name) => image?.[name] !== undefined && image?.[name]?.NULL !== true && image?.[name] !== null;

const CARD_POSITION_STATUSES = new Set([
  'CAPTURED',
  'REFUNDED',
  'PARTIALLY_REFUNDED',
  'DISPUTE_OPEN',
  'DISPUTE_UNDER_REVIEW',
  'DISPUTE_WON',
  'DISPUTE_LOST',
]);

const validateAmounts = (image, classification) => {
  const names = ['amountCapturedCents', 'platformFeeAmountCents', 'providerEarningsAmountCents'];
  if (names.some(name => !hasAttribute(image, name))) return null;
  const [amountCapturedCents, platformFeeAmountCents, providerEarningsAmountCents] = names.map(name => integerAttribute(image[name]));
  const amounts = [amountCapturedCents, platformFeeAmountCents, providerEarningsAmountCents];
  if (amounts.some(value => value === null)
    || amountCapturedCents <= 0
    || platformFeeAmountCents < 0
    || providerEarningsAmountCents < 0
    || amounts.some(value => value > MAX_AMOUNT_CENTS)
    || platformFeeAmountCents + providerEarningsAmountCents !== amountCapturedCents) {
    throw new FinancialProjectionError(
      'FINANCIAL_AMOUNTS_INVALID',
      `${classification} amounts must be coherent integer cents`,
    );
  }
  return { amountCapturedCents, platformFeeAmountCents, providerEarningsAmountCents };
};

const validatedAffectedAmount = (value, capturedCents, code, message, { allowFull = true } = {}) => {
  if (!Number.isSafeInteger(value)
    || value <= 0
    || value > capturedCents
    || !allowFull && value >= capturedCents) {
    throw new FinancialProjectionError(code, message);
  }
  return value;
};

const proportionalProviderImpact = (providerCents, capturedCents, affectedCents) => Number(
  (BigInt(providerCents) * BigInt(affectedCents) + BigInt(capturedCents) - 1n) / BigInt(capturedCents),
);

const optionalAffectedAmount = (value, capturedCents, code, message) => {
  if (value === null) return 0;
  if (!Number.isSafeInteger(value) || value < 0 || value > capturedCents) {
    throw new FinancialProjectionError(code, message);
  }
  return value;
};

const targetAfterAffectedAmount = (amounts, affectedCents) => amounts.providerEarningsAmountCents
  - proportionalProviderImpact(
    amounts.providerEarningsAmountCents,
    amounts.amountCapturedCents,
    Math.min(amounts.amountCapturedCents, affectedCents),
  );

const cardStateDigest = projection => createHash('sha256').update(JSON.stringify([
  projection.paymentStatus,
  projection.targetProviderEarningsCents,
  projection.affectedAmountCents,
  projection.refundAmountCents,
  projection.refundStatus,
  projection.disputeId,
  projection.disputeStatus,
  projection.disputeAmountCents,
  projection.disputeLostAmountCents,
  projection.orderCompromised,
  projection.financialRiskCode ?? null,
])).digest('hex');

const cardPosition = (image, paymentStatus, amounts) => {
  const refundAmountCents = integerAttribute(image.refundAmountCents);
  const refundStatus = stringAttribute(image.refundStatus)?.toUpperCase() ?? null;
  const disputeAmountCents = integerAttribute(image.disputeAmountCents);
  const disputeLostAmountCents = integerAttribute(image.disputeLostAmountCents);
  const disputeId = stringAttribute(image.disputeId);
  const disputeStatus = stringAttribute(image.disputeStatus)?.toUpperCase() ?? null;
  const orderCompromised = booleanAttribute(image.orderCompromised);
  const existingRefundCents = optionalAffectedAmount(
    refundAmountCents,
    amounts.amountCapturedCents,
    'FINANCIAL_REFUND_INVALID',
    'Refund amount is inconsistent with the captured amount',
  );
  const existingLostDisputeCents = optionalAffectedAmount(
    disputeLostAmountCents,
    amounts.amountCapturedCents,
    'FINANCIAL_DISPUTE_INVALID',
    'Lost dispute amount is inconsistent with the captured amount',
  );
  let targetProviderEarningsCents;
  let kind;
  let affectedAmountCents = null;

  if (paymentStatus === 'CAPTURED') {
    if (existingRefundCents > 0
      || existingLostDisputeCents > 0
      || disputeId
      || disputeAmountCents !== null
      || refundStatus && refundStatus !== 'NONE'
      || disputeStatus
      || orderCompromised === true) {
      throw new FinancialProjectionError('FINANCIAL_CARD_STATE_INVALID', 'Captured card still contains adverse financial evidence');
    }
    kind = 'CARD_EARNINGS';
    targetProviderEarningsCents = amounts.providerEarningsAmountCents;
  } else if (paymentStatus === 'REFUNDED') {
    validatedAffectedAmount(
      refundAmountCents,
      amounts.amountCapturedCents,
      'FINANCIAL_REFUND_INVALID',
      'Full refund evidence is missing or inconsistent',
    );
    if (refundAmountCents < amounts.amountCapturedCents) {
      throw new FinancialProjectionError('FINANCIAL_REFUND_INVALID', 'Full refund is smaller than the captured amount');
    }
    if (refundStatus !== 'SUCCEEDED') {
      throw new FinancialProjectionError('FINANCIAL_REFUND_INVALID', 'Full refund status is inconsistent');
    }
    kind = 'CARD_REFUND';
    targetProviderEarningsCents = 0;
    affectedAmountCents = refundAmountCents;
  } else if (paymentStatus === 'PARTIALLY_REFUNDED') {
    affectedAmountCents = validatedAffectedAmount(
      refundAmountCents,
      amounts.amountCapturedCents,
      'FINANCIAL_REFUND_INVALID',
      'Partial refund evidence is missing or inconsistent',
      { allowFull: false },
    );
    if (refundStatus !== 'PARTIAL') {
      throw new FinancialProjectionError('FINANCIAL_REFUND_INVALID', 'Partial refund status is inconsistent');
    }
    kind = 'CARD_REFUND';
    affectedAmountCents = Math.min(amounts.amountCapturedCents, affectedAmountCents + existingLostDisputeCents);
    targetProviderEarningsCents = targetAfterAffectedAmount(amounts, affectedAmountCents);
  } else if (paymentStatus === 'DISPUTE_WON') {
    if (!disputeId) throw new FinancialProjectionError('FINANCIAL_DISPUTE_INVALID', 'Won dispute is missing its canonical identifier');
    validatedAffectedAmount(
      disputeAmountCents,
      amounts.amountCapturedCents,
      'FINANCIAL_DISPUTE_INVALID',
      'Won dispute amount is missing or inconsistent',
    );
    if (!['WON', 'WARNING_CLOSED'].includes(disputeStatus)
      || existingLostDisputeCents > 0
      || orderCompromised === true) {
      throw new FinancialProjectionError('FINANCIAL_DISPUTE_INVALID', 'Won dispute contains contradictory loss evidence');
    }
    kind = 'CARD_DISPUTE_RELEASE';
    affectedAmountCents = existingRefundCents;
    targetProviderEarningsCents = targetAfterAffectedAmount(amounts, affectedAmountCents);
  } else {
    if (!disputeId) throw new FinancialProjectionError('FINANCIAL_DISPUTE_INVALID', 'Dispute is missing its canonical identifier');
    const expectedDisputeStatuses = paymentStatus === 'DISPUTE_OPEN'
      ? ['NEEDS_RESPONSE', 'WARNING_NEEDS_RESPONSE']
      : paymentStatus === 'DISPUTE_UNDER_REVIEW'
        ? ['UNDER_REVIEW', 'WARNING_UNDER_REVIEW']
        : ['LOST'];
    if (!expectedDisputeStatuses.includes(disputeStatus)
      || paymentStatus === 'DISPUTE_LOST' && orderCompromised !== true) {
      throw new FinancialProjectionError('FINANCIAL_DISPUTE_INVALID', 'Dispute status evidence is inconsistent');
    }
    const rawAffected = paymentStatus === 'DISPUTE_LOST'
      ? (existingLostDisputeCents > 0 ? existingLostDisputeCents : disputeAmountCents)
      : disputeAmountCents;
    const disputedCents = validatedAffectedAmount(
      rawAffected,
      amounts.amountCapturedCents,
      'FINANCIAL_DISPUTE_INVALID',
      'Dispute amount is missing or inconsistent',
    );
    affectedAmountCents = Math.min(amounts.amountCapturedCents, existingRefundCents + disputedCents);
    kind = 'CARD_DISPUTE_HOLD';
    targetProviderEarningsCents = targetAfterAffectedAmount(amounts, affectedAmountCents);
  }

  return {
    kind,
    targetProviderEarningsCents,
    affectedAmountCents,
    refundAmountCents,
    refundStatus,
    disputeId,
    disputeStatus,
    disputeAmountCents,
    disputeLostAmountCents,
    orderCompromised,
  };
};

export function parseFinancialOrderRecord(record, { cutoverAt } = {}) {
  if (!['INSERT', 'MODIFY'].includes(record?.eventName) || !record.dynamodb?.NewImage) return null;
  const image = record.dynamodb.NewImage;
  if (stringAttribute(image.status) !== 'COMPLETED') return null;
  const orderId = stringAttribute(image.id);
  const carId = stringAttribute(image.carId);
  const paymentProvider = stringAttribute(image.paymentProvider)?.toUpperCase();
  const paymentStatus = stringAttribute(image.paymentStatus)?.toUpperCase();
  const paymentIntentId = stringAttribute(image.paymentIntentId);
  const currency = stringAttribute(image.currency)?.toUpperCase();
  const createdAt = stringAttribute(image.createdAt);
  const updatedAt = stringAttribute(image.updatedAt);
  const capturedAt = stringAttribute(image.paymentCapturedAt);
  if (createdAt && Number.isFinite(Date.parse(createdAt)) && !isFinancialOrderEligible(createdAt, cutoverAt)) return null;
  if (!orderId || !carId || !createdAt || !updatedAt
    || !Number.isFinite(Date.parse(createdAt))
    || !Number.isFinite(Date.parse(updatedAt))
    || capturedAt && !Number.isFinite(Date.parse(capturedAt))) {
    throw new FinancialProjectionError('FINANCIAL_ORDER_INVALID', 'Completed financial Order is missing canonical identity fields');
  }
  if (!currency || !/^[A-Z]{3}$/.test(currency)) {
    throw new FinancialProjectionError('FINANCIAL_CURRENCY_INVALID', 'Completed financial Order has invalid currency');
  }
  if (currency !== 'MXN') {
    throw new FinancialProjectionError('FINANCIAL_CURRENCY_UNSUPPORTED', 'Driver payouts currently support MXN only');
  }

  if (paymentProvider === 'CASH') {
    if (paymentIntentId) throw new FinancialProjectionError('FINANCIAL_CLASSIFICATION_INVALID', 'Cash Order cannot reference a PaymentIntent');
    const amounts = validateAmounts(image, 'Cash');
    if (!amounts) return null;
    return {
      kind: 'CASH_COMMISSION',
      projectionId: `CASH#${orderId}`,
      orderId, carId, paymentIntentId: null, paymentProvider, paymentStatus: paymentStatus ?? null,
      currency, createdAt, updatedAt,
      occurredAt: capturedAt ?? updatedAt,
      ...amounts,
    };
  }

  if (!['STRIPE', 'CARD'].includes(paymentProvider) || !CARD_POSITION_STATUSES.has(paymentStatus)) return null;
  if (!paymentIntentId) throw new FinancialProjectionError('FINANCIAL_PAYMENT_INTENT_MISSING', 'Captured card Order must reference its PaymentIntent');
  if (paymentIntentId.length > 255) throw new FinancialProjectionError('FINANCIAL_PAYMENT_INTENT_INVALID', 'Captured card PaymentIntent identifier is too long');
  const amounts = validateAmounts(image, 'Card');
  if (!amounts) throw new FinancialProjectionError('FINANCIAL_AMOUNTS_MISSING', 'Card Order is missing canonical amounts');
  let position;
  try {
    position = cardPosition(image, paymentStatus, amounts);
  } catch (error) {
    if (!(error instanceof FinancialProjectionError)
      || !['FINANCIAL_REFUND_INVALID', 'FINANCIAL_DISPUTE_INVALID', 'FINANCIAL_CARD_STATE_INVALID'].includes(error.code)) throw error;
    // A malformed adverse state must remove the whole earning from the
    // payable position until canonical evidence is repaired. Throwing here
    // would leave a previously captured balance eligible for payout.
    position = {
      kind: 'CARD_RISK_HOLD',
      targetProviderEarningsCents: 0,
      affectedAmountCents: null,
      refundAmountCents: integerAttribute(image.refundAmountCents),
      refundStatus: stringAttribute(image.refundStatus)?.toUpperCase() ?? null,
      disputeId: stringAttribute(image.disputeId),
      disputeStatus: stringAttribute(image.disputeStatus)?.toUpperCase() ?? null,
      disputeAmountCents: integerAttribute(image.disputeAmountCents),
      disputeLostAmountCents: integerAttribute(image.disputeLostAmountCents),
      orderCompromised: booleanAttribute(image.orderCompromised),
      financialRiskCode: error.code,
    };
  }
  return {
    ...position,
    // PaymentIntent is globally unique at Stripe. Keying the movement by it
    // prevents the same capture from ever being credited to a second Order.
    projectionId: `CARD#${paymentIntentId}`,
    positionId: `CARD_POSITION#${paymentIntentId}`,
    orderId, carId, paymentIntentId, paymentProvider, paymentStatus,
    currency, createdAt, updatedAt,
    occurredAt: capturedAt ?? updatedAt,
    ...amounts,
  };
}

const financialCondition = projection => {
  const names = {
    '#status': 'status', '#carId': 'carId', '#provider': 'paymentProvider', '#updatedAt': 'updatedAt',
    '#captured': 'amountCapturedCents', '#fee': 'platformFeeAmountCents', '#earnings': 'providerEarningsAmountCents', '#currency': 'currency',
  };
  const values = {
    ':completed': 'COMPLETED', ':carId': projection.carId, ':provider': projection.paymentProvider,
    ':updatedAt': projection.updatedAt, ':captured': projection.amountCapturedCents,
    ':fee': projection.platformFeeAmountCents, ':earnings': projection.providerEarningsAmountCents, ':currency': projection.currency,
  };
  const parts = [
    '#status = :completed', '#carId = :carId', '#provider = :provider', '#updatedAt = :updatedAt',
    '#captured = :captured', '#fee = :fee', '#earnings = :earnings', '#currency = :currency',
  ];
  if (projection.kind !== 'CASH_COMMISSION') {
    names['#paymentStatus'] = 'paymentStatus';
    names['#paymentIntentId'] = 'paymentIntentId';
    values[':paymentStatus'] = projection.paymentStatus;
    values[':paymentIntentId'] = projection.paymentIntentId;
    parts.push('#paymentStatus = :paymentStatus', '#paymentIntentId = :paymentIntentId');
    if (projection.kind === 'CARD_REFUND') {
      names['#refundAmount'] = 'refundAmountCents';
      values[':refundAmount'] = projection.refundAmountCents;
      parts.push('#refundAmount = :refundAmount');
    }
    if (projection.kind === 'CARD_DISPUTE_HOLD' || projection.kind === 'CARD_DISPUTE_RELEASE') {
      names['#disputeId'] = 'disputeId';
      values[':disputeId'] = projection.disputeId;
      parts.push('#disputeId = :disputeId');
    }
    if (projection.kind === 'CARD_DISPUTE_HOLD') {
      if (projection.paymentStatus === 'DISPUTE_LOST' && projection.disputeLostAmountCents !== null) {
        names['#disputeLostAmount'] = 'disputeLostAmountCents';
        values[':disputeLostAmount'] = projection.disputeLostAmountCents;
        parts.push('#disputeLostAmount = :disputeLostAmount');
      } else {
        names['#disputeAmount'] = 'disputeAmountCents';
        values[':disputeAmount'] = projection.disputeAmountCents;
        parts.push('#disputeAmount = :disputeAmount');
      }
    }
  } else {
    names['#paymentIntentId'] = 'paymentIntentId';
    values[':nullType'] = 'NULL';
    parts.push('(attribute_not_exists(#paymentIntentId) OR attribute_type(#paymentIntentId, :nullType))');
  }
  return { ConditionExpression: parts.join(' AND '), ExpressionAttributeNames: names, ExpressionAttributeValues: values };
};

const buildCashProjectionPlan = ({ tables, projection, driverSub, now, balanceSnapshot = null }) => {
  const movementAmountCents = projection.platformFeeAmountCents;
  const movement = {
    id: projection.projectionId,
    providerUserId: driverSub,
    orderId: projection.orderId,
    paymentIntentId: projection.paymentIntentId,
    type: projection.kind,
    direction: 'DEBIT',
    amountCents: movementAmountCents,
    grossAmountCents: projection.amountCapturedCents,
    platformFeeAmountCents: projection.platformFeeAmountCents,
    providerEarningsAmountCents: projection.providerEarningsAmountCents,
    currency: projection.currency,
    occurredAt: projection.occurredAt,
    occurredAtKey: `${projection.occurredAt}#${projection.projectionId}`,
    sourceOrderUpdatedAt: projection.updatedAt,
    createdAt: now,
  };
  const result = {
    projectionId: projection.projectionId,
    orderId: projection.orderId,
    driverSub,
    kind: projection.kind,
    amountCents: movementAmountCents,
    currency: projection.currency,
  };
  return {
    operation: 'PROJECT_DRIVER_FINANCIAL_MOVEMENT',
    result,
    movement,
    transactItems: [
      {
        ConditionCheck: {
          TableName: tables.order,
          Key: { id: projection.orderId },
          ...financialCondition(projection),
        },
      },
      {
        ConditionCheck: {
          TableName: tables.car,
          Key: { id: projection.carId },
          ConditionExpression: '#userId = :driverSub',
          ExpressionAttributeNames: { '#userId': 'userId' },
          ExpressionAttributeValues: { ':driverSub': driverSub },
        },
      },
      {
        Put: {
          TableName: tables.balanceMovement,
          Item: movement,
          ConditionExpression: 'attribute_not_exists(#id)',
          ExpressionAttributeNames: { '#id': 'id' },
        },
      },
      {
        Update: {
          ...buildCashCommissionBalanceUpdate({
            tables, driverSub, balanceSnapshot, amountCents: movementAmountCents,
            currency: projection.currency, now,
          }),
        },
      },
      {
        Put: {
          TableName: tables.audit,
          Item: {
            id: `FINANCIAL#${projection.projectionId}`,
            actorRole: 'SYSTEM',
            operation: projection.kind,
            orderId: projection.orderId,
            carId: projection.carId,
            driverSub,
            paymentIntentId: projection.paymentIntentId,
            amountCents: movementAmountCents,
            currency: projection.currency,
            occurredAt: now,
          },
          ConditionExpression: 'attribute_not_exists(#id)',
          ExpressionAttributeNames: { '#id': 'id' },
        },
      },
    ],
  };
};

const buildCardPositionPlan = ({ tables, projection, driverSub, now, previousPosition = null, balanceSnapshot = null }) => {
  const previousRecognizedCents = previousPosition?.recognizedProviderCents ?? 0;
  const recognizedProviderCents = projection.targetProviderEarningsCents;
  const deltaCents = recognizedProviderCents - previousRecognizedCents;
  if (!Number.isSafeInteger(deltaCents)) {
    throw new FinancialProjectionError('FINANCIAL_ADJUSTMENT_INVALID', 'Driver financial adjustment is outside integer cents');
  }
  const sourceStateDigest = cardStateDigest(projection);
  const movementId = `CARD_CHANGE#${projection.paymentIntentId}#${projection.updatedAt}#${sourceStateDigest}`;
  const movement = {
    id: movementId,
    providerUserId: driverSub,
    orderId: projection.orderId,
    paymentIntentId: projection.paymentIntentId,
    type: deltaCents > 0
      ? (projection.kind === 'CARD_DISPUTE_RELEASE' ? 'CARD_DISPUTE_RELEASE' : 'CARD_EARNINGS')
      : deltaCents < 0 ? projection.kind : 'CARD_POSITION_RECONCILED',
    direction: deltaCents > 0 ? 'CREDIT' : deltaCents < 0 ? 'DEBIT' : 'NONE',
    amountCents: Math.abs(deltaCents),
    deltaCents,
    previousRecognizedProviderCents: previousRecognizedCents,
    recognizedProviderCents,
    grossAmountCents: projection.amountCapturedCents,
    platformFeeAmountCents: projection.platformFeeAmountCents,
    providerEarningsAmountCents: projection.providerEarningsAmountCents,
    affectedAmountCents: projection.affectedAmountCents,
    financialRiskCode: projection.financialRiskCode ?? null,
    currency: projection.currency,
    occurredAt: projection.updatedAt,
    occurredAtKey: `${projection.updatedAt}#${movementId}`,
    sourceOrderUpdatedAt: projection.updatedAt,
    createdAt: now,
  };
  const position = {
    id: projection.positionId,
    recordType: 'CARD_FINANCIAL_POSITION',
    providerUserId: driverSub,
    orderId: projection.orderId,
    paymentIntentId: projection.paymentIntentId,
    paymentStatus: projection.paymentStatus,
    recognizedProviderCents,
    financialRiskCode: projection.financialRiskCode ?? null,
    grossAmountCents: projection.amountCapturedCents,
    platformFeeAmountCents: projection.platformFeeAmountCents,
    providerEarningsAmountCents: projection.providerEarningsAmountCents,
    currency: projection.currency,
    sourceOrderUpdatedAt: projection.updatedAt,
    sourceStateDigest,
    updatedAt: now,
  };
  const positionPut = previousPosition?.persisted !== false && previousPosition
    ? {
      TableName: tables.balanceMovement,
      Item: position,
      ConditionExpression: [
        '#recordType = :recordType', '#providerUserId = :driverSub', '#orderId = :orderId',
        '#paymentIntentId = :paymentIntentId', '#recognized = :previousRecognized',
        '#sourceUpdatedAt = :previousUpdatedAt',
        typeof previousPosition.sourceStateDigest === 'string'
          ? '#sourceStateDigest = :previousStateDigest'
          : 'attribute_not_exists(#sourceStateDigest)',
      ].join(' AND '),
      ExpressionAttributeNames: {
        '#recordType': 'recordType', '#providerUserId': 'providerUserId', '#orderId': 'orderId',
        '#paymentIntentId': 'paymentIntentId', '#recognized': 'recognizedProviderCents', '#sourceUpdatedAt': 'sourceOrderUpdatedAt',
        '#sourceStateDigest': 'sourceStateDigest',
      },
      ExpressionAttributeValues: {
        ':recordType': 'CARD_FINANCIAL_POSITION', ':driverSub': driverSub, ':orderId': projection.orderId,
        ':paymentIntentId': projection.paymentIntentId, ':previousRecognized': previousRecognizedCents,
        ':previousUpdatedAt': previousPosition.sourceOrderUpdatedAt,
        ...(typeof previousPosition.sourceStateDigest === 'string'
          ? { ':previousStateDigest': previousPosition.sourceStateDigest }
          : {}),
      },
    }
    : {
      TableName: tables.balanceMovement,
      Item: position,
      ConditionExpression: 'attribute_not_exists(#id)',
      ExpressionAttributeNames: { '#id': 'id' },
    };
  const balanceUpdate = buildAvailableBalanceUpdate({
    tables, driverSub, balanceSnapshot, deltaCents, currency: projection.currency, now,
  });
  const result = {
    projectionId: projection.projectionId,
    positionId: projection.positionId,
    orderId: projection.orderId,
    driverSub,
    kind: projection.kind,
    amountCents: Math.abs(deltaCents),
    deltaCents,
    recognizedProviderCents,
    currency: projection.currency,
  };
  return {
    operation: 'PROJECT_DRIVER_CARD_POSITION',
    result,
    movement,
    position,
    transactItems: [
      {
        ConditionCheck: {
          TableName: tables.order,
          Key: { id: projection.orderId },
          ...financialCondition(projection),
        },
      },
      {
        ConditionCheck: {
          TableName: tables.car,
          Key: { id: projection.carId },
          ConditionExpression: '#userId = :driverSub',
          ExpressionAttributeNames: { '#userId': 'userId' },
          ExpressionAttributeValues: { ':driverSub': driverSub },
        },
      },
      {
        Put: {
          TableName: tables.balanceMovement,
          Item: movement,
          ConditionExpression: 'attribute_not_exists(#id)',
          ExpressionAttributeNames: { '#id': 'id' },
        },
      },
      { Put: positionPut },
      { Update: balanceUpdate },
      {
        Put: {
          TableName: tables.audit,
          Item: {
            id: `FINANCIAL#${movementId}`,
            actorRole: 'SYSTEM',
            operation: projection.kind,
            orderId: projection.orderId,
            carId: projection.carId,
            driverSub,
            paymentIntentId: projection.paymentIntentId,
            amountCents: Math.abs(deltaCents),
            deltaCents,
            previousRecognizedProviderCents: previousRecognizedCents,
            recognizedProviderCents,
            financialRiskCode: projection.financialRiskCode ?? null,
            currency: projection.currency,
            occurredAt: now,
          },
          ConditionExpression: 'attribute_not_exists(#id)',
          ExpressionAttributeNames: { '#id': 'id' },
        },
      },
    ],
  };
};

export function buildFinancialProjectionPlan(input) {
  return input.projection.kind === 'CASH_COMMISSION'
    ? buildCashProjectionPlan(input)
    : buildCardPositionPlan(input);
}

const cashMovementMatches = (movement, projection, driverSub) => movement?.id === projection.projectionId
  && movement.orderId === projection.orderId
  && movement.providerUserId === driverSub
  && movement.type === projection.kind
  && movement.grossAmountCents === projection.amountCapturedCents
  && movement.platformFeeAmountCents === projection.platformFeeAmountCents
  && movement.providerEarningsAmountCents === projection.providerEarningsAmountCents
  && movement.currency === projection.currency;

const cardIdentityMatches = (position, projection, driverSub) => position
  && position.orderId === projection.orderId
  && position.providerUserId === driverSub
  && position.paymentIntentId === projection.paymentIntentId
  && position.currency === projection.currency;

const cardPositionMatches = (position, projection, driverSub) => cardIdentityMatches(position, projection, driverSub)
  && position.recordType === 'CARD_FINANCIAL_POSITION'
  && position.recognizedProviderCents === projection.targetProviderEarningsCents
  && position.paymentStatus === projection.paymentStatus
  && position.sourceOrderUpdatedAt === projection.updatedAt
  && position.sourceStateDigest === cardStateDigest(projection)
  && (position.financialRiskCode ?? null) === (projection.financialRiskCode ?? null);

const legacyCardMovementMatches = (movement, projection, driverSub) => movement?.id === projection.projectionId
  && movement.type === 'CARD_EARNINGS'
  && movement.orderId === projection.orderId
  && movement.providerUserId === driverSub
  && movement.paymentIntentId === projection.paymentIntentId
  && movement.amountCents === projection.providerEarningsAmountCents
  && movement.currency === projection.currency;

const isNewerThanProjection = (position, projection) => Number.isFinite(Date.parse(position?.sourceOrderUpdatedAt))
  && Date.parse(position.sourceOrderUpdatedAt) > Date.parse(projection.updatedAt);

export class DriverFinancialProjector {
  constructor({ repository, tables, clock = () => new Date() }) {
    this.repository = repository;
    this.tables = tables;
    this.clock = clock;
  }

  async project(projection) {
    if (projection.kind === 'CASH_COMMISSION') {
      const existing = await this.repository.getFinancialMovement(projection.projectionId);
      if (existing) {
        if (!cashMovementMatches(existing, projection, existing.providerUserId)) {
          throw new FinancialProjectionError('FINANCIAL_IDEMPOTENCY_CONFLICT', 'Financial movement identity already has different canonical amounts');
        }
        return { projectionId: projection.projectionId, orderId: projection.orderId, driverSub: existing.providerUserId, kind: projection.kind, replayed: true };
      }
      return this.projectNew(projection, null);
    }

    let existing = await this.repository.getFinancialMovement(projection.positionId);
    if (existing && existing.recordType !== 'CARD_FINANCIAL_POSITION') {
      throw new FinancialProjectionError('FINANCIAL_IDEMPOTENCY_CONFLICT', 'Card position identity already belongs to another financial record');
    }
    if (existing && !cardIdentityMatches(existing, projection, existing.providerUserId)) {
      throw new FinancialProjectionError('FINANCIAL_IDEMPOTENCY_CONFLICT', 'Card position belongs to another canonical Order');
    }
    if (existing && cardPositionMatches(existing, projection, existing.providerUserId)) {
      return { projectionId: projection.projectionId, orderId: projection.orderId, driverSub: existing.providerUserId, kind: projection.kind, replayed: true };
    }
    if (existing && isNewerThanProjection(existing, projection)) {
      return { projectionId: projection.projectionId, orderId: projection.orderId, stale: true, replayed: false };
    }
    if (!existing) {
      const legacy = await this.repository.getFinancialMovement(projection.projectionId);
      if (legacy) {
        if (!legacyCardMovementMatches(legacy, projection, legacy.providerUserId)) {
          throw new FinancialProjectionError('FINANCIAL_IDEMPOTENCY_CONFLICT', 'Legacy card movement belongs to another canonical Order');
        }
        if (legacy.amountCents === projection.targetProviderEarningsCents) {
          return { projectionId: projection.projectionId, orderId: projection.orderId, driverSub: legacy.providerUserId, kind: projection.kind, replayed: true };
        }
        existing = {
          ...legacy,
          recognizedProviderCents: legacy.amountCents,
          sourceOrderUpdatedAt: legacy.sourceOrderUpdatedAt ?? projection.createdAt,
          persisted: false,
        };
      }
    }
    return this.projectNew(projection, existing);
  }

  async projectNew(projection, previousPosition) {
    const car = await this.repository.getCar(projection.carId);
    if (!car?.userId) throw new FinancialProjectionError('FINANCIAL_DRIVER_NOT_FOUND', 'Completed Order Car has no driver owner');
    const driverSub = car.userId;
    const balanceSnapshot = await this.repository.getDriverBalance(driverSub);
    if (previousPosition && previousPosition.providerUserId !== driverSub) {
      throw new FinancialProjectionError('FINANCIAL_IDEMPOTENCY_CONFLICT', 'Financial position belongs to another driver');
    }
    const plan = buildFinancialProjectionPlan({
      tables: this.tables,
      projection,
      driverSub,
      now: this.clock().toISOString(),
      previousPosition,
      balanceSnapshot,
    });
    try {
      await this.repository.executeTransaction(plan);
      return { ...plan.result, replayed: false };
    } catch (error) {
      if (error?.code !== 'TRANSACTION_CONFLICT') throw error;
      const afterConflict = await this.repository.getFinancialMovement(
        projection.kind === 'CASH_COMMISSION' ? projection.projectionId : projection.positionId,
      );
      if (projection.kind === 'CASH_COMMISSION'
        ? cashMovementMatches(afterConflict, projection, driverSub)
        : cardPositionMatches(afterConflict, projection, driverSub)) {
        return { ...plan.result, replayed: true };
      }
      if (projection.kind !== 'CASH_COMMISSION' && isNewerThanProjection(afterConflict, projection)) {
        return { projectionId: projection.projectionId, orderId: projection.orderId, stale: true, replayed: false };
      }
      const currentOrder = await this.repository.getOrder(projection.orderId);
      if (!currentOrder
        || currentOrder.updatedAt !== projection.updatedAt
        || currentOrder.status !== 'COMPLETED') {
        return { projectionId: projection.projectionId, orderId: projection.orderId, stale: true, replayed: false };
      }
      throw new FinancialProjectionError('FINANCIAL_TRANSACTION_CONFLICT', 'Financial projection could not commit safely');
    }
  }
}
