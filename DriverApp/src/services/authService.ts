import {
  deleteUser,
  getCurrentUser,
  signOut,
} from 'aws-amplify/auth';
import { cognitoUserPoolsTokenProvider } from 'aws-amplify/auth/cognito';

import './amplifyConfig';
import { AuthSessionUser } from '../types';
import {
  clearPersistentSmsOtp,
  confirmPasswordlessPhoneSignUp,
  confirmPersistentSmsOtp,
  resendPasswordlessPhoneSignUpCode,
  startPasswordlessPhoneSignUp,
  startPersistentSmsOtp,
} from './cognitoSmsChallengeService';

export type PhoneOtpPurpose = 'signIn' | 'signUp';

export type StartPhoneAccessResult = {
  isSignedIn: boolean;
  phone: string;
  purpose?: PhoneOtpPurpose;
};

export type ConfirmPhoneAccessResult =
  | { isSignedIn: true; user: AuthSessionUser }
  | { isSignedIn: false; nextStep: 'REQUEST_SIGN_IN_OTP' };

const authNotConfiguredError =
  'Cognito aún no está sincronizado. Configura AWS Amplify antes de usar la autenticación.';

const isAuthConfigured = () => true;

export const normalizeMexicoPhone = (value: string): string => {
  const digits = value.replace(/\D/g, '');
  const localNumber = digits.startsWith('52') ? digits.slice(2) : digits;

  if (!/^\d{10}$/.test(localNumber)) {
    throw new Error('Ingresa un número celular mexicano válido de 10 dígitos.');
  }

  return `+52${localNumber}`;
};

const getSessionUser = async (fallbackPhone = ''): Promise<AuthSessionUser> => {
  // fetchAuthSession also requests identity-pool credentials. This app's
  // driver-session API only needs the User Pool JWT, and the identity pool
  // does not accept tokens issued by the passwordless client.
  const tokens = await cognitoUserPoolsTokenProvider.getTokens();
  const current = await getCurrentUser();
  const payload = tokens?.idToken?.payload as Record<string, unknown> | undefined;
  const signInPhone = (current as { signInDetails?: { loginId?: string } }).signInDetails?.loginId;

  return {
    userId: current.userId,
    email: typeof payload?.email === 'string' ? payload.email : '',
    phone:
      (typeof payload?.phone_number === 'string' && payload.phone_number) ||
      signInPhone ||
      fallbackPhone,
    username: current.username,
  };
};

const getErrorIdentity = (error: unknown) => {
  const value = error as { name?: string; code?: string; message?: string } | undefined;
  return `${value?.name ?? value?.code ?? ''} ${value?.message ?? ''}`.toLowerCase();
};

const isUsernameExistsError = (error: unknown) => {
  const identity = getErrorIdentity(error);
  return identity.includes('usernameexistsexception') || identity.includes('already exists');
};

const isUserNotConfirmedError = (error: unknown) => {
  const identity = getErrorIdentity(error);
  return identity.includes('usernotconfirmed') || identity.includes('not confirmed');
};

const startExistingPhoneOtp = async (normalizedPhone: string): Promise<StartPhoneAccessResult> => {
  await signOut().catch(() => undefined);
  await clearPersistentSmsOtp();
  const result = await startPersistentSmsOtp(normalizedPhone);

  if (result.isSignedIn) return { isSignedIn: true, phone: normalizedPhone };
  return { isSignedIn: false, phone: normalizedPhone, purpose: 'signIn' };
};

export const startPhoneSignIn = async (phone: string): Promise<StartPhoneAccessResult> => {
  if (!isAuthConfigured()) throw new Error(authNotConfiguredError);
  return startExistingPhoneOtp(normalizeMexicoPhone(phone));
};

const startNewPhoneRegistration = async (normalizedPhone: string): Promise<StartPhoneAccessResult> => {
  const result = await startPasswordlessPhoneSignUp(normalizedPhone);

  // A pre-sign-up trigger may confirm the user immediately. In that case the
  // correct next step is the normal SMS login challenge, not a password flow.
  if (result.userConfirmed) return startExistingPhoneOtp(normalizedPhone);

  return { isSignedIn: false, phone: normalizedPhone, purpose: 'signUp' };
};

/**
 * Starts the single phone entry point. A new phone receives its registration
 * code; an existing phone receives its login OTP.
 */
export const startPhoneRegistration = async (phone: string): Promise<StartPhoneAccessResult> => {
  if (!isAuthConfigured()) throw new Error(authNotConfiguredError);
  const normalizedPhone = normalizeMexicoPhone(phone);

  try {
    return await startNewPhoneRegistration(normalizedPhone);
  } catch (error) {
    if (!isUsernameExistsError(error)) throw error;

    try {
      // A confirmed account goes directly to its login OTP. Calling the
      // sign-up resend API first can interfere with a returning user.
      return await startExistingPhoneOtp(normalizedPhone);
    } catch (signInError) {
      if (!isUserNotConfirmedError(signInError)) throw signInError;
      await resendPasswordlessPhoneSignUpCode(normalizedPhone);
      return { isSignedIn: false, phone: normalizedPhone, purpose: 'signUp' };
    }
  }
};

// Kept for callers that still use the original single-entry API.
export const startPhoneAccess = startPhoneRegistration;

export const confirmPhoneAccess = async (
  phone: string,
  code: string,
  purpose: PhoneOtpPurpose,
): Promise<ConfirmPhoneAccessResult> => {
  const normalizedCode = code.trim();
  const isValidCode = purpose === 'signUp'
    ? /^\d{6,8}$/.test(normalizedCode)
    : /^\d{8}$/.test(normalizedCode);

  if (!isValidCode) {
    throw new Error(
      purpose === 'signUp'
        ? 'Ingresa el código de verificación que recibiste por SMS.'
        : 'Ingresa el código de 8 dígitos que recibiste por SMS.',
    );
  }

  const normalizedPhone = normalizeMexicoPhone(phone);

  if (purpose === 'signIn') {
    await confirmPersistentSmsOtp(normalizedPhone, normalizedCode);
    return { isSignedIn: true, user: await getSessionUser(normalizedPhone) };
  }

  await confirmPasswordlessPhoneSignUp(normalizedPhone, normalizedCode);

  // Passwordless SignUp confirms the phone but does not issue JWTs. The user
  // explicitly requests the following USER_AUTH SMS OTP to create the
  // authenticated session that opens the driver onboarding.
  return { isSignedIn: false, nextStep: 'REQUEST_SIGN_IN_OTP' };
};

export const resendPhoneAccessCode = async (phone: string, purpose: PhoneOtpPurpose) => {
  const normalizedPhone = normalizeMexicoPhone(phone);
  if (purpose === 'signUp') return resendPasswordlessPhoneSignUpCode(normalizedPhone);
  return startExistingPhoneOtp(normalizedPhone);
};

export const getAuthConfigErrorMessage = () => authNotConfiguredError;

export const restoreCurrentSession = async (): Promise<AuthSessionUser | null> => {
  if (!isAuthConfigured()) throw new Error(authNotConfiguredError);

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
  if (!isAuthConfigured()) return;
  await signOut();
};

export const deleteCurrentUserAccount = async () => {
  if (!isAuthConfigured()) return;
  await deleteUser();
};
