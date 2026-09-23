import { createHash } from 'node:crypto';
import { DOCUMENT_FIELDS } from './contracts.js';
import { conflict } from '../errors.js';

export const pick = (object, keys) => Object.fromEntries(keys.filter(key => object?.[key] !== undefined).map(key => [key, object[key]]));
const sorted = value => Array.isArray(value) ? value.map(sorted) : value && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, sorted(value[key])])) : value;
export const digest = value => createHash('sha256').update(JSON.stringify(sorted(value))).digest('hex');
export const profileKeys = ['userId', 'firstName', 'lastName', 'phone', 'city', 'curp', 'vehicleBrand', 'vehicleModel', 'vehicleYear', 'vehiclePlate', 'vehicleTier', 'licenseNumberText', 'autoColor', 'createdAt', 'updatedAt'];
export const providerKeys = ['id', 'userId', 'email', 'username', 'status', 'statusIndex', 'isBlocked', 'rejectionReason', 'reviewedAt', 'reviewedBy', 'reviewAction', 'reviewVersion', 'createdAt', 'updatedAt'];
export const reviewVersion = (provider, profile) => digest({ provider: pick(provider, providerKeys), profile });
export function assertIdentity(provider, profile) {
  if (!provider?.userId || (profile && (profile.driverSub !== provider.userId || profile.userId !== provider.userId))) {
    throw conflict('DRIVER_IDENTITY_MISMATCH', 'Provider and private profile identities do not match');
  }
}
export function documentList(profile) {
  return Object.entries(DOCUMENT_FIELDS)
    .filter(([type]) => type !== 'ineBack' || Boolean(profile?.documents?.ineBackPhotoUri))
    .map(([type, field]) => ({ type, present: Boolean(profile?.documents?.[field]) }));
}
