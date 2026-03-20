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
  signOut,
  getCurrentUser,
  fetchUserAttributes,
  resendSignUpCode,
  type SignUpOutput,
  type SignInOutput,
} from 'aws-amplify/auth';
import type { AuthUser } from '../store/useAuthStore';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface SignUpParams {
  username: string;
  email: string;
  password: string;
}

export interface ConfirmSignUpParams {
  username: string;
  confirmationCode: string;
}

export interface SignInParams {
  email: string;
  password: string;
}

export interface AuthServiceResult<T> {
  data: T | null;
  error: string | null;
}

// ─── Registro ──────────────────────────────────────────────────────────────────

export const authSignUp = async (
  params: SignUpParams,
): Promise<AuthServiceResult<SignUpOutput>> => {
  try {
    const result = await signUp({
      username: params.email,
      password: params.password,
      options: {
        userAttributes: {
          preferred_username: params.username,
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
  try {
    await confirmSignUp({
      username: params.username,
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
  try {
    await resendSignUpCode({ username });
    return { data: undefined, error: null };
  } catch (err: unknown) {
    return {
      data: null,
      error: err instanceof Error ? err.message : 'Error al reenviar el código',
    };
  }
};

// ─── Login ──────────────────────────────────────────────────────────────────────

export const authSignIn = async (
  params: SignInParams,
): Promise<AuthServiceResult<SignInOutput>> => {
  try {
    const result = await signIn({
      username: params.email,
      password: params.password,
    });
    return { data: result, error: null };
  } catch (err: unknown) {
    return {
      data: null,
      error:
        err instanceof Error ? err.message : 'Usuario o contraseña incorrectos',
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

export const getAuthenticatedUser = async (): Promise<AuthUser | null> => {
  try {
    const { userId } = await getCurrentUser();
    const attributes = await fetchUserAttributes();
    return {
      userId,
      username: attributes.preferred_username ?? attributes.email ?? '',
      email: attributes.email ?? '',
    };
  } catch {
    // No hay sesión activa — es un estado normal, no un error
    return null;
  }
};
