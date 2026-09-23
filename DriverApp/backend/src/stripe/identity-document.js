import { badRequest } from '../errors.js';

export const isIdentityRequirement = field => typeof field === 'string' && /^individual\.verification\.document(?:\.(front|back))?$/.test(field);
export function identityStatus(account) {
  const requirements = account.requirements ?? {};
  const document = account.individual?.verification?.document ?? {};
  const documentAttached = Boolean(document.front || document.back);
  const documentRejected = (requirements.errors ?? []).some(error =>
    isIdentityRequirement(error.requirement) && /^verification_document_/.test(error.code ?? ''));
  const due = [...(requirements.currently_due ?? []), ...(requirements.past_due ?? []), ...(requirements.eventually_due ?? [])].some(isIdentityRequirement);
  const pending = (requirements.pending_verification ?? []).some(isIdentityRequirement) || account.individual?.verification?.status === 'pending';
  const verified = account.individual?.verification?.status === 'verified';
  return {
    status: pending ? 'PENDING' : due ? 'REQUIRED' : verified ? 'VERIFIED' : 'NOT_REQUIRED',
    payoutsEnabled: account.payouts_enabled === true,
    correctionRequired: due && (requirements.errors ?? []).some(error => isIdentityRequirement(error.requirement)),
    documentAttached,
    documentRejected,
  };
}

export function decodeIdentityImage(value) {
  if (typeof value !== 'string' || value.length > 1400000 || value.length < 8 || value.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) throw badRequest('IDENTITY_IMAGE_INVALID', 'Selecciona una foto JPEG válida de cada lado de la INE.');
  const bytes = Buffer.from(value, 'base64');
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff && bytes.at(-2) === 0xff && bytes.at(-1) === 0xd9;
  const png = bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (bytes.length > 1024 * 1024 || (!jpeg && !png)) throw badRequest('IDENTITY_IMAGE_INVALID', 'La foto debe ser JPEG o PNG y pesar como máximo 1 MB.');
  return bytes;
}
