import { badRequest } from '../errors.js';
import { financialProfileIssues, normalizeRfc, mexicanStateCode } from '../validation/mexican-identity.js';

export const STRIPE_AGREEMENT_VERSION = 'connect-mx-2026-09-15';
export function parseFinancialProfile(value, context = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw badRequest('FINANCIAL_PROFILE_REQUIRED', 'Completa tus datos para recibir depósitos.');
  const allowed = ['birthDate', 'rfc', 'addressLine1', 'addressLine2', 'state', 'postalCode'];
  if (Object.keys(value).some(key => !allowed.includes(key))) throw badRequest('INVALID_FIELD', 'Datos financieros no reconocidos.');
  const result = {};
  for (const key of allowed) {
    const text = typeof value[key] === 'string' ? value[key].trim() : '';
    result[key] = text;
  }
  result.rfc = normalizeRfc(result.rfc);
  const issues = financialProfileIssues(result, context);
  const first = Object.entries(issues)[0];
  if (first) throw badRequest('INVALID_FIELD', first[1], { field: first[0], fields: issues });
  return result;
}

export function driverAccountForm({ driverSub, email, profile, businessUrl }) {
  const data = parseFinancialProfile(profile?.financialProfile, { curp: profile?.curp });
  for (const field of ['firstName', 'lastName', 'phone', 'city', 'curp']) {
    if (typeof profile?.[field] !== 'string' || !profile[field].trim()) throw badRequest('INVALID_FIELD', 'Completa tus datos personales antes de activar los depósitos.', { field });
  }
  if (!/^[\p{L}][\p{L}\p{M} '\u2019-]{0,99}$/u.test(profile.firstName.trim())) throw badRequest('INVALID_FIELD', 'Escribe tu nombre como aparece en tu identificación.', { field: 'firstName' });
  if (!/^[\p{L}][\p{L}\p{M} '\u2019-]{0,99}$/u.test(profile.lastName.trim())) throw badRequest('INVALID_FIELD', 'Escribe tus apellidos como aparecen en tu identificación.', { field: 'lastName' });
  if (!/^\+52\d{10}$/.test(profile.phone.trim())) throw badRequest('INVALID_FIELD', 'Revisa tu teléfono: debe tener 10 números de México.', { field: 'phone' });
  if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) throw badRequest('INVALID_FIELD', 'Revisa el correo electrónico de tu cuenta.', { field: 'email' });
  const [year, month, day] = data.birthDate.split('-');
  if (!businessUrl || !/^https:\/\/[^\s]+$/.test(businessUrl)) throw badRequest('STRIPE_BUSINESS_URL_INVALID', 'GO DELUXE debe revisar la dirección pública del servicio.');
  const form = new URLSearchParams({
    'metadata[driver_sub]': driverSub,
    'metadata[onboarding_flow]': 'godeluxe_custom_v1',
    business_type: 'individual', email: email.trim(),
    'individual[first_name]': profile.firstName.trim(),
    'individual[last_name]': profile.lastName.trim(),
    'individual[email]': email.trim(),
    'individual[phone]': profile.phone.trim(),
    'individual[dob][year]': year, 'individual[dob][month]': month, 'individual[dob][day]': day,
    'individual[id_number]': data.rfc,
    'individual[address][country]': 'MX',
    'individual[address][city]': profile.city.trim(),
    'individual[address][line1]': data.addressLine1,
    'individual[address][state]': mexicanStateCode(data.state),
    'individual[address][postal_code]': data.postalCode,
    'business_profile[mcc]': '4121',
    'business_profile[product_description]': 'Servicio de transporte de pasajeros solicitado mediante GO DELUXE.',
  });
  if (data.addressLine2) form.set('individual[address][line2]', data.addressLine2);
  if (businessUrl) form.set('business_profile[url]', businessUrl);
  return form;
}

export function driverAccountCreateBody({ driverSub, email, profile, businessUrl }) {
  const form = driverAccountForm({ driverSub, email, profile, businessUrl });
  const acceptance = profile?.stripeAgreementAcceptance;
  if (acceptance?.version !== STRIPE_AGREEMENT_VERSION || typeof acceptance.ip !== 'string' || !acceptance.ip.trim() || !Number.isSafeInteger(acceptance.date) || acceptance.date <= 0) {
    throw badRequest('STRIPE_AGREEMENT_REQUIRED', 'Acepta las condiciones para activar los depósitos.');
  }
  const address = Object.fromEntries(['country', 'city', 'line1', 'line2', 'state', 'postal_code'].flatMap(key => {
    const value = form.get(`individual[address][${key}]`);
    return value ? [[key, value]] : [];
  }));
  return {
    contact_email: email.trim(), contact_phone: profile.phone.trim(),
    display_name: `${profile.firstName.trim()} ${profile.lastName.trim()}`,
    dashboard: 'none',
    identity: {
      country: 'mx', entity_type: 'individual',
      individual: {
        given_name: form.get('individual[first_name]'), surname: form.get('individual[last_name]'),
        email: email.trim(), phone: profile.phone.trim(), address,
        date_of_birth: { year: Number(form.get('individual[dob][year]')), month: Number(form.get('individual[dob][month]')), day: Number(form.get('individual[dob][day]')) },
        id_numbers: [{ type: 'mx_rfc', value: form.get('individual[id_number]') }],
      },
      attestations: { terms_of_service: { account: { date: new Date(acceptance.date * 1000).toISOString(), ip: acceptance.ip } } },
    },
    defaults: { currency: 'mxn', profile: { business_url: businessUrl, product_description: form.get('business_profile[product_description]') }, responsibilities: { fees_collector: 'application', losses_collector: 'application' } },
    configuration: { recipient: { capabilities: { stripe_balance: { stripe_transfers: { requested: true } } } } },
    metadata: { driver_sub: driverSub, onboarding_flow: 'godeluxe_custom_v2' },
    include: ['defaults', 'identity', 'configuration.recipient', 'requirements'],
  };
}
