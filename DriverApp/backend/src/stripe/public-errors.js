// Never show provider messages verbatim: they can contain English, PII or internal details.
export function stripeErrorPresentation(error = {}, context = 'wallet') {
  const code = String(error.code || '');
  const param = String(error.param || '').replace(/\[([^\]]+)\]/g, '.$1');
  const message = typeof error.message === 'string' ? error.message : '';
  const correction = context === 'registration'
    ? 'Revisa este dato en el registro y cópialo de tu documento.'
    : 'Contacta a soporte de GO DELUXE para corregir este dato en tu expediente.';
  const issue = (title, text, field) => ({ title, message: text, field, retryable: false });
  if (error.status >= 500 || error.status === 429 || /^(api_error|rate_limit|lock_timeout)$/.test(code)) {
    return { title: 'Inténtalo más tarde', message: 'El servicio de pagos no está disponible en este momento. Espera unos minutos y vuelve a intentarlo.', retryable: true };
  }
  if (/^(tax_id_invalid|id_number_invalid|invalid_tax_id|invalid_tax_id_format|invalid_id_number|verification_failed_tax_id_match|verification_failed_tax_id_not_issued)$/.test(code)
    || /(?:^|\.)(?:id_number|id_numbers|tax_id)(?:\.|$)/.test(param) || /(?:that\s+)?id number.*(?:not.*valid|invalid)|invalid.*tax.?id/i.test(message)) {
    return issue('Revisa tu RFC', `No se aceptó el RFC de tu registro. Debe ser tu RFC personal de 13 caracteres, incluida la homoclave del SAT. ${correction}`, 'rfc');
  }
  if (/^(postal_code_invalid|address_postal_code_invalid|invalid_address_city_state_postal_code)$/.test(code) || /postal_code$/.test(param) || /invalid\s+MX\s+postal\s+code/i.test(message)) {
    return issue('Revisa tu domicilio', `No se pudo comprobar tu código postal con tu estado y ciudad. ${correction}`, 'postalCode');
  }
  if (/invalid.*(?:bank|account_number)|routing_number_invalid|bank_account_(?:unusable|restricted|unverified|closed|verification_failed)/.test(code) || /external_account|account_number|routing_number/.test(param)) {
    return issue('Revisa tu CLABE', 'No se pudo aceptar la cuenta bancaria. Revisa los 18 números de tu CLABE y confirma con tu banco que la cuenta esté activa y pueda recibir depósitos en pesos.', 'clabe');
  }
  if (/invalid_dob|dob.*invalid|date_of_birth_(?:invalid|age_restriction)/.test(code) || /\.(?:dob|date_of_birth)(?:\.|$)/.test(param)) return issue('Revisa tu fecha de nacimiento', `No se aceptó tu fecha de nacimiento. ${correction}`, 'birthDate');
  if (/invalid_phone_number/.test(code) || /(?:^|\.)phone$/.test(param)) return issue('Revisa tu teléfono', `No se aceptó tu número de teléfono. ${correction}`, 'phone');
  if (/email_invalid/.test(code) || /(?:^|\.)email$/.test(param)) return issue('Revisa tu correo', `No se aceptó tu correo electrónico. ${correction}`, 'email');
  if (/invalid_address|invalid_street_address/.test(code) || /\.address\./.test(param)) return issue('Revisa tu domicilio', `No se pudo comprobar tu domicilio. ${correction}`, 'addressLine1');
  if (/verification_document|identity_document/.test(code) || /\.verification\.document/.test(param)) return issue('Revisa tu identificación', 'No se pudo verificar tu identificación. Contacta a soporte de GO DELUXE para revisar que las fotos estén completas, legibles y vigentes.', 'document');
  if (/tos_acceptance|business_profile/.test(param)) return issue('Necesitamos revisar tu cuenta', 'GO DELUXE necesita revisar la configuración de tus depósitos. Contacta a soporte para completar la activación.', 'account');
  if (/^(card_declined|expired_card|incorrect_cvc|incorrect_number|invalid_number|invalid_cvc|invalid_expiry_month|invalid_expiry_year)$/.test(code)) return issue('Revisa tu tarjeta', 'No se pudo guardar la tarjeta. Revisa sus datos y la fecha de vencimiento, o prueba con otra tarjeta.', 'card');
  return { title: 'No se pudo completar la operación', message: 'No pudimos completar la operación con el servicio de pagos. Vuelve a intentarlo en unos minutos. Si sigue pasando, contacta a soporte de GO DELUXE.', retryable: true };
}
