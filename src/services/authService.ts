/**
 * authService — Abstracción del módulo de autenticación de Amplify Gen2.
 *
 * architecture.prompt.md: Servicios aislados — ningún hook ni componente
 *   llama a aws-amplify/auth directamente. Todo el acceso pasa por aquí.
 * core.prompt.md: Sin `any`, tipado estricto, manejo de errores obligatorio.
 *
 * Razón del wrapper:
 *  - Testeable: se mockea este módulo en tests, no la lib externa.
 *  - Intercambiable: si se migra de Cognito, solo cambia este archivo.
 *  - Sin lógica de React — puro TS, sin hooks ni estado.
 */

import {
  signUp,
  confirmSignUp,
  signIn,
  confirmSignIn,
  autoSignIn,
  signOut,
  getCurrentUser,
  fetchUserAttributes,
  fetchAuthSession,
  resendSignUpCode,
  resetPassword,
  confirmResetPassword,
  updateUserAttribute,
  confirmUserAttribute,
  type SignUpOutput,
  type SignInOutput,
} from 'aws-amplify/auth';
import type { AuthUser } from '../store/useAuthStore';
import { PHONE_RESOLVER_URL } from '@env';
import {
  normalizeAuthIdentifier,
  normalizeEmailAddress,
  normalizePhoneNumber,
} from '../utils/authIdentifier';

// Timeouts diferenciados por criticidad.
// Login inicial puede tomar más tiempo (red + SRP); sesión en background
// debe ser agresivo para no trabar la UI pero tolerante a 3G/emulador.
// Antes 6s/8s causaba "La sesion tardo demasiado" en emulador 3G throttled aún con WiFi 300Mb host.
const LOGIN_TIMEOUT_MS = 15000;
const SESSION_TIMEOUT_MS = 12000;
const TOKEN_FETCH_TIMEOUT_MS = 10000;

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

const withTimeout = async <T>(
  promise: Promise<T>,
  timeoutMs: number,
  timeoutMessage: string,
): Promise<T> => {
  let timeoutId: ReturnType<typeof setTimeout> | null = null;

  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => reject(new Error(timeoutMessage)), timeoutMs);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timeoutId) {
      clearTimeout(timeoutId);
    }
  }
};

interface IdTokenClaims {
  sub?: string;
  email?: string;
  phone_number?: string;
  name?: string;
  preferred_username?: string;
  'cognito:username'?: string;
  username?: string;
  [key: string]: unknown;
}

/**
 * Extrae la información del usuario desde los claims del idToken.
 * Esto evita 2 round trips extra (getCurrentUser + fetchUserAttributes)
 * porque el idToken ya contiene todos los atributos estándar.
 */
const extractUserFromIdToken = (
  claims: IdTokenClaims | undefined,
): AuthUser | null => {
  if (!claims?.sub) return null;

  const email = typeof claims.email === 'string' ? claims.email.toLowerCase() : '';
  const phoneNumber = typeof claims.phone_number === 'string' ? claims.phone_number : '';
  const name = typeof claims.name === 'string' ? claims.name : '';
  const preferredUsername =
    typeof claims.preferred_username === 'string' ? claims.preferred_username : '';
  const cognitoUsername =
    typeof claims['cognito:username'] === 'string' ? claims['cognito:username'] : '';

  return {
    userId: String(claims.sub),
    username:
      name ||
      preferredUsername ||
      cognitoUsername ||
      email ||
      phoneNumber,
    email,
    phoneNumber,
  };
};

/**
 * Lee la sesión actual y extrae el usuario en UNA sola llamada.
 * Usa el idToken cacheado y solo refresca si está por expirar
 * (Amplify lo hace automáticamente).
 */
const fetchUserFromSession = async (): Promise<AuthUser | null> => {
  const session = await withTimeout(
    fetchAuthSession(),
    SESSION_TIMEOUT_MS,
    'La sesion tardo demasiado en responder.',
  ).catch(() => null);

  if (session) {
    const claims = session.tokens?.idToken?.payload as IdTokenClaims | undefined;
    const user = extractUserFromIdToken(claims);
    if (user) return user;
  }

  try {
    const currentUser = await getCurrentUser();
    const attributes = await fetchUserAttributes();
    return {
      userId: currentUser.userId,
      username:
        (attributes.name || attributes.preferred_username || currentUser.username || ''),
      email: attributes.email || '',
      phoneNumber: attributes.phone_number || '',
    };
  } catch {
    return null;
  }
};

/**
 * Mensaje de error amigable cuando Cognito devuelve un idToken pero
 * sin los claims esperados (raro, pero posible si el user pool no
 * tiene los atributos como legibles).
 */
const SESSION_INVALID_ERROR = 'La sesion no contiene un identificador de usuario.';

// ─── Types ────────────────────────────────────────────────────────────────────

const INVALID_AUTH_IDENTIFIER_ERROR = 'Ingresa un correo o número telefónico válido';
const INVALID_EMAIL_ERROR = 'Ingresa un correo electrónico válido';
const INVALID_PHONE_NUMBER_ERROR = 'Ingresa un número telefónico válido';

export interface SignUpParams {
  fullName: string;
  email: string;
  phoneNumber?: string;
  password: string;
}

export interface SignUpPasswordlessParams {
  fullName: string;
  phoneNumber: string;
}

export interface ConfirmSignUpParams {
  username: string;
  confirmationCode: string;
}

export interface SignInParams {
  identifier: string;
  password: string;
}

export interface SignInWithOTPParams {
  phoneNumber: string;
}

export interface ConfirmSignInOTPParams {
  confirmationCode: string;
}

export interface AuthServiceResult<T> {
  data: T | null;
  error: string | null;
}

interface GetAuthenticatedUserOptions {
  retries?: number;
  retryDelayMs?: number;
}
const normalizeAccountIdentifier = (value: string): string | null => {
  return normalizeAuthIdentifier(value);
};

export interface PhoneResolveResult {
  email: string | null;
  phoneNumber: string | null;
  username: string | null;
  userStatus: string | null;
  enabled: boolean | null;
}

// Resuelve un número telefónico al email asociado usando un Lambda externo.
// Solo envía el teléfono (sin contraseña) — es seguro.
export const resolvePhoneToEmail = async (
  phoneNumber: string,
): Promise<{ data: PhoneResolveResult | null; error: string | null }> => {
  if (!PHONE_RESOLVER_URL) {
    return { data: null, error: 'PHONE_RESOLVER_URL no configurado' };
  }

  try {
    const response = await fetch(PHONE_RESOLVER_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phoneNumber }),
    });

    const result = (await response.json()) as Partial<PhoneResolveResult> & {
      error?: string;
    };

    if (!response.ok) {
      return { data: null, error: result.error || 'Error al verificar el número telefónico' };
    }

    if (!result.email) {
      return { data: null, error: 'No se encontró una cuenta con este número telefónico' };
    }

    return { data: result as PhoneResolveResult, error: null };
  } catch (err) {
    return {
      data: null,
      error: err instanceof Error ? err.message : 'Error de conexión al verificar el número',
    };
  }
};

// ─── Registro ──────────────────────────────────────────────────────────────────

export const authSignUp = async (
  params: SignUpParams,
): Promise<AuthServiceResult<SignUpOutput>> => {
  const normalizedEmail = normalizeEmailAddress(params.email);
  const normalizedFullName = params.fullName.trim();

  if (!normalizedEmail) {
    return { data: null, error: INVALID_EMAIL_ERROR };
  }

  if (normalizedFullName.length < 2) {
    return { data: null, error: 'Ingresa un nombre real válido' };
  }

  // Teléfono opcional: solo se valida y envía si se proporciona.
  let normalizedPhoneNumber: string | null = null;
  if (params.phoneNumber) {
    normalizedPhoneNumber = normalizePhoneNumber(params.phoneNumber);
    if (!normalizedPhoneNumber) {
      return { data: null, error: INVALID_PHONE_NUMBER_ERROR };
    }
  }

  try {
    const userAttributes: Record<string, string> = {
      name: normalizedFullName,
      preferred_username: normalizedFullName,
      email: normalizedEmail,
    };
    if (normalizedPhoneNumber) {
      userAttributes.phone_number = normalizedPhoneNumber;
    }

    const result = await signUp({
      username: normalizedEmail,
      password: params.password,
      options: {
        userAttributes,
      },
    });
    return { data: result, error: null };
  } catch (err: unknown) {
    return {
      data: null,
      error: err instanceof Error ? err.message : 'Error al registrarse',
    };
  }
};

/**
 * authSignUpPasswordless — Registra un usuario usando solo teléfono (sin contraseña).
 * Requiere que el User Pool tenga habilitado SMS_OTP y ALLOW_USER_AUTH.
 * Tras confirmar el OTP de 8 dígitos se debe llamar autoSignIn para completar la sesión.
 */
export const authSignUpPasswordless = async (
  params: SignUpPasswordlessParams,
): Promise<AuthServiceResult<SignUpOutput>> => {
  const normalizedPhoneNumber = normalizePhoneNumber(params.phoneNumber);
  const normalizedFullName = params.fullName.trim();

  if (!normalizedPhoneNumber) {
    return { data: null, error: INVALID_PHONE_NUMBER_ERROR };
  }

  if (normalizedFullName.length < 2) {
    return { data: null, error: 'Ingresa un nombre real válido' };
  }

  try {
    const result = await signUp({
      username: normalizedPhoneNumber,
      options: {
        userAttributes: {
          name: normalizedFullName,
          preferred_username: normalizedFullName,
          phone_number: normalizedPhoneNumber,
        },
        autoSignIn: {
          enabled: true,
        },
      },
    });
    return { data: result, error: null };
  } catch (err: unknown) {
    return {
      data: null,
      error: err instanceof Error ? err.message : 'Error al registrarse',
    };
  }
};

// ─── Confirmación de cuenta ────────────────────────────────────────────────────

export const authConfirmSignUp = async (
  params: ConfirmSignUpParams,
): Promise<AuthServiceResult<void>> => {
  const normalizedUsername = normalizeAccountIdentifier(params.username);

  if (!normalizedUsername) {
    return { data: null, error: INVALID_AUTH_IDENTIFIER_ERROR };
  }

  try {
    await confirmSignUp({
      username: normalizedUsername,
      confirmationCode: params.confirmationCode,
    });
    return { data: undefined, error: null };
  } catch (err: unknown) {
    return {
      data: null,
      error: err instanceof Error ? err.message : 'Código de confirmación inválido',
    };
  }
};

// ─── Reenvío de código ─────────────────────────────────────────────────────────

export const authResendCode = async (
  username: string,
): Promise<AuthServiceResult<void>> => {
  const normalizedUsername = normalizeAccountIdentifier(username);

  if (!normalizedUsername) {
    return { data: null, error: INVALID_AUTH_IDENTIFIER_ERROR };
  }

  try {
    await resendSignUpCode({ username: normalizedUsername });
    return { data: undefined, error: null };
  } catch (err: unknown) {
    return {
      data: null,
      error: err instanceof Error ? err.message : 'Error al reenviar el código',
    };
  }
};

// ─── Actualización de perfil (nombre / teléfono) ───────────────────────────────

export interface UpdateNameParams {
  name: string;
}

export interface RequestPhoneUpdateParams {
  phoneNumber: string;
}

export interface ConfirmPhoneUpdateParams {
  phoneNumber: string;
  confirmationCode: string;
}

export interface PhoneUpdateDeliveryDetails {
  destination: string;
  deliveryMedium: string;
}

/**
 * authUpdateName — Actualiza el atributo `name` en Cognito.
 * `name` no es verifiable, aplica directo.
 */
export const authUpdateName = async (
  params: UpdateNameParams,
): Promise<AuthServiceResult<void>> => {
  const normalizedName = params.name.trim();
  if (normalizedName.length < 2) {
    return { data: null, error: 'El nombre debe tener al menos 2 caracteres' };
  }
  try {
    await updateUserAttribute({
      userAttribute: { attributeKey: 'name', value: normalizedName },
    });
    return { data: undefined, error: null };
  } catch (err: unknown) {
    return {
      data: null,
      error: err instanceof Error ? err.message : 'Error al actualizar el nombre',
    };
  }
};

/**
 * authRequestPhoneUpdate — Solicita cambio de `phone_number`.
 * Cognito envía un código de verificación SMS al nuevo número.
 * Devuelve los detalles de entrega para que la UI muestre al usuario.
 */
export const authRequestPhoneUpdate = async (
  params: RequestPhoneUpdateParams,
): Promise<AuthServiceResult<PhoneUpdateDeliveryDetails>> => {
  const normalizedPhone = normalizePhoneNumber(params.phoneNumber);
  if (!normalizedPhone) {
    return { data: null, error: INVALID_PHONE_NUMBER_ERROR };
  }
  try {
    const result = await updateUserAttribute({
      userAttribute: { attributeKey: 'phone_number', value: normalizedPhone },
    });
    if (result.isUpdated) {
      return {
        data: { destination: normalizedPhone, deliveryMedium: 'SMS' },
        error: null,
      };
    }
    const deliveryDetails = result.nextStep.codeDeliveryDetails;
    return {
      data: {
        destination: deliveryDetails?.destination ?? normalizedPhone,
        deliveryMedium: deliveryDetails?.deliveryMedium ?? 'SMS',
      },
      error: null,
    };
  } catch (err: unknown) {
    return {
      data: null,
      error: err instanceof Error ? err.message : 'Error al solicitar cambio de teléfono',
    };
  }
};

/**
 * authConfirmPhoneUpdate — Confirma el código SMS recibido para el nuevo teléfono.
 */
export const authConfirmPhoneUpdate = async (
  params: ConfirmPhoneUpdateParams,
): Promise<AuthServiceResult<void>> => {
  if (!params.confirmationCode || params.confirmationCode.trim().length < 1) {
    return { data: null, error: 'Ingresa el código de confirmación' };
  }
  try {
    await confirmUserAttribute({
      userAttributeKey: 'phone_number',
      confirmationCode: params.confirmationCode.trim(),
    });
    return { data: undefined, error: null };
  } catch (err: unknown) {
    return {
      data: null,
      error: err instanceof Error ? err.message : 'Código de confirmación inválido o expirado',
    };
  }
};

// ─── Recuperación de contraseña ────────────────────────────────────────────────

export const authRequestPasswordReset = async (
  identifier: string,
): Promise<AuthServiceResult<void>> => {
  const normalizedIdentifier = normalizeAccountIdentifier(identifier);

  if (!normalizedIdentifier) {
    return { data: null, error: INVALID_AUTH_IDENTIFIER_ERROR };
  }

  try {
    await resetPassword({ username: normalizedIdentifier });
    return { data: undefined, error: null };
  } catch (err: unknown) {
    return {
      data: null,
      error: err instanceof Error ? err.message : 'Error al enviar el código',
    };
  }
};

export const authConfirmPasswordReset = async (
  identifier: string,
  code: string,
  newPassword: string,
): Promise<AuthServiceResult<void>> => {
  const normalizedIdentifier = normalizeAccountIdentifier(identifier);

  if (!normalizedIdentifier) {
    return { data: null, error: INVALID_AUTH_IDENTIFIER_ERROR };
  }

  try {
    await confirmResetPassword({
      username: normalizedIdentifier,
      confirmationCode: code,
      newPassword,
    });
    return { data: undefined, error: null };
  } catch (err: unknown) {
    return {
      data: null,
      error: err instanceof Error ? err.message : 'Error al restablecer la contraseña',
    };
  }
};

// ─── Login ──────────────────────────────────────────────────────────────────────

export interface AuthSignInSuccess {
  isSignedIn: true;
  user: AuthUser;
  nextStep: null;
}

export interface AuthSignInChallenge {
  isSignedIn: false;
  user: null;
  nextStep: SignInOutput['nextStep'];
}

export type AuthSignInResult = AuthServiceResult<AuthSignInSuccess | AuthSignInChallenge>;

const isStaleSessionError = (message: string): boolean =>
  message.toLowerCase().includes('already a signed in user');

const TIMEOUT_LOGIN_MESSAGE =
  'El inicio de sesion esta tardando demasiado. Revisa tu conexion e intenta de nuevo.';

const performSignIn = async (
  payload: Parameters<typeof signIn>[0],
): Promise<AuthSignInResult> => {
  const result = await withTimeout(signIn(payload), LOGIN_TIMEOUT_MS, TIMEOUT_LOGIN_MESSAGE);

  if (result.isSignedIn) {
    const user = await fetchUserFromSession().catch(() => null);
    if (!user) {
      return {
        data: null,
        error: SESSION_INVALID_ERROR,
      };
    }
    return {
      data: { isSignedIn: true, user, nextStep: null },
      error: null,
    };
  }

  return {
    data: {
      isSignedIn: false,
      user: null,
      nextStep: result.nextStep,
    },
    error: null,
  };
};

export const authSignIn = async (
  params: SignInParams,
): Promise<AuthSignInResult> => {
  const normalizedIdentifier = normalizeAccountIdentifier(params.identifier);

  if (!normalizedIdentifier) {
    return { data: null, error: INVALID_AUTH_IDENTIFIER_ERROR };
  }

  const signInPayload = {
    username: normalizedIdentifier,
    password: params.password,
    options: {
      authFlowType: 'USER_PASSWORD_AUTH' as const,
    },
  };

  // Intento directo: si hay una sesión vieja, Cognito lanza
  // "already a signed in user" y la manejamos abajo.
  try {
    return await performSignIn(signInPayload);
  } catch (err: unknown) {
    const errorMessage =
      err instanceof Error ? err.message : 'Usuario o contraseña incorrectos';

    if (isStaleSessionError(errorMessage)) {
      try {
        await signOut();
        return await performSignIn(signInPayload);
      } catch (retryErr: unknown) {
        return {
          data: null,
          error:
            retryErr instanceof Error
              ? retryErr.message
              : 'Usuario o contraseña incorrectos',
        };
      }
    }

    return { data: null, error: errorMessage };
  }
};

/**
 * authSignInWithOTP — Inicia sesión con teléfono usando USER_AUTH y SMS_OTP.
 * El usuario recibirá un OTP; se confirma con authConfirmSignInOTP.
 */
export const authSignInWithOTP = async (
  params: SignInWithOTPParams,
): Promise<AuthSignInResult> => {
  const normalizedPhone = normalizePhoneNumber(params.phoneNumber);

  if (!normalizedPhone) {
    return { data: null, error: INVALID_PHONE_NUMBER_ERROR };
  }

  const signInPayload = {
    username: normalizedPhone,
    options: {
      authFlowType: 'USER_AUTH' as const,
      preferredChallenge: 'SMS_OTP' as const,
    },
  };

  try {
    return await performSignIn(signInPayload);
  } catch (err: unknown) {
    const errorMessage = err instanceof Error ? err.message : 'Error al enviar el código SMS';

    if (isStaleSessionError(errorMessage)) {
      try {
        await signOut();
        return await performSignIn(signInPayload);
      } catch (retryErr: unknown) {
        return {
          data: null,
          error: retryErr instanceof Error ? retryErr.message : errorMessage,
        };
      }
    }

    return { data: null, error: errorMessage };
  }
};

/**
 * authConfirmSignInOTP — Confirma el OTP SMS enviado en el login passwordless.
 */
export const authConfirmSignInOTP = async (
  params: ConfirmSignInOTPParams,
): Promise<AuthSignInResult> => {
  const code = params.confirmationCode.trim();

  if (!code) {
    return { data: null, error: 'Ingresa el código de verificación' };
  }

  try {
    const result = await withTimeout(
      confirmSignIn({ challengeResponse: code }),
      LOGIN_TIMEOUT_MS,
      TIMEOUT_LOGIN_MESSAGE,
    );

    if (result.isSignedIn) {
      const user = await fetchUserFromSession().catch(() => null);
      if (!user) {
        return { data: null, error: SESSION_INVALID_ERROR };
      }
      return {
        data: { isSignedIn: true, user, nextStep: null },
        error: null,
      };
    }

    return {
      data: {
        isSignedIn: false,
        user: null,
        nextStep: result.nextStep,
      },
      error: null,
    };
  } catch (err: unknown) {
    return {
      data: null,
      error: err instanceof Error ? err.message : 'Código OTP inválido o expirado',
    };
  }
};

/**
 * authAutoSignIn — Completa el login automático tras confirmar el registro passwordless.
 * Debe llamarse después de un confirmSignUp exitoso cuando signUp se configuró con autoSignIn.
 */
export const authAutoSignIn = async (): Promise<AuthSignInResult> => {
  try {
    const result = await withTimeout(
      autoSignIn(),
      LOGIN_TIMEOUT_MS,
      TIMEOUT_LOGIN_MESSAGE,
    );

    if (result.isSignedIn) {
      const user = await fetchUserFromSession().catch(() => null);
      if (!user) {
        return { data: null, error: SESSION_INVALID_ERROR };
      }
      return {
        data: { isSignedIn: true, user, nextStep: null },
        error: null,
      };
    }

    return {
      data: {
        isSignedIn: false,
        user: null,
        nextStep: result.nextStep,
      },
      error: null,
    };
  } catch (err: unknown) {
    return {
      data: null,
      error: err instanceof Error ? err.message : 'Error al completar el inicio de sesión automático',
    };
  }
};

// ─── Logout ────────────────────────────────────────────────────────────────────

export const authSignOut = async (): Promise<AuthServiceResult<void>> => {
  try {
    await signOut();
    return { data: undefined, error: null };
  } catch (err: unknown) {
    return {
      data: null,
      error: err instanceof Error ? err.message : 'Error al cerrar sesión',
    };
  }
};

// ─── Sesión actual ─────────────────────────────────────────────────────────────

/**
 * Devuelve el usuario actual a partir del idToken cacheado.
 * UNA sola llamada a Cognito. Reutiliza los tokens en memoria
 * y solo refresca si están por expirar (Amplify lo gestiona).
 */
export const getAuthenticatedUser = async (): Promise<AuthUser | null> => {
  return getAuthenticatedUserWithOptions();
};

export interface GetAuthBearerTokenOptions {
  forceRefresh?: boolean;
}

/**
 * Devuelve el bearer token para llamadas autenticadas a la API.
 * - Por defecto NO fuerza refresh: usa los tokens cacheados.
 * - `forceRefresh: true` solo cuando la operación es sensible
 *   (pagos, cambios de perfil) y necesita un token fresco.
 */
export const getAuthBearerToken = async (
  options: GetAuthBearerTokenOptions = {},
): Promise<string | null> => {
  const maxAttempts = 2;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const session = await withTimeout(
        fetchAuthSession(
          options.forceRefresh ? { forceRefresh: true } : undefined,
        ),
        TOKEN_FETCH_TIMEOUT_MS,
        'La sesion tardo demasiado en responder.',
      );

      const idToken = session.tokens?.idToken?.toString();
      if (idToken) return idToken;

      const accessToken = session.tokens?.accessToken?.toString();
      if (accessToken) return accessToken;
      if (__DEV__) {
        console.warn('[authService] getAuthBearerToken: sesión sin tokens', {
          forceRefresh: Boolean(options.forceRefresh),
          hasIdToken: Boolean(session.tokens?.idToken),
          hasAccessToken: Boolean(session.tokens?.accessToken),
        });
      }
      return null;
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      const isTimeout = msg.includes('tardo demasiado');
      if (__DEV__) {
        console.warn('[authService] getAuthBearerToken failed', {
          forceRefresh: Boolean(options.forceRefresh),
          attempt: attempt + 1,
          error: msg,
        });
      }
      if (isTimeout && attempt + 1 < maxAttempts) {
        await sleep(500);
        continue;
      }
      return null;
    }
  }
  return null;
};

export const getAuthenticatedUserWithOptions = async (
  options: GetAuthenticatedUserOptions = {},
): Promise<AuthUser | null> => {
  const retries = options.retries ?? 0;
  const retryDelayMs = options.retryDelayMs ?? 250;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const user = await fetchUserFromSession().catch(() => null);
    if (user) {
      return user;
    }

    if (attempt < retries) {
      await sleep(retryDelayMs);
    }
  }

  return null;
};
