import i18n from '../../i18n';

export const getAuthErrorParts = (err: unknown) => {
  if (typeof err === 'string') return { message: err, name: '' };

  const anyError = err as { message?: string; messageText?: string; name?: string; code?: string; __type?: string };
  return {
    message: anyError?.message || anyError?.messageText || String(err || ''),
    name: anyError?.name || anyError?.code || anyError?.__type || '',
  };
};

export const translateAuthError = (err: unknown): string => {
  if (!err) return i18n.t('auth.errors.unexpected', 'Ocurrió un error inesperado.');

  const { message, name } = getAuthErrorParts(err);
  const lowerMessage = message.toLowerCase();
  const lowerName = name.toLowerCase();

  // Validation errors generated locally already describe the Mexican phone
  // number requirement and should be shown unchanged.
  if (lowerMessage.includes('número celular') || lowerMessage.includes('numero celular')) return message;

  // Account preflight messages are generated before Cognito/Infobip is called.
  if (lowerMessage.includes('no se envió ningún sms')) return message;

  if (
    lowerName.includes('codemismatch') ||
    lowerMessage.includes('mismatch') ||
    lowerMessage.includes('incorrect') ||
    lowerMessage.includes('código incorrecto') ||
    lowerMessage.includes('codigo incorrecto')
  ) {
    return 'El código no es correcto. Revísalo e inténtalo de nuevo.';
  }

  // An SMS OTP is attached to the active Cognito sign-in challenge. In React
  // Native Amplify only keeps that challenge in memory, so a reload or an
  // expired challenge can invalidate the session while the numeric code is
  // still correct. Do not present this as a wrong-code error.
  if (
    lowerMessage.includes('invalid session') ||
    lowerMessage.includes('invalid sign in state') ||
    lowerMessage.includes('invalid sign-in state') ||
    lowerMessage.includes('sign in state')
  ) {
    return 'La sesión de acceso de este código ya no está activa. No se envió ningún SMS adicional.';
  }

  if (lowerName.includes('expiredcode') || lowerMessage.includes('expired') || lowerMessage.includes('expirado')) {
    return 'El código venció. Solicita uno nuevo.';
  }

  if (lowerName.includes('limitexceeded') || lowerMessage.includes('limit exceeded') || lowerMessage.includes('excedido')) {
    return 'Has solicitado muchos códigos. Inténtalo de nuevo más tarde.';
  }

  if (
    lowerName.includes('code delivery') ||
    lowerMessage.includes('code delivery') ||
    lowerMessage.includes('sms')
  ) {
    return 'No fue posible enviar el SMS. Verifica tu número e inténtalo de nuevo.';
  }

  if (lowerName.includes('usernotfound')) {
    return 'No encontramos una cuenta con este número. Regresa para verificarlo y crear una cuenta.';
  }

  if (lowerName.includes('notauthorized')) {
    return 'No pudimos validar el acceso. Revisa el código o solicita uno nuevo.';
  }

  return message;
};

export const isUsernameExistsError = (err: unknown) => {
  const { message, name } = getAuthErrorParts(err);
  const details = `${name} ${message}`.toLowerCase();
  return details.includes('usernameexists') || details.includes('already exists');
};

export const isUserNotConfirmedError = (err: unknown) => {
  const { message, name } = getAuthErrorParts(err);
  const details = `${name} ${message}`.toLowerCase();
  return details.includes('usernotconfirmed') || details.includes('not confirmed');
};

export const isPostConfirmationError = (err: unknown) => {
  const { message } = getAuthErrorParts(err);
  return message.toLowerCase().includes('postconfirmation');
};
