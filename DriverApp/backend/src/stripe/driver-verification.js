import { badRequest } from '../errors.js';

export const STRIPE_AGREEMENT_VERSION = 'connect-mx-2026-09-15';
export function parseFinancialProfile(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw badRequest('FINANCIAL_PROFILE_REQUIRED', 'Completa tus datos para recibir depósitos.');
  const allowed = ['birthDate', 'rfc', 'addressLine1', 'addressLine2', 'state', 'postalCode'];
  if (Object.keys(value).some(key => !allowed.includes(key))) throw badRequest('INVALID_FIELD', 'Datos financieros no reconocidos.');
  const result = {};
  for (const key of allowed) {
    const text = typeof value[key] === 'string' ? value[key].trim() : '';
    if ((!text && key !== 'addressLine2') || text.length > 200) throw badRequest('INVALID_FIELD', 'Completa el dato solicitado.', { field: key });
    result[key] = text;
  }
  result.rfc = result.rfc.toUpperCase();
  if (!/^[A-ZÑ&]{4}\d{6}[A-Z0-9]{3}$/.test(result.rfc)) throw badRequest('INVALID_FIELD', 'Escribe tu RFC personal de 13 caracteres.', { field: 'rfc' });
  if (!/^\d{5}$/.test(result.postalCode)) throw badRequest('INVALID_FIELD', 'El código postal debe tener 5 dígitos.', { field: 'postalCode' });
  const date = new Date(`${result.birthDate}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(result.birthDate) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== result.birthDate) throw badRequest('INVALID_FIELD', 'Revisa tu fecha de nacimiento.', { field: 'birthDate' });
  const today = new Date();
  const adult = new Date(Date.UTC(today.getUTCFullYear() - 18, today.getUTCMonth(), today.getUTCDate()));
  if (date > adult || date.getUTCFullYear() < 1900) throw badRequest('INVALID_FIELD', 'Debes ser mayor de edad.', { field: 'birthDate' });
  return result;
}

export function driverAccountForm({ driverSub, email, profile, businessUrl }) {
  const data = parseFinancialProfile(profile?.financialProfile);
  if (!profile?.firstName || !profile?.lastName || !profile?.phone || !profile?.city || !email) throw badRequest('DRIVER_PROFILE_REQUIRED', 'Completa tu expediente de conductor.');
  const [year, month, day] = data.birthDate.split('-');
  if (businessUrl && !/^https:\/\/[^\s]+$/.test(businessUrl)) throw badRequest('STRIPE_BUSINESS_URL_INVALID', 'GO DELUXE debe revisar la dirección pública del servicio.');
  const form = new URLSearchParams({
    'metadata[driver_sub]': driverSub,
    'metadata[onboarding_flow]': 'godeluxe_custom_v1',
    business_type: 'individual', email,
    'individual[first_name]': profile.firstName,
    'individual[last_name]': profile.lastName,
    'individual[email]': email,
    'individual[phone]': profile.phone,
    'individual[dob][year]': year, 'individual[dob][month]': month, 'individual[dob][day]': day,
    'individual[id_number]': data.rfc,
    'individual[address][country]': 'MX',
    'individual[address][city]': profile.city,
    'individual[address][line1]': data.addressLine1,
    'individual[address][state]': data.state,
    'individual[address][postal_code]': data.postalCode,
    'business_profile[mcc]': '4121',
    'business_profile[product_description]': 'Servicio de transporte de pasajeros solicitado mediante GO DELUXE.',
  });
  if (data.addressLine2) form.set('individual[address][line2]', data.addressLine2);
  if (businessUrl) form.set('business_profile[url]', businessUrl);
  return form;
}
