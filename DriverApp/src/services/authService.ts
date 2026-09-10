import {
  confirmResetPassword,
  confirmSignIn,
  confirmSignUp,
  deleteUser,
  getCurrentUser,
  resendSignUpCode,
  resetPassword,
  signIn,
  signOut,
  signUp,
} from 'aws-amplify/auth';
import { cognitoUserPoolsTokenProvider } from 'aws-amplify/auth/cognito';

import './amplifyConfig';
import { AuthSessionUser } from '../types';
import type { DriverRequiredAttribute } from '../types/auth';

const authNotConfiguredError =
  'Cognito aún no está sincronizado. Configura AWS Amplify antes de usar la autenticación.';

const normalizeEmail = (email: string) => email.trim().toLowerCase();

const requireEmail = (email: string) => {
  const normalized = normalizeEmail(email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    throw new Error('Ingresa un correo electrónico válido.');
  }
  return normalized;
};

const getSessionUser = async (fallbackEmail = ''): Promise<AuthSessionUser> => {
  const tokens = await cognitoUserPoolsTokenProvider.getTokens();
  const current = await getCurrentUser();
  const payload = tokens?.idToken?.payload as Record<string, unknown> | undefined;
  const loginId = (current as { signInDetails?: { loginId?: string } }).signInDetails?.loginId;
  const email =
    (typeof payload?.email === 'string' && payload.email) ||
    (typeof loginId === 'string' && loginId) ||
    fallbackEmail;

  return {
    userId: current.userId,
    email: normalizeEmail(email),
    phone: typeof payload?.phone_number === 'string' ? payload.phone_number : undefined,
    username: current.username,
  };
};

const getErrorIdentity = (error: unknown) => {
  const value = error as { name?: string; code?: string; message?: string } | undefined;
  return `${value?.name ?? value?.code ?? ''} ${value?.message ?? ''}`.toLowerCase();
};

const isAlreadySignedInError = (error: unknown) => {
  const identity = getErrorIdentity(error);
  return identity.includes('useralreadyauthenticated') || identity.includes('already a signed in user');
};

const USER_SRP_AUTH_OPTIONS = {
  authFlowType: 'USER_SRP_AUTH' as const,
};

export type EmailSignInResult =
  | { isSignedIn: true; user: AuthSessionUser }
  | {
      isSignedIn: false;
      nextStep: 'NEW_PASSWORD_REQUIRED';
      missingAttributes: DriverRequiredAttribute[];
    };

const resolveEmailSignIn = async (
  result: Awaited<ReturnType<typeof signIn>>,
  fallbackEmail: string,
): Promise<EmailSignInResult> => {
  if (result.isSignedIn) {
    return {
      isSignedIn: true,
      user: await getSessionUser(fallbackEmail),
    };
  }

  const nextStep = result.nextStep?.signInStep;
  if (nextStep === 'CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED') {
    return {
      isSignedIn: false,
      nextStep: 'NEW_PASSWORD_REQUIRED',
      missingAttributes: result.nextStep.missingAttributes ?? [],
    };
  }

  if (nextStep === 'CONFIRM_SIGN_UP') {
    const error = new Error('Tu correo todavía no ha sido verificado.');
    error.name = 'UserNotConfirmedException';
    throw error;
  }

  if (nextStep === 'RESET_PASSWORD') {
    const error = new Error('Debes restablecer tu contraseña antes de iniciar sesión.');
    error.name = 'PasswordResetRequiredException';
    throw error;
  }

  const error = new Error('No fue posible completar el inicio de sesión. Inténtalo de nuevo.');
  error.name = 'UnexpectedSignInStepException';
  throw error;
};

export const getAuthConfigErrorMessage = () => authNotConfiguredError;

export const registerWithEmail = async (email: string, password: string) => {
  const normalizedEmail = requireEmail(email);
  return signUp({
    username: normalizedEmail,
    password,
    options: {
      userAttributes: { email: normalizedEmail },
    },
  });
};

export const confirmRegistration = async (email: string, code: string) =>
  confirmSignUp({
    username: requireEmail(email),
    confirmationCode: code.trim(),
  });

export const resendVerificationCode = async (email: string) =>
  resendSignUpCode({ username: requireEmail(email) });

export const signInWithEmail = async (email: string, password: string): Promise<EmailSignInResult> => {
  const normalizedEmail = requireEmail(email);

  let result;
  try {
    result = await signIn({
      username: normalizedEmail,
      password,
      options: USER_SRP_AUTH_OPTIONS,
    });
  } catch (error) {
    if (!isAlreadySignedInError(error)) throw error;
    await signOut();
    result = await signIn({
      username: normalizedEmail,
      password,
      options: USER_SRP_AUTH_OPTIONS,
    });
  }

  return resolveEmailSignIn(result, normalizedEmail);
};

export const completeNewPassword = async (
  email: string,
  newPassword: string,
  missingAttributes: DriverRequiredAttribute[] = [],
): Promise<AuthSessionUser> => {
  const unsupportedAttributes = missingAttributes.filter((attribute) => attribute !== 'email');
  if (unsupportedAttributes.length > 0) {
    const error = new Error(`Faltan atributos requeridos: ${unsupportedAttributes.join(', ')}.`);
    error.name = 'MissingRequiredAttributesException';
    throw error;
  }

  const userAttributes = missingAttributes.includes('email')
    ? { email: requireEmail(email) }
    : undefined;
  const result = await confirmSignIn({
    challengeResponse: newPassword,
    ...(userAttributes ? { options: { userAttributes } } : {}),
  });
  if (!result.isSignedIn || result.nextStep?.signInStep !== 'DONE') {
    const error = new Error('Cognito solicitó un paso adicional para completar el acceso.');
    error.name = 'UnexpectedSignInStepException';
    throw error;
  }

  return getSessionUser(requireEmail(email));
};

export const sendPasswordRecoveryCode = async (email: string) =>
  resetPassword({ username: requireEmail(email) });

export const confirmPasswordRecovery = async (
  email: string,
  code: string,
  newPassword: string,
) =>
  confirmResetPassword({
    username: requireEmail(email),
    confirmationCode: code.trim(),
    newPassword,
  });

export const restoreCurrentSession = async (): Promise<AuthSessionUser | null> => {
  const tokens = await cognitoUserPoolsTokenProvider.getTokens();
  if (!tokens) return null;
  return getSessionUser();
};

export const getAuthBearerToken = async (): Promise<string | null> => {
  try {
    const tokens = await cognitoUserPoolsTokenProvider.getTokens();
    return tokens?.idToken?.toString() ?? tokens?.accessToken?.toString() ?? null;
  } catch {
    return null;
  }
};

export const closeSession = async () => {
  await signOut();
};

export const deleteCurrentUserAccount = async () => {
  await deleteUser();
};
