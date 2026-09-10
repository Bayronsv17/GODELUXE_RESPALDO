const hasValue = (record, field) => record?.[field] !== undefined && record?.[field] !== null;

const fail = (code, message) => {
  throw Object.assign(new Error(message), { code });
};

const integer = (value, { nonNegative = false } = {}) => {
  if (!Number.isSafeInteger(value) || nonNegative && value < 0) return null;
  return value;
};

const observedCondition = ({ snapshot, canonical, legacy, name, suffix, values, names, nonNegative = false }) => {
  if (hasValue(snapshot, canonical) && hasValue(snapshot, legacy)) {
    fail('DRIVER_BALANCE_AMBIGUOUS', 'Canonical and legacy balance fields cannot coexist');
  }
  const canonicalValue = hasValue(snapshot, canonical) ? integer(snapshot[canonical], { nonNegative }) : null;
  const legacyValue = hasValue(snapshot, legacy) ? integer(snapshot[legacy], { nonNegative }) : null;
  if ((hasValue(snapshot, canonical) && canonicalValue === null)
    || (hasValue(snapshot, legacy) && legacyValue === null)) {
    fail('DRIVER_BALANCE_INVALID', 'Driver balance requires reconciliation before a financial write');
  }
  names[`#${name}`] = canonical;
  names[`#legacy${suffix}`] = legacy;
  const conditions = [];
  if (canonicalValue === null) {
    conditions.push(`attribute_not_exists(#${name})`);
  } else {
    conditions.push(`#${name} = :expected${suffix}`);
    values[`:expected${suffix}`] = canonicalValue;
  }
  if (legacyValue === null) {
    conditions.push(`attribute_not_exists(#legacy${suffix})`);
  } else {
    conditions.push(`#legacy${suffix} = :expectedLegacy${suffix}`);
    values[`:expectedLegacy${suffix}`] = legacyValue;
  }
  return { conditions, effective: canonicalValue ?? legacyValue ?? 0 };
};

const buildBalanceUpdate = ({
  tables, driverSub, balanceSnapshot, availableDeltaCents = 0, cashDueDeltaCents = 0, currency, now,
}) => {
  if (!Number.isSafeInteger(availableDeltaCents)
    || !Number.isSafeInteger(cashDueDeltaCents)
    || cashDueDeltaCents < 0) {
    fail('FINANCIAL_ADJUSTMENT_INVALID', 'Driver balance adjustment must use valid integer cents');
  }
  if (currency !== 'MXN') fail('FINANCIAL_CURRENCY_INVALID', 'Driver balance supports canonical MXN only');
  const names = {
    '#providerUserId': 'providerUserId', '#currency': 'currency', '#updatedAt': 'updatedAt',
  };
  const values = { ':currency': currency, ':now': now };
  const conditions = [];
  let available = 0;
  let cashDue = 0;

  if (!balanceSnapshot) {
    conditions.push('attribute_not_exists(#providerUserId)');
  } else {
    if (balanceSnapshot.providerUserId !== driverSub) {
      fail('DRIVER_BALANCE_INVALID', 'Driver balance belongs to a different identity');
    }
    values[':driverSub'] = driverSub;
    conditions.push('#providerUserId = :driverSub');
    const availableObserved = observedCondition({
      snapshot: balanceSnapshot, canonical: 'availableCents', legacy: 'saldoTarjetaCents',
      name: 'available', suffix: 'Available', values, names,
    });
    const cashDueObserved = observedCondition({
      snapshot: balanceSnapshot, canonical: 'cashCommissionDueCents', legacy: 'comisionEfectivoPendienteCents',
      name: 'cashDue', suffix: 'CashDue', values, names, nonNegative: true,
    });
    available = availableObserved.effective;
    cashDue = cashDueObserved.effective;
    conditions.push(...availableObserved.conditions, ...cashDueObserved.conditions);
    if (hasValue(balanceSnapshot, 'currency')) {
      if (balanceSnapshot.currency !== currency) {
        fail('FINANCIAL_CURRENCY_INVALID', 'Driver balance currency conflicts with the financial movement');
      }
      conditions.push('#currency = :currency');
    } else {
      conditions.push('attribute_not_exists(#currency)');
    }
    if (hasValue(balanceSnapshot, 'updatedAt')) {
      if (typeof balanceSnapshot.updatedAt !== 'string' || !balanceSnapshot.updatedAt) {
        fail('DRIVER_BALANCE_INVALID', 'Driver balance revision is invalid');
      }
      conditions.push('#updatedAt = :expectedUpdatedAt');
      values[':expectedUpdatedAt'] = balanceSnapshot.updatedAt;
    } else {
      conditions.push('attribute_not_exists(#updatedAt)');
    }
  }

  const nextAvailable = available + availableDeltaCents;
  const nextCashDue = cashDue + cashDueDeltaCents;
  if (!Number.isSafeInteger(nextAvailable) || !Number.isSafeInteger(nextCashDue) || nextCashDue < 0) {
    fail('DRIVER_BALANCE_INVALID', 'Driver balance adjustment exceeds safe integer cents');
  }
  names['#available'] = 'availableCents';
  names['#legacyAvailable'] = 'saldoTarjetaCents';
  names['#cashDue'] = 'cashCommissionDueCents';
  names['#legacyCashDue'] = 'comisionEfectivoPendienteCents';
  values[':nextAvailable'] = nextAvailable;
  values[':nextCashDue'] = nextCashDue;

  return {
    TableName: tables.balance,
    Key: { providerUserId: driverSub },
    ConditionExpression: conditions.join(' AND '),
    UpdateExpression: 'SET #currency = :currency, #updatedAt = :now, #available = :nextAvailable, #cashDue = :nextCashDue REMOVE #legacyAvailable, #legacyCashDue',
    ExpressionAttributeNames: names,
    ExpressionAttributeValues: values,
  };
};

export const buildCashCommissionBalanceUpdate = input => buildBalanceUpdate({
  ...input,
  cashDueDeltaCents: input.amountCents,
});

export const buildAvailableBalanceUpdate = input => buildBalanceUpdate({
  ...input,
  availableDeltaCents: input.deltaCents,
});
