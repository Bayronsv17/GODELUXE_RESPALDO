import i18n from '../../i18n';

export const getAuthErrorParts = (err: unknown) => {
  if (typeof err === 'string') {
    return { message: err, name: '' };
  }

  const anyError = err as any;
  return {
    message: anyError?.message || anyError?.messageText || String(err || ''),
    name: anyError?.name || anyError?.code || anyError?.__type || '',
  };
};

export const translateAuthError = (err: unknown): string => {
  if (!err) return i18n.t('auth.errors.unexpected', 'An unexpected error occurred.');

  const { message, name } = getAuthErrorParts(err);
  const lowerMessage = message.toLowerCase();
  const lowerName = name.toLowerCase();

  if (
    lowerName.includes('usernameexists') ||
    lowerName.includes('useralreadyexists') ||
    lowerMessage.includes('already exists') ||
    lowerMessage.includes('alreadyexists') ||
    lowerMessage.includes('ya existe') ||
    lowerMessage.includes('registrado')
  ) {
    return i18n.t('auth.errors.cognitoEmailExists', 'This email is already registered. Please try signing in or recovering your password.');
  }

  if (
    lowerName.includes('invalidpassword') ||
    (lowerMessage.includes('password') && lowerMessage.includes('validation')) ||
    (lowerMessage.includes('contrasena') && lowerMessage.includes('minimo'))
  ) {
    return i18n.t('auth.errors.cognitoInvalidPassword', 'Password must be at least 8 characters.');
  }

  if (
    lowerName.includes('invalidparameter') ||
    (lowerMessage.includes('validation') && lowerMessage.includes('email')) ||
    (lowerMessage.includes('correo') && lowerMessage.includes('formato'))
  ) {
    return i18n.t('auth.errors.cognitoInvalidEmail', 'The email format is not valid.');
  }

  if (
    lowerName.includes('codemismatch') ||
    lowerMessage.includes('mismatch') ||
    lowerMessage.includes('incorrect') ||
    lowerMessage.includes('invalido') ||
    lowerMessage.includes('codigo incorrecto')
  ) {
    return i18n.t('auth.errors.cognitoCodeMismatch', 'The verification code is incorrect. Please check it.');
  }

  if (
    lowerName.includes('expiredcode') ||
    lowerMessage.includes('expired') ||
    lowerMessage.includes('expirado')
  ) {
    return i18n.t('auth.errors.cognitoExpiredCode', 'The code has expired. Please request a new one.');
  }

  if (
    lowerName.includes('limitexceeded') ||
    lowerMessage.includes('limit exceeded') ||
    lowerMessage.includes('excedido')
  ) {
    return i18n.t('auth.errors.cognitoLimitExceeded', 'Too many attempts. Please try again later.');
  }

  if (
    lowerName.includes('notauthorized') ||
    lowerMessage.includes('incorrect username or password') ||
    lowerMessage.includes('incorrectas')
  ) {
    return i18n.t('auth.errors.cognitoNotAuthorized', 'Email or password is incorrect. Check your credentials.');
  }

  if (
    lowerName.includes('usernotfound') ||
    lowerMessage.includes('user does not exist') ||
    lowerMessage.includes('no se encontro')
  ) {
    return i18n.t('auth.errors.cognitoUserNotFound', 'There is no account registered with this email.');
  }

  if (
    lowerName.includes('usernotconfirmed') ||
    lowerMessage.includes('not confirmed') ||
    lowerMessage.includes('no verificado')
  ) {
    return i18n.t('auth.errors.cognitoUserNotConfirmed', 'Your account has not been verified yet. We sent you a confirmation code.');
  }

  return message;
};

export const isUsernameExistsError = (err: unknown) => {
  const { message, name } = getAuthErrorParts(err);
  const lowerMessage = message.toLowerCase();
  const lowerName = name.toLowerCase();

  return (
    lowerName.includes('usernameexists') ||
    lowerName.includes('useralreadyexists') ||
    lowerMessage.includes('already exists') ||
    lowerMessage.includes('alreadyexists') ||
    lowerMessage.includes('ya existe') ||
    lowerMessage.includes('registrado')
  );
};

export const isUserNotConfirmedError = (err: unknown) => {
  const { message, name } = getAuthErrorParts(err);
  const lowerMessage = message.toLowerCase();
  const lowerName = name.toLowerCase();

  return (
    lowerName.includes('usernotconfirmed') ||
    lowerMessage.includes('not confirmed') ||
    lowerMessage.includes('no verificado')
  );
};

export const isPostConfirmationError = (err: unknown) => {
  const { message } = getAuthErrorParts(err);
  const lowerMessage = message.toLowerCase();

  return lowerMessage.includes('postconfirmation failed') || lowerMessage.includes('post confirmation');
};
