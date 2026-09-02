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
  if (typeof err === 'string') return err;

  const { message, name } = getAuthErrorParts(err);
  const lowerMessage = message.toLowerCase();
  const lowerName = name.toLowerCase();
  const details = `${lowerName} ${lowerMessage}`;

  // Keep local phone validation compatible with the preserved SMS rollback.
  if (lowerMessage.includes('número celular') || lowerMessage.includes('numero celular')) return message;

  // SMS fallback preflight messages are already safe and user-facing.
  if (lowerMessage.includes('no se envió ningún sms')) return message;

  if (
    details.includes('codemismatch') ||
    (lowerMessage.includes('code') && lowerMessage.includes('mismatch')) ||
    lowerMessage.includes('código incorrecto') ||
    lowerMessage.includes('codigo incorrecto')
  ) {
    return i18n.t('auth.errors.cognitoCodeMismatch');
  }

  if (
    lowerMessage.includes('invalid session') ||
    lowerMessage.includes('invalid sign in state') ||
    lowerMessage.includes('invalid sign-in state') ||
    lowerMessage.includes('sign in state')
  ) {
    return i18n.t('auth.errors.sessionExpired');
  }

  if (details.includes('expiredcode') || lowerMessage.includes('expirado')) {
    return i18n.t('auth.errors.cognitoExpiredCode');
  }

  if (
    details.includes('limitexceeded') ||
    details.includes('toomanyrequests') ||
    lowerMessage.includes('excedido')
  ) {
    return i18n.t('auth.errors.cognitoLimitExceeded');
  }

  if (lowerMessage.includes('sms')) {
    return 'No fue posible enviar el SMS. Verifica tu número e inténtalo de nuevo.';
  }

  if (details.includes('codedelivery')) {
    return i18n.t('auth.errors.emailDelivery');
  }

  if (details.includes('usernameexists') || details.includes('aliasexists')) {
    return i18n.t('auth.errors.cognitoEmailExists');
  }

  if (
    details.includes('invalidpassword') ||
    (details.includes('invalidparameter') && lowerMessage.includes('password'))
  ) {
    return i18n.t('auth.errors.passwordPolicy');
  }

  if (details.includes('invalidparameter') && lowerMessage.includes('email')) {
    return i18n.t('auth.errors.cognitoInvalidEmail');
  }

  if (details.includes('passwordresetrequired')) {
    return i18n.t('auth.errors.passwordResetRequired');
  }

  if (details.includes('usernotconfirmed')) {
    return i18n.t('auth.errors.cognitoUserNotConfirmed');
  }

  if (details.includes('usernotfound')) {
    return i18n.t('auth.errors.cognitoUserNotFound');
  }

  if (details.includes('notauthorized')) {
    return i18n.t('auth.errors.cognitoNotAuthorized');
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
