const MAX_SCOPED_CARS = 25;
const MAX_SCOPED_ORDERS = 100;
const ACTIVE_ORDER_STATUSES = ['ACCEPTED', 'ARRIVED', 'IN_PROGRESS'];

const PROJECTION_FIELDS = Object.freeze({
  car: ['id', 'userId', 'orderID', 'isActive', 'updatedAt', '_version'],
  order: ['id', 'status', 'carId', 'paymentIntentId', 'paymentStatus', 'createdAt', 'updatedAt', '_version'],
  driverLock: ['id', 'driverSub', 'orderId', 'carId', 'state', 'acquiredAt', 'createdAt', 'updatedAt', 'version'],
});

const validatedIds = (values, name, maximum = MAX_SCOPED_CARS) => {
  if (!Array.isArray(values) || !values.length || values.length > maximum) {
    throw new Error(`INVALID_${name}_COUNT`);
  }
  if (values.some(value => typeof value !== 'string' || value.trim() === '')) {
    throw new Error(`INVALID_${name}`);
  }
  if (new Set(values).size !== values.length) throw new Error(`DUPLICATE_${name}`);
  return [...values];
};

export function buildScopedScanArgs({
  role,
  carIds,
  pointerOrderIds = [],
  relatedOrderIds = [],
  driverSubs = [],
}) {
  const fields = PROJECTION_FIELDS[role];
  if (!fields) throw new Error(`UNKNOWN_SCAN_ROLE:${role}`);
  const scopedCars = validatedIds(carIds, 'SCOPED_CAR_IDS');
  const pointers = pointerOrderIds.length
    ? validatedIds(pointerOrderIds, 'POINTER_ORDER_IDS')
    : [];
  const relatedOrders = relatedOrderIds.length
    ? validatedIds(relatedOrderIds, 'RELATED_ORDER_IDS', MAX_SCOPED_ORDERS)
    : [];
  const scopedDriverSubs = driverSubs.length
    ? validatedIds(driverSubs, 'DRIVER_SUBS')
    : [];

  const expressionAttributeNames = {};
  const expressionAttributeValues = {};
  const aliases = new Map();
  const aliasFor = field => {
    if (!aliases.has(field)) {
      const alias = `#f${aliases.size}`;
      aliases.set(field, alias);
      expressionAttributeNames[alias] = field;
    }
    return aliases.get(field);
  };
  fields.forEach(aliasFor);

  let valueIndex = 0;
  const inExpression = (field, values) => {
    const placeholders = values.map(value => {
      const placeholder = `:v${valueIndex++}`;
      expressionAttributeValues[placeholder] = { S: value };
      return placeholder;
    });
    return `${aliasFor(field)} IN (${placeholders.join(', ')})`;
  };

  let filterExpression;
  if (role === 'car') {
    filterExpression = inExpression('id', scopedCars);
  } else if (role === 'order') {
    const relationships = [
      inExpression('carId', scopedCars),
      ...(pointers.length ? [inExpression('id', pointers)] : []),
    ];
    filterExpression = `(${relationships.join(' OR ')}) AND (${inExpression('status', ACTIVE_ORDER_STATUSES)})`;
  } else {
    const relationships = [
      inExpression('carId', scopedCars),
      ...(relatedOrders.length ? [inExpression('orderId', relatedOrders)] : []),
      ...(scopedDriverSubs.length ? [inExpression('driverSub', scopedDriverSubs)] : []),
    ];
    filterExpression = relationships.join(' OR ');
  }

  return [
    '--projection-expression', fields.map(aliasFor).join(', '),
    '--filter-expression', filterExpression,
    '--expression-attribute-names', JSON.stringify(expressionAttributeNames),
    '--expression-attribute-values', JSON.stringify(expressionAttributeValues),
  ];
}

export function collectScanItems(readPage, maximumPages = 10_000) {
  if (typeof readPage !== 'function') throw new Error('SCAN_READER_REQUIRED');
  const items = [];
  const seenCursors = new Set();
  let cursor;
  for (let page = 0; page < maximumPages; page += 1) {
    const response = readPage(cursor) ?? {};
    if (!Array.isArray(response.Items)) throw new Error('INVALID_SCAN_ITEMS');
    items.push(...response.Items);
    const nextCursor = response.LastEvaluatedKey;
    if (!nextCursor || typeof nextCursor !== 'object' || !Object.keys(nextCursor).length) return items;
    const serialized = JSON.stringify(nextCursor);
    if (seenCursors.has(serialized)) throw new Error('REPEATED_SCAN_CURSOR');
    seenCursors.add(serialized);
    cursor = nextCursor;
  }
  throw new Error('SCAN_PAGE_LIMIT_EXCEEDED');
}

export { MAX_SCOPED_CARS, MAX_SCOPED_ORDERS, PROJECTION_FIELDS };
