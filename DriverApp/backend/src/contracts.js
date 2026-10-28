import { badRequest } from './errors.js';
import { isValidCurp } from './validation/mexican-identity.js';
import { decodeIdentityImage } from './stripe/identity-document.js';

export function parseIdentityDocumentBody(value) {
  const body = objectBody(value);
  exactKeys(body, ['front', 'back', 'saved', 'consent', 'idempotencyKey']);
  if (body.consent !== true) throw badRequest('IDENTITY_CONSENT_REQUIRED', 'Autoriza el envío de tu INE a Stripe.');
  const idempotencyKey = requiredString(body.idempotencyKey, 'idempotencyKey', 128);
  if (body.saved === true) {
    if (body.front !== undefined || body.back !== undefined) throw badRequest('INVALID_FIELD', 'Selecciona una sola fuente para la INE.');
    return { saved: true, idempotencyKey };
  }
  if (body.saved !== undefined) throw badRequest('INVALID_FIELD', 'saved must be true when provided');
  const front = decodeIdentityImage(body.front);
  const back = decodeIdentityImage(body.back);
  return { front, back, idempotencyKey };
}
import { parseFinancialProfile, STRIPE_AGREEMENT_VERSION } from './stripe/driver-verification.js';

import { DRIVER_TRANSITION_TARGETS } from './state-machine.js';

const objectBody = value => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw badRequest('INVALID_BODY', 'A JSON object body is required');
  }
  return value;
};
const requiredString = (value, field, max = 256) => {
  if (typeof value !== 'string' || value.trim() === '' || value.length > max) {
    throw badRequest('INVALID_FIELD', `${field} must be a non-empty string`, { field });
  }
  return value.trim();
};
const optionalFinite = (value, field, min, max) => {
  if (value === undefined || value === null) return undefined;
  const parsed = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof parsed !== 'number' || !Number.isFinite(parsed) || parsed < min || parsed > max) {
    throw badRequest('INVALID_FIELD', `${field} is outside its accepted range`, { field });
  }
  return parsed;
};
const exactKeys = (body, allowed) => {
  const unexpected = Object.keys(body).filter(key => !allowed.includes(key));
  if (unexpected.length) throw badRequest('UNEXPECTED_FIELDS', 'Request contains unsupported fields', { fields: unexpected });
};

export function parseJsonBody(event) {
  if (typeof event?.body !== 'string' || event.body.trim() === '') return {};
  try {
    const text = event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body;
    return JSON.parse(text);
  } catch {
    throw badRequest('INVALID_JSON', 'Request body must be valid JSON');
  }
}

export function parseDriverCommandBody(value, parser) {
  const body = objectBody(value);
  exactKeys(body, ['sessionId', 'sessionToken', 'command']);
  return {
    sessionId: requiredString(body.sessionId, 'sessionId', 256),
    sessionToken: requiredString(body.sessionToken, 'sessionToken', 512),
    command: parser(objectBody(body.command)),
  };
}

export function parseOffersQuery(query = {}) {
  const allowed = ['carId', 'vehicleTier', 'lat', 'lng', 'limit', 'nextToken'];
  exactKeys(query, allowed);
  const limit = query.limit === undefined ? 20 : Number(query.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    throw badRequest('INVALID_LIMIT', 'limit must be an integer between 1 and 50');
  }
  const lat = optionalFinite(query.lat, 'lat', -90, 90);
  const lng = optionalFinite(query.lng, 'lng', -180, 180);
  if ((lat === undefined) !== (lng === undefined)) {
    throw badRequest('INCOMPLETE_LOCATION', 'lat and lng must be provided together');
  }
  return {
    carId: requiredString(query.carId, 'carId'),
    vehicleTier: query.vehicleTier ? requiredString(query.vehicleTier, 'vehicleTier', 80) : undefined,
    lat,
    lng,
    limit,
    nextToken: query.nextToken ? requiredString(query.nextToken, 'nextToken', 4096) : undefined,
  };
}

export function parseNearbyQuery(query = {}) {
  exactKeys(query, ['lat', 'lng', 'radius', 'limit']);
  const latitude = optionalFinite(query.lat, 'lat', -90, 90);
  const longitude = optionalFinite(query.lng, 'lng', -180, 180);
  if (latitude === undefined || longitude === undefined) {
    throw badRequest('INCOMPLETE_LOCATION', 'lat and lng are required');
  }
  const radiusKm = query.radius === undefined ? 10 : Number(query.radius);
  if (!Number.isFinite(radiusKm) || radiusKm <= 0 || radiusKm > 100) {
    throw badRequest('INVALID_RADIUS', 'radius must be between 0 and 100 km');
  }
  const limit = query.limit === undefined ? 50 : Number(query.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw badRequest('INVALID_LIMIT', 'limit must be an integer between 1 and 100');
  }
  return { latitude, longitude, radiusKm, limit };
}

export function parseActiveTripQuery(query = {}) {
  exactKeys(query, ['carId']);
  return { carId: requiredString(query.carId, 'carId') };
}

export function parseDriverCarProvisionBody(value) {
  const body = objectBody(value);
  exactKeys(body, ['vehicleTier', 'latitude', 'longitude', 'idempotencyKey']);
  const latitude = optionalFinite(body.latitude, 'latitude', -90, 90);
  const longitude = optionalFinite(body.longitude, 'longitude', -180, 180);
  if ((latitude === undefined) !== (longitude === undefined)) {
    throw badRequest('INCOMPLETE_LOCATION', 'latitude and longitude must be provided together');
  }
  return {
    vehicleTier: requiredString(body.vehicleTier, 'vehicleTier', 80),
    latitude,
    longitude,
    idempotencyKey: requiredString(body.idempotencyKey, 'idempotencyKey', 128),
  };
}

export function parseDriverOnboardingBody(value) {
  const body = objectBody(value);
  exactKeys(body, ['email', 'idempotencyKey']);
  const email = requiredString(body.email, 'email', 320).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw badRequest('INVALID_FIELD', 'email is invalid', { field: 'email' });
  }
  return {
    email,
    idempotencyKey: requiredString(body.idempotencyKey, 'idempotencyKey', 128),
  };
}

export function parseClaimBody(value) {
  const body = objectBody(value);
  exactKeys(body, ['carId', 'idempotencyKey']);
  return {
    carId: requiredString(body.carId, 'carId'),
    idempotencyKey: requiredString(body.idempotencyKey, 'idempotencyKey', 128),
  };
}

export function parseDeclineBody(value) {
  return parseClaimBody(value);
}

export function parseTransitionBody(value) {
  const body = objectBody(value);
  exactKeys(body, ['carId', 'toStatus', 'idempotencyKey', 'reason']);
  const toStatus = requiredString(body.toStatus, 'toStatus', 32);
  if (!DRIVER_TRANSITION_TARGETS.includes(toStatus)) {
    throw badRequest('INVALID_TRANSITION_TARGET', 'toStatus is not a driver transition status');
  }
  return {
    carId: requiredString(body.carId, 'carId'),
    toStatus,
    idempotencyKey: requiredString(body.idempotencyKey, 'idempotencyKey', 128),
    reason: body.reason === undefined ? undefined : requiredString(body.reason, 'reason', 500),
  };
}

export function parseAvailabilityBody(value) {
  const body = objectBody(value);
  exactKeys(body, ['carId', 'isAvailable', 'latitude', 'longitude', 'heading', 'idempotencyKey']);
  if (typeof body.isAvailable !== 'boolean') throw badRequest('INVALID_FIELD', 'isAvailable must be boolean');
  const latitude = optionalFinite(body.latitude, 'latitude', -90, 90);
  const longitude = optionalFinite(body.longitude, 'longitude', -180, 180);
  if ((latitude === undefined) !== (longitude === undefined)) {
    throw badRequest('INCOMPLETE_LOCATION', 'latitude and longitude must be provided together');
  }
  if (body.isAvailable && (latitude === undefined || longitude === undefined)) {
    throw badRequest('LOCATION_REQUIRED', 'latitude and longitude are required when becoming available');
  }
  if (body.heading !== undefined && latitude === undefined) {
    throw badRequest('INCOMPLETE_LOCATION', 'heading requires latitude and longitude');
  }
  return {
    carId: requiredString(body.carId, 'carId'),
    isAvailable: body.isAvailable,
    latitude,
    longitude,
    heading: optionalFinite(body.heading, 'heading', 0, 360),
    idempotencyKey: requiredString(body.idempotencyKey, 'idempotencyKey', 128),
  };
}

export function parseLocationBody(value) {
  const body = objectBody(value);
  exactKeys(body, ['carId', 'latitude', 'longitude', 'heading', 'accuracy', 'timestamp', 'idempotencyKey']);
  const timestamp = requiredString(body.timestamp, 'timestamp', 64);
  if (!Number.isFinite(Date.parse(timestamp))) throw badRequest('INVALID_FIELD', 'timestamp must be ISO-8601');
  const latitude = optionalFinite(body.latitude, 'latitude', -90, 90);
  const longitude = optionalFinite(body.longitude, 'longitude', -180, 180);
  if (latitude === undefined || longitude === undefined) {
    throw badRequest('INCOMPLETE_LOCATION', 'latitude and longitude are required');
  }
  return {
    carId: requiredString(body.carId, 'carId'),
    latitude,
    longitude,
    heading: optionalFinite(body.heading, 'heading', 0, 360),
    accuracy: optionalFinite(body.accuracy, 'accuracy', 0, 10000),
    timestamp,
    idempotencyKey: requiredString(body.idempotencyKey, 'idempotencyKey', 128),
  };
}

export function parseSOSBody(value) {
  const body = objectBody(value);
  exactKeys(body, ['carId', 'orderId', 'latitude', 'longitude', 'idempotencyKey']);
  const latitude = optionalFinite(body.latitude, 'latitude', -90, 90);
  const longitude = optionalFinite(body.longitude, 'longitude', -180, 180);
  if ((latitude === undefined) !== (longitude === undefined)) {
    throw badRequest('INCOMPLETE_LOCATION', 'latitude and longitude must be provided together');
  }
  return {
    carId: requiredString(body.carId, 'carId'),
    orderId: body.orderId === undefined || body.orderId === null
      ? undefined
      : requiredString(body.orderId, 'orderId'),
    latitude,
    longitude,
    idempotencyKey: requiredString(body.idempotencyKey, 'idempotencyKey', 128),
  };
}

export function parseMessageBody(value) {
  const body = objectBody(value);
  exactKeys(body, ['content', 'iv', 'clientMessageId', 'idempotencyKey']);
  return {
    content: requiredString(body.content, 'content', 12000),
    iv: requiredString(body.iv, 'iv', 512),
    clientMessageId: body.clientMessageId ? requiredString(body.clientMessageId, 'clientMessageId', 128) : undefined,
    idempotencyKey: requiredString(body.idempotencyKey, 'idempotencyKey', 128),
  };
}

export function parsePassengerFeedbackBody(value) {
  const body = objectBody(value);
  exactKeys(body, ['rating', 'comment', 'idempotencyKey']);
  if (!Number.isInteger(body.rating) || body.rating < 1 || body.rating > 5) {
    throw badRequest('INVALID_FIELD', 'rating must be an integer between 1 and 5', { field: 'rating' });
  }
  return {
    rating: body.rating,
    comment: body.comment === undefined ? undefined : requiredString(body.comment, 'comment', 1000),
    idempotencyKey: requiredString(body.idempotencyKey, 'idempotencyKey', 128),
  };
}

export function parseSessionBody(value) {
  const body = objectBody(value);
  exactKeys(body, ['sessionId', 'sessionToken', 'fcmToken', 'carId']);
  return {
    sessionId: requiredString(body.sessionId, 'sessionId', 256),
    sessionToken: requiredString(body.sessionToken, 'sessionToken', 512),
    fcmToken: body.fcmToken === undefined || body.fcmToken === null
      ? body.fcmToken
      : requiredString(body.fcmToken, 'fcmToken', 4096),
    ...(body.carId === undefined ? {} : { carId: requiredString(body.carId, 'carId', 256) }),
  };
}

export function parsePageQuery(query = {}) {
  exactKeys(query, ['limit', 'nextToken']);
  const limit = query.limit === undefined ? 20 : Number(query.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw badRequest('INVALID_LIMIT', 'limit must be 1..50');
  return { limit, nextToken: query.nextToken ? requiredString(query.nextToken, 'nextToken', 4096) : undefined };
}

export function parseWalletQuery(query = {}) {
  exactKeys(query, ['refreshStripe']);
  if (query.refreshStripe === undefined) return { refreshStripe: false };
  if (!['true', 'false'].includes(query.refreshStripe)) {
    throw badRequest('INVALID_FIELD', 'refreshStripe must be true or false', { field: 'refreshStripe' });
  }
  return { refreshStripe: query.refreshStripe === 'true' };
}

export function parseBankAccountBody(value) {
  const body = objectBody(value);
  exactKeys(body, ['clabe', 'idempotencyKey']);
  const clabe = requiredString(body.clabe, 'clabe', 18).replace(/\s+/g, '');
  if (!/^\d{18}$/.test(clabe)) throw badRequest('INVALID_FIELD', 'clabe must contain 18 digits', { field: 'clabe' });
  const weights = [3, 7, 1];
  const sum = clabe.slice(0, 17).split('').reduce((total, digit, index) => total + (Number(digit) * weights[index % 3]) % 10, 0);
  if ((10 - (sum % 10)) % 10 !== Number(clabe[17])) throw badRequest('INVALID_FIELD', 'clabe checksum is invalid', { field: 'clabe' });
  return { clabe, idempotencyKey: requiredString(body.idempotencyKey, 'idempotencyKey', 128) };
}

export function parseHistoryQuery(query = {}) {
  exactKeys(query, ['limit', 'nextToken', 'fromDate']);
  const page = parsePageQuery({ limit: query.limit, nextToken: query.nextToken });
  if (query.fromDate !== undefined && !Number.isFinite(Date.parse(query.fromDate))) {
    throw badRequest('INVALID_FIELD', 'fromDate must be ISO-8601', { field: 'fromDate' });
  }
  return { ...page, fromDate: query.fromDate };
}

export function parseOnboardingLinkBody(value) {
  const body = objectBody(value);
  exactKeys(body, ['returnUrl', 'refreshUrl', 'idempotencyKey']);
  const returnUrl = requiredString(body.returnUrl, 'returnUrl', 2048);
  const refreshUrl = requiredString(body.refreshUrl, 'refreshUrl', 2048);
  for (const [field, valueToCheck] of [['returnUrl', returnUrl], ['refreshUrl', refreshUrl]]) {
    let parsed;
    try { parsed = new URL(valueToCheck); } catch { throw badRequest('INVALID_FIELD', `${field} must be an absolute URL`, { field }); }
    if (parsed.protocol !== 'https:') throw badRequest('INVALID_FIELD', `${field} must use https`, { field });
  }
  return { returnUrl, refreshUrl, idempotencyKey: requiredString(body.idempotencyKey, 'idempotencyKey', 128) };
}

export function parseConnectSessionBody(value) {
  const body = objectBody(value);
  exactKeys(body, ['idempotencyKey']);
  return { idempotencyKey: requiredString(body.idempotencyKey, 'idempotencyKey', 128) };
}

export function parseBackupMethodLinkBody(value) {
  const body = objectBody(value);
  exactKeys(body, ['successUrl', 'cancelUrl', 'consentAccepted', 'idempotencyKey']);
  if (body.consentAccepted !== true) {
    throw badRequest('BACKUP_CONSENT_REQUIRED', 'Explicit consent is required before saving a backup card');
  }
  const successUrl = requiredString(body.successUrl, 'successUrl', 2048);
  const cancelUrl = requiredString(body.cancelUrl, 'cancelUrl', 2048);
  for (const [field, valueToCheck] of [['successUrl', successUrl], ['cancelUrl', cancelUrl]]) {
    let parsed;
    try { parsed = new URL(valueToCheck); } catch { throw badRequest('INVALID_FIELD', `${field} must be an absolute URL`, { field }); }
    if (parsed.protocol !== 'https:') throw badRequest('INVALID_FIELD', `${field} must use https`, { field });
  }
  if (!successUrl.includes('{CHECKOUT_SESSION_ID}')) {
    throw badRequest('INVALID_FIELD', 'successUrl must include {CHECKOUT_SESSION_ID}', { field: 'successUrl' });
  }
  return {
    successUrl,
    cancelUrl,
    consentAccepted: true,
    idempotencyKey: requiredString(body.idempotencyKey, 'idempotencyKey', 128),
  };
}

export function parseBackupMethodConfirmBody(value) {
  const body = objectBody(value);
  exactKeys(body, ['sessionId', 'idempotencyKey']);
  const sessionId = requiredString(body.sessionId, 'sessionId', 256);
  if (!/^cs_(?:test_|live_)?[A-Za-z0-9_]+$/.test(sessionId)) {
    throw badRequest('INVALID_FIELD', 'sessionId is not a Stripe Checkout Session identifier', { field: 'sessionId' });
  }
  return { sessionId, idempotencyKey: requiredString(body.idempotencyKey, 'idempotencyKey', 128) };
}

/**
 * Starts the native PaymentSheet backup-card flow.  The client only proves
 * that the disclosure was accepted; card fields never cross this boundary.
 */
export function parseBackupMethodSetupIntentBody(value) {
  const body = objectBody(value);
  exactKeys(body, ['consentAccepted', 'idempotencyKey']);
  if (body.consentAccepted !== true) {
    throw badRequest('BACKUP_CONSENT_REQUIRED', 'Explicit consent is required before saving a backup card');
  }
  return {
    consentAccepted: true,
    idempotencyKey: requiredString(body.idempotencyKey, 'idempotencyKey', 128),
  };
}

export function parseBackupMethodSetupConfirmBody(value) {
  const body = objectBody(value);
  exactKeys(body, ['setupIntentId', 'idempotencyKey']);
  const setupIntentId = requiredString(body.setupIntentId, 'setupIntentId', 256);
  if (!/^seti_(?:test_|live_)?[A-Za-z0-9_]+$/.test(setupIntentId) || setupIntentId.includes('_secret_')) {
    throw badRequest('INVALID_FIELD', 'setupIntentId is not a Stripe SetupIntent identifier', { field: 'setupIntentId' });
  }
  return { setupIntentId, idempotencyKey: requiredString(body.idempotencyKey, 'idempotencyKey', 128) };
}

export function parseDriverProfileBody(value) {
  const body = objectBody(value);
  exactKeys(body, [
    'phone', 'firstName', 'lastName', 'city', 'curp', 'vehicleBrand',
    'vehicleModel', 'vehicleYear', 'vehiclePlate', 'vehicleTier',
    'licenseNumberText', 'autoColor', 'documents', 'createdAt', 'idempotencyKey', 'financialProfile', 'stripeTermsVersion',
  ]);
  if (!body.financialProfile) throw badRequest('FINANCIAL_PROFILE_REQUIRED', 'Completa tu fecha de nacimiento, RFC y domicilio antes de enviar el registro.');
  if (body.stripeTermsVersion !== STRIPE_AGREEMENT_VERSION) throw badRequest('STRIPE_AGREEMENT_REQUIRED', 'Acepta las condiciones para activar los depósitos.');
  const documents = objectBody(body.documents);
  exactKeys(documents, [
    'profilePhotoUri', 'licensePhotoUri', 'inePhotoUri', 'ineBackPhotoUri', 'circulationCardPhotoUri',
  ]);
  const createdAt = requiredString(body.createdAt, 'createdAt', 64);
  if (!Number.isFinite(Date.parse(createdAt))) {
    throw badRequest('INVALID_FIELD', 'createdAt must be ISO-8601', { field: 'createdAt' });
  }
  const profile = {
    phone: requiredString(body.phone, 'phone', 20),
    firstName: requiredString(body.firstName, 'firstName', 100),
    lastName: requiredString(body.lastName, 'lastName', 100),
    city: requiredString(body.city, 'city', 120),
    curp: requiredString(body.curp, 'curp', 18).toUpperCase(),
    financialProfile: parseFinancialProfile(body.financialProfile, { curp: body.curp }),
    stripeTermsVersion: body.stripeTermsVersion,
    vehicleBrand: requiredString(body.vehicleBrand, 'vehicleBrand', 100),
    vehicleModel: requiredString(body.vehicleModel, 'vehicleModel', 100),
    vehicleYear: requiredString(body.vehicleYear, 'vehicleYear', 4),
    vehiclePlate: requiredString(body.vehiclePlate, 'vehiclePlate', 16).toUpperCase(),
    vehicleTier: requiredString(body.vehicleTier, 'vehicleTier', 80),
    licenseNumberText: requiredString(body.licenseNumberText, 'licenseNumberText', 100),
    autoColor: requiredString(body.autoColor, 'autoColor', 80),
    documents: {
      profilePhotoUri: requiredString(documents.profilePhotoUri, 'documents.profilePhotoUri', 2048),
      licensePhotoUri: requiredString(documents.licensePhotoUri, 'documents.licensePhotoUri', 2048),
      inePhotoUri: requiredString(documents.inePhotoUri, 'documents.inePhotoUri', 2048),
      ineBackPhotoUri: requiredString(documents.ineBackPhotoUri, 'documents.ineBackPhotoUri', 2048),
      circulationCardPhotoUri: requiredString(documents.circulationCardPhotoUri, 'documents.circulationCardPhotoUri', 2048),
    },
    createdAt,
  };
  if (!/^\+52\d{10}$/.test(profile.phone)) throw badRequest('INVALID_FIELD', 'phone must be a Mexican E.164 number', { field: 'phone' });
  for (const field of ['firstName', 'lastName']) {
    if (!/^[\p{L}][\p{L}\p{M} '\u2019-]{0,99}$/u.test(profile[field])) throw badRequest('INVALID_FIELD', 'Escribe tu nombre y apellidos como aparecen en tu identificación.', { field });
  }
  if (!/[\p{L}]/u.test(profile.city)) throw badRequest('INVALID_FIELD', 'Selecciona la ciudad de tu domicilio.', { field: 'city' });
  if (!isValidCurp(profile.curp)) throw badRequest('INVALID_FIELD', 'La CURP no es válida. Copia sus 18 caracteres desde tu documento oficial.', { field: 'curp' });
  if (!/^(19|20)\d{2}$/.test(profile.vehicleYear)) throw badRequest('INVALID_FIELD', 'vehicleYear is invalid', { field: 'vehicleYear' });
  if (!/^[A-Z0-9-]{6,10}$/.test(profile.vehiclePlate)) throw badRequest('INVALID_FIELD', 'vehiclePlate is invalid', { field: 'vehiclePlate' });
  if (!profile.documents.profilePhotoUri.startsWith('protected/') && !profile.documents.profilePhotoUri.startsWith('private/')) {
    throw badRequest('INVALID_FIELD', 'profilePhotoUri must use protected or private storage', { field: 'documents.profilePhotoUri' });
  }
  for (const field of ['licensePhotoUri', 'inePhotoUri', 'circulationCardPhotoUri']) {
    if (!profile.documents[field].startsWith('private/')) {
      throw badRequest('INVALID_FIELD', `${field} must use private storage`, { field: `documents.${field}` });
    }
  }
  if (!profile.documents.ineBackPhotoUri.startsWith('private/')) {
    throw badRequest('INVALID_FIELD', 'ineBackPhotoUri must use private storage', { field: 'documents.ineBackPhotoUri' });
  }
  if (profile.documents.inePhotoUri === profile.documents.ineBackPhotoUri) {
    throw badRequest('INVALID_FIELD', 'INE front and back must be separate photos', { field: 'documents.ineBackPhotoUri' });
  }
  return {
    ...profile,
    idempotencyKey: requiredString(body.idempotencyKey, 'idempotencyKey', 128),
  };
}
