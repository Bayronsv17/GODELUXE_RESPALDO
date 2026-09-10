import { isFinancialOrderEligible } from '../financial/cutover.js';

const SERVICE_ALIASES = new Map([
  ['gotaxi', 'Go Taxi'], ['taxi', 'Go Taxi'], ['uberx', 'Go Taxi'], ['lite', 'Go Taxi'], ['golite', 'Go Taxi'],
  ['gomoto', 'Go Moto'], ['moto', 'Go Moto'],
  ['goselect', 'Go Select'], ['select', 'Go Select'], ['comfort', 'Go Select'], ['gocomfort', 'Go Select'],
  ['godeluxe', 'Go Deluxe'], ['deluxe', 'Go Deluxe'], ['black', 'Go Deluxe'], ['goblack', 'Go Deluxe'], ['lux', 'Go Deluxe'],
  ['gocrew', 'Go Crew'], ['crew', 'Go Crew'], ['xl', 'Go Crew'], ['goxl', 'Go Crew'], ['uberxl', 'Go Crew'],
  ['gogreen', 'Go Green'], ['green', 'Go Green'],
]);

const attributeString = value => {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object' && typeof value.S === 'string') return value.S;
  return null;
};

// Shared by REST discovery, claims and stream notifications. A selected card
// alone does not make an Order assignable while payment setup is still running.
export function readyPaymentChannel(order) {
  const provider = attributeString(order?.paymentProvider)?.trim().toUpperCase();
  if (provider === 'CASH') return 'CASH';
  const status = attributeString(order?.paymentStatus)?.trim().toUpperCase();
  const intent = attributeString(order?.paymentIntentId)?.trim();
  return ['STRIPE', 'CARD'].includes(provider)
    && ['AUTHORIZED', 'CAPTURED'].includes(status)
    && intent ? 'CARD' : null;
}

export function pendingOfferTimestamp(order) {
  const createdMs = Date.parse(order?.createdAt ?? '');
  // updatedAt also changes for metadata and projections. It must not revive
  // a request left PENDING on the server after its passenger stopped searching.
  const scheduledMs = order?.scheduledFor == null ? createdMs : Date.parse(order.scheduledFor);
  return Math.max(createdMs, scheduledMs);
}

export function isPendingOfferFresh(order, { now = Date.now(), ttlSeconds = 60 } = {}) {
  if (!Number.isFinite(now) || !Number.isInteger(ttlSeconds) || ttlSeconds < 1) return false;
  const timestamp = pendingOfferTimestamp(order);
  return Number.isFinite(timestamp) && timestamp <= now + 60_000 && now < timestamp + ttlSeconds * 1000;
}

export function normalizeServiceType(value) {
  const key = String(value ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
  return SERVICE_ALIASES.get(key) ?? null;
}

export function parsePendingOrderRecord(record, { now = Date.now(), ttlSeconds = 60, cutoverAt } = {}) {
  if (!['INSERT', 'MODIFY'].includes(record?.eventName) || !record.dynamodb?.NewImage) return null;
  if (record.eventName === 'MODIFY' && !record.dynamodb.OldImage) return null;
  const image = record.dynamodb.NewImage;
  const orderId = attributeString(image.id)?.trim();
  const status = attributeString(image.status);
  const orderType = normalizeServiceType(attributeString(image.type));
  const paymentProvider = readyPaymentChannel(image);
  const previousStatus = attributeString(record.dynamodb.OldImage?.status);
  const previousPaymentReady = readyPaymentChannel(record.dynamodb.OldImage);
  const sourceCreatedAt = attributeString(image.createdAt);
  if (!isFinancialOrderEligible(sourceCreatedAt, cutoverAt)) return null;
  const activatedFromScheduled = record.eventName === 'MODIFY' && previousStatus !== 'PENDING';
  const activatedFromPayment = record.eventName === 'MODIFY' && previousStatus === 'PENDING' && !previousPaymentReady;
  // Scheduled orders can be created long before activation. The offer TTL
  // starts when the canonical status becomes PENDING, not at original create.
  const createdAt = activatedFromScheduled || activatedFromPayment
    ? attributeString(image.updatedAt) ?? sourceCreatedAt
    : attributeString(image.scheduledFor) && Date.parse(attributeString(image.scheduledFor)) > Date.parse(sourceCreatedAt)
      ? attributeString(image.scheduledFor) : sourceCreatedAt;
  const assignedCarId = attributeString(image.carId)?.trim();
  const createdAtMs = Date.parse(createdAt ?? '');
  const ttlMs = ttlSeconds * 1000;

  if (!orderId || status !== 'PENDING' || !orderType || !paymentProvider || assignedCarId) return null;
  if (record.eventName === 'MODIFY' && previousStatus === 'PENDING' && !activatedFromPayment) return null;
  if (!Number.isFinite(createdAtMs) || createdAtMs > now + 60_000 || now > createdAtMs + ttlMs) return null;

  return {
    type: 'NEW_ORDER',
    orderId,
    offerId: String(record.eventID ?? `${orderId}:NEW_ORDER`),
    offerKind: 'INITIAL',
    orderType,
    paymentProvider,
    createdAt,
    expiresAt: new Date(createdAtMs + ttlMs).toISOString(),
  };
}

export function buildOrderPushData(offer) {
  return {
    type: 'NEW_ORDER',
    orderId: String(offer.orderId),
    offerId: String(offer.offerId),
    offerKind: String(offer.offerKind),
    orderType: String(offer.orderType),
    paymentProvider: String(offer.paymentProvider),
    createdAt: String(offer.createdAt),
    expiresAt: String(offer.expiresAt),
  };
}
