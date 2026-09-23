import { badRequest } from '../errors.js';

export const DOCUMENT_FIELDS = Object.freeze({
  profilePhoto: 'profilePhotoUri', license: 'licensePhotoUri',
  ine: 'inePhotoUri', ineBack: 'ineBackPhotoUri', circulationCard: 'circulationCardPhotoUri',
});
export const STATUSES = ['PENDING_APPROVAL', 'APPROVED', 'REJECTED'];
const exact = (value, keys) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw badRequest('INVALID_BODY', 'Expected an object');
  if (Object.keys(value).some(key => !keys.includes(key))) throw badRequest('UNEXPECTED_FIELDS', 'Unsupported fields');
};
export function identifier(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) throw badRequest('INVALID_ID', 'Invalid identifier');
  return value;
}
const text = (value, field, max = 1000) => {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw badRequest('INVALID_FIELD', `${field} is required`);
  return value.trim();
};
export function pageQuery(query = {}, list = false) {
  exact(query, list ? ['status', 'limit', 'nextToken'] : ['limit', 'nextToken']);
  const limit = query.limit === undefined ? 25 : Number(query.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw badRequest('INVALID_LIMIT', 'limit must be between 1 and 50');
  const status = query.status ?? 'PENDING_APPROVAL';
  if (list && !STATUSES.includes(status)) throw badRequest('INVALID_STATUS', 'Unsupported provider status');
  return { limit, ...(list ? { status } : {}), ...(query.nextToken ? { nextToken: text(query.nextToken, 'nextToken', 4096) } : {}) };
}
export function documentType(value) {
  if (!Object.hasOwn(DOCUMENT_FIELDS, value)) throw badRequest('INVALID_DOCUMENT_TYPE', 'Unsupported document type');
  return value;
}
export function decisionBody(body, action) {
  exact(body, ['expectedVersion', 'idempotencyKey', 'reason', 'comment', 'documentType', 'documentReviewTokens', 'checks']);
  const expectedVersion = text(body.expectedVersion, 'expectedVersion', 64);
  if (!/^[a-f0-9]{64}$/.test(expectedVersion)) throw badRequest('INVALID_VERSION', 'Use the version from the current driver detail');
  const parsed = {
    expectedVersion, idempotencyKey: identifier(body.idempotencyKey),
    ...(body.comment !== undefined ? { comment: text(body.comment, 'comment') } : {}),
  };
  if (action === 'approve') {
    if (body.reason !== undefined || body.documentType !== undefined) throw badRequest('UNEXPECTED_FIELDS', 'Approval does not accept a rejection reason');
    exact(body.checks, ['identityMatches', 'licenseValid', 'vehicleMatches']);
    if (!['identityMatches', 'licenseValid', 'vehicleMatches'].every(key => body.checks[key] === true)) {
      throw badRequest('REVIEW_CHECKS_REQUIRED', 'Confirm identity, valid license and vehicle');
    }
    const requiredTypes = Object.keys(DOCUMENT_FIELDS).filter(type => type !== 'ineBack');
    exact(body.documentReviewTokens, Object.keys(DOCUMENT_FIELDS));
    parsed.documentReviewTokens = Object.fromEntries(requiredTypes.map(type => [type, identifier(body.documentReviewTokens[type])]));
    if (body.documentReviewTokens.ineBack !== undefined) parsed.documentReviewTokens.ineBack = identifier(body.documentReviewTokens.ineBack);
    parsed.checks = { identityMatches: true, licenseValid: true, vehicleMatches: true };
  } else {
    if (body.checks !== undefined || body.documentReviewTokens !== undefined) throw badRequest('UNEXPECTED_FIELDS', 'Review receipts apply only to approval');
    parsed.reason = text(body.reason, 'reason');
    if (body.documentType !== undefined) parsed.documentType = documentType(body.documentType);
  }
  return parsed;
}
