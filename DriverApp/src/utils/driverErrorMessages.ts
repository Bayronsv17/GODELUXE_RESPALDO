import { stripeErrorPresentation } from '../../backend/src/stripe/public-errors';

type ErrorLike = { code?: string; status?: number; message?: string; details?: Record<string, unknown> | null };
const fieldMessages: Record<string, string> = {
  firstName: 'Escribe tu nombre completo como aparece en tu identificación.',
  lastName: 'Escribe tus apellidos como aparecen en tu identificación.',
  city: 'Selecciona la ciudad de tu domicilio.',
  curp: 'La CURP no es válida. Copia sus 18 caracteres desde tu documento oficial.',
  rfc: 'Revisa tu RFC personal de 13 caracteres. Cópialo de tu constancia del SAT, incluida la homoclave.',
  birthDate: 'Revisa tu fecha de nacimiento. Debe coincidir con tu RFC y tu CURP, y debes tener al menos 18 años.',
  addressLine1: 'Escribe la calle y el número de tu domicilio.',
  addressLine2: 'Revisa la colonia y el número interior de tu domicilio.',
  state: 'Selecciona el estado de tu domicilio.',
  postalCode: 'Revisa los 5 números de tu código postal y que corresponda a tu estado y ciudad.',
  phone: 'Revisa tu número de teléfono: debe tener 10 números de México.',
  email: 'Revisa el correo electrónico de tu cuenta. Si necesitas corregirlo, contacta a soporte de GO DELUXE.',
  vehicleYear: 'Revisa el año de tu vehículo.',
  vehiclePlate: 'Revisa la placa de tu vehículo y escríbela sin espacios.',
};

export function driverErrorPresentation(error: unknown, context: 'registration' | 'wallet' = 'wallet') {
  const value: ErrorLike = error && typeof error === 'object' ? error : {};
  const code = value.code || '';
  const details = value.details;
  if (code === 'STRIPE_BACKUP_ACCOUNT_MISMATCH') return { title: 'Necesitamos revisar tu cuenta', message: 'La app y el servidor usan cuentas Stripe distintas. Contacta a soporte de GO DELUXE para corregir la configuración.' };
  if (/TIMEOUT|NETWORK|^HTTP_(408|429|5\d\d)$/.test(code)) return { title: 'No se pudo conectar', message: 'No pudimos comunicarnos con el servicio. Revisa tu conexión y vuelve a intentarlo.' };
  if (/SESSION|UNAUTHORIZED|AUTH_REQUIRED/.test(code) || value.status === 401) return { title: 'Vuelve a iniciar sesión', message: 'Tu sesión terminó. Inicia sesión de nuevo para continuar.' };
  if (code === 'DRIVER_NOT_APPROVED') return { title: 'Tu registro está en revisión', message: 'GO DELUXE debe aprobar tu registro antes de activar tus depósitos.' };
  if (/STRIPE_AGREEMENT_REQUIRED|IDENTITY_CONSENT_REQUIRED/.test(code)) return { title: 'Falta tu autorización', message: 'Acepta las condiciones y autoriza el envío de tus datos para continuar.' };
  if (/FINANCIAL_PROFILE_REQUIRED|DRIVER_VERIFICATION_REQUIRED|DRIVER_PROFILE_REQUIRED/.test(code)) return { title: 'Faltan datos en tu registro', message: context === 'registration' ? 'Completa tus datos personales, RFC y domicilio para continuar.' : 'Faltan datos en tu expediente para activar los depósitos. Contacta a soporte de GO DELUXE para completarlos.' };
  if (/STRIPE_(?:NOT_CONFIGURED|MODE_MISMATCH|CUSTOM_MIGRATION_REQUIRED|BUSINESS_URL_INVALID|ACCOUNT_BINDING_FAILED)/.test(code)) return { title: 'Necesitamos revisar tu cuenta', message: 'GO DELUXE necesita revisar la configuración de tus depósitos. Contacta a soporte para completar la activación.' };
  if (code === 'INVALID_FIELD' || code === 'INVALID_CLABE') {
    const field = typeof details?.field === 'string' ? details.field : '';
    // Only messages produced by our shared validation are displayed directly.
    const fields = details?.fields as Record<string, unknown> | undefined;
    const message = fields && typeof fields[field] === 'string' ? fields[field] as string : fieldMessages[field];
    if (context === 'wallet' && fieldMessages[field]) return { title: 'Revisa los datos de tu registro', message: `${message} Contacta a soporte de GO DELUXE para corregirlo en tu expediente.` };
    return { title: 'Revisa tus datos', message: message || (code === 'INVALID_CLABE' ? 'Revisa los 18 números de tu CLABE. Cópialos desde la aplicación o el estado de cuenta de tu banco.' : 'Hay un dato incompleto o incorrecto. Revisa los campos señalados en tu registro.') };
  }
  if (code.startsWith('STRIPE_') || details?.stripeCode || details?.stripeParam || /id number.*valid|invalid\s+MX\s+postal\s+code/i.test(value.message || '')) {
    return stripeErrorPresentation({ code: details?.stripeCode || code, param: details?.stripeParam, message: value.message }, context);
  }
  return { title: context === 'registration' ? 'No se pudo completar tu registro' : 'No se pudo completar la operación', message: context === 'registration' ? 'No pudimos guardar tu registro. Tus datos siguen en la app. Vuelve a intentarlo; si sigue pasando, contacta a soporte de GO DELUXE.' : 'No pudimos completar la operación. Vuelve a intentarlo; si sigue pasando, contacta a soporte de GO DELUXE.' };
}
