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
  if (!err) return 'Ha ocurrido un error inesperado.';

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
    return 'Este correo electronico ya esta registrado. Por favor, intenta iniciar sesion o recuperar tu contrasena.';
  }

  if (
    lowerName.includes('invalidpassword') ||
    (lowerMessage.includes('password') && lowerMessage.includes('validation')) ||
    (lowerMessage.includes('contrasena') && lowerMessage.includes('minimo'))
  ) {
    return 'La contrasena debe tener al menos 8 caracteres.';
  }

  if (
    lowerName.includes('invalidparameter') ||
    (lowerMessage.includes('validation') && lowerMessage.includes('email')) ||
    (lowerMessage.includes('correo') && lowerMessage.includes('formato'))
  ) {
    return 'El formato del correo electronico ingresado no es valido.';
  }

  if (
    lowerName.includes('codemismatch') ||
    lowerMessage.includes('mismatch') ||
    lowerMessage.includes('incorrect') ||
    lowerMessage.includes('invalido') ||
    lowerMessage.includes('codigo incorrecto')
  ) {
    return 'El codigo de verificacion es incorrecto. Por favor, verificalo.';
  }

  if (
    lowerName.includes('expiredcode') ||
    lowerMessage.includes('expired') ||
    lowerMessage.includes('expirado')
  ) {
    return 'El codigo ha expirado. Por favor, solicita uno nuevo.';
  }

  if (
    lowerName.includes('limitexceeded') ||
    lowerMessage.includes('limit exceeded') ||
    lowerMessage.includes('excedido')
  ) {
    return 'Se ha excedido el limite de intentos. Por favor, intenta de nuevo mas tarde.';
  }

  if (
    lowerName.includes('notauthorized') ||
    lowerMessage.includes('incorrect username or password') ||
    lowerMessage.includes('incorrectas')
  ) {
    return 'Correo o contrasena incorrectos. Verifica tus credenciales.';
  }

  if (
    lowerName.includes('usernotfound') ||
    lowerMessage.includes('user does not exist') ||
    lowerMessage.includes('no se encontro')
  ) {
    return 'No existe una cuenta registrada con este correo electronico.';
  }

  if (
    lowerName.includes('usernotconfirmed') ||
    lowerMessage.includes('not confirmed') ||
    lowerMessage.includes('no verificado')
  ) {
    return 'Tu cuenta aun no ha sido verificada. Te hemos enviado un codigo de confirmacion.';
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
