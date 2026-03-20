import {
  confirmResetPassword,
  fetchAuthSession,
  getCurrentUser,
  resetPassword,
  signIn,
  signOut,
  signUp,
  confirmSignUp,
  resendSignUpCode,
} from 'aws-amplify/auth';

import { awsConfig } from '../../config/awsConfig';
import { AuthSessionUser } from '../types';

const authNotConfiguredError =
  'Cognito aún no está sincronizado. Por favor, configura AWS Amplify antes de usar la autenticación.';

const extractEmail = (attributes?: Record<string, string>) => {
  if (!attributes) return '';
  return attributes.email || attributes.preferred_username || '';
};

const isAuthConfigured = () => {
  const config = awsConfig as any;
  const gen2UserPool = config?.auth?.user_pool_id;
  const cognitoConfig = config?.Auth?.Cognito;
  const legacyUserPool = config?.aws_user_pools_id;
  return Boolean(gen2UserPool || cognitoConfig?.userPoolId || legacyUserPool);
};

const normalizeEmail = (email: string) => email.trim().toLowerCase();

export const getAuthConfigErrorMessage = () => authNotConfiguredError;

export const restoreCurrentSession = async (): Promise<AuthSessionUser | null> => {
  if (!isAuthConfigured()) {
    throw new Error(authNotConfiguredError);
  }

  const session = await fetchAuthSession();
  if (!session.tokens) {
    return null;
  }

  const current = await getCurrentUser();
  const email = extractEmail((current as any)?.signInDetails?.loginId ? { email: (current as any).signInDetails.loginId } : undefined);

  return {
    userId: current.userId,
    email,
    username: current.username,
  };
};

export const registerWithEmail = async (email: string, password: string) => {
  if (!isAuthConfigured()) throw new Error(authNotConfiguredError);

  const normalizedEmail = normalizeEmail(email);

  return signUp({
    username: normalizedEmail,
    password,
    options: {
      userAttributes: {
        email: normalizedEmail,
      },
      autoSignIn: true,
    },
  });
};

export const signInWithEmail = async (email: string, password: string): Promise<AuthSessionUser> => {
  if (!isAuthConfigured()) throw new Error(authNotConfiguredError);

  const normalizedEmail = normalizeEmail(email);

  let result;
  try {
    result = await signIn({
      username: normalizedEmail,
      password,
    });
  } catch (error: any) {
    if (error.name === 'UserAlreadyAuthenticatedException' || error.message?.includes('already a signed in user')) {
      await signOut(); // Clear stale user session
      result = await signIn({
        username: normalizedEmail,
        password,
      });
    } else {
      throw error;
    }
  }

  if (!result.isSignedIn) {
    throw new Error('No fue posible iniciar sesión con esas credenciales.');
  }

  const current = await getCurrentUser();

  return {
    userId: current.userId,
    email: normalizedEmail,
    username: current.username,
  };
};

export const closeSession = async () => {
  if (!isAuthConfigured()) return;
  await signOut();
};

export const sendPasswordRecoveryCode = async (email: string) => {
  if (!isAuthConfigured()) throw new Error(authNotConfiguredError);
  const normalizedEmail = normalizeEmail(email);
  return resetPassword({ username: normalizedEmail });
};

export const confirmPasswordRecovery = async (email: string, code: string, newPassword: string) => {
  if (!isAuthConfigured()) throw new Error(authNotConfiguredError);
  const normalizedEmail = normalizeEmail(email);

  return confirmResetPassword({
    username: normalizedEmail,
    confirmationCode: code.trim(),
    newPassword,
  });
};

export const confirmRegistration = async (email: string, code: string) => {
  if (!isAuthConfigured()) throw new Error(authNotConfiguredError);
  const normalizedEmail = normalizeEmail(email);

  return confirmSignUp({
    username: normalizedEmail,
    confirmationCode: code.trim(),
  });
};

export const resendVerificationCode = async (email: string) => {
  if (!isAuthConfigured()) throw new Error(authNotConfiguredError);
  const normalizedEmail = normalizeEmail(email);

  return resendSignUpCode({ username: normalizedEmail });
};
