import { providerKeys } from './model.js';

// Compare each reviewed field, including its absence. A concurrent legacy
// AppSync mutation or driver profile update cannot silently pass this guard.
export function snapshotCondition(snapshot, keys) {
  const names = {};
  const values = {};
  const terms = keys.map((key, index) => {
    const name = `#s${index}`; names[name] = key;
    if (snapshot?.[key] === undefined) return `attribute_not_exists(${name})`;
    const value = `:s${index}`; values[value] = snapshot[key];
    return `${name} = ${value}`;
  });
  return { ConditionExpression: terms.join(' AND '), ExpressionAttributeNames: names,
    ...(Object.keys(values).length ? { ExpressionAttributeValues: values } : {}) };
}

export function buildReviewPlan({ tables, provider, profile, actorSub, action, input, now, requestHash, scopeKey, documents }) {
  const status = action === 'approve' ? 'APPROVED' : 'REJECTED';
  const result = { driverId: provider.id, userId: provider.userId, status, statusIndex: status,
    rejectionReason: input.reason ?? null, reviewAction: action, reviewedAt: now, reviewedBy: actorSub };
  const condition = snapshotCondition(provider, providerKeys);
  return { result, transactItems: [
    { Update: {
      TableName: tables.provider, Key: { id: provider.id }, ...condition,
      UpdateExpression: 'SET #status = :status, statusIndex = :status, rejectionReason = :reason, reviewedAt = :now, reviewedBy = :actor, reviewAction = :action, reviewVersion = :version, updatedAt = :now',
      ExpressionAttributeNames: { ...condition.ExpressionAttributeNames, '#status': 'status' },
      ExpressionAttributeValues: { ...condition.ExpressionAttributeValues, ':status': status, ':reason': input.reason ?? null,
        ':now': now, ':actor': actorSub, ':action': action, ':version': input.expectedVersion },
    } },
    { ConditionCheck: {
      TableName: tables.profile, Key: { driverSub: provider.userId },
      ...snapshotCondition(profile, profile ? Object.keys(profile) : ['driverSub']),
    } },
    { Put: { TableName: tables.idempotency, Item: { scopeKey, requestHash, result, createdAt: now, operation: 'ADMIN_DRIVER_REVIEW' }, ConditionExpression: 'attribute_not_exists(scopeKey)' } },
    { Put: { TableName: tables.audit, Item: {
      id: `${now}#${scopeKey}`, driverSub: provider.userId, providerId: provider.id, actorSub, actorRole: 'ADMIN',
      operation: `ADMIN_DRIVER_${action.toUpperCase().replaceAll('-', '_')}`, occurredAt: now,
      details: { previousStatus: provider.status, newStatus: status, version: input.expectedVersion,
        reason: input.reason ?? null, comment: input.comment ?? null, documentType: input.documentType ?? null,
        checks: input.checks ?? null, documents },
    }, ConditionExpression: 'attribute_not_exists(id)' } },
  ] };
}
