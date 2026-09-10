import AsyncStorage from '@react-native-async-storage/async-storage';
import { decodeJWT } from 'aws-amplify/auth';
import { cognitoUserPoolsTokenProvider } from 'aws-amplify/auth/cognito';
import { config } from '../config/env';

const STORAGE_KEY = '@godeluxe/cognito-sms-otp-challenge';
const SMS_OTP = 'SMS_OTP';
const SELECT_CHALLENGE = 'SELECT_CHALLENGE';
// Cognito is configured for a 15 minute authentication session. Leave a small
// margin locally so we never try to submit a session Cognito already expired.
const CHALLENGE_TTL_MS = 14 * 60 * 1000;

type ChallengeRecord = {
  phone: string;
  session: string;
  expiresAt: number;
};

type AuthenticationResult = {
  AccessToken?: string;
  IdToken?: string;
  RefreshToken?: string;
};

type CognitoResponse = {
  ChallengeName?: string;
  Session?: string;
  AuthenticationResult?: AuthenticationResult;
  UserConfirmed?: boolean;
};

type CognitoServiceError = {
  __type?: string;
  code?: string;
  message?: string;
};

export class CognitoChallengeSessionError extends Error {
  constructor() {
    super('La sesión de acceso de este código ya no está activa. Solicita un código nuevo.');
    this.name = 'CognitoChallengeSessionExpiredError';
  }
}

const endpoint = `https://cognito-idp.${config.AMPLIFY.PROJECT_REGION}.amazonaws.com/`;
const clientId = config.AMPLIFY.AUTH_USER_POOL_CLIENT_ID;

const makeServiceError = (payload: CognitoServiceError): Error => {
  const rawName = payload.__type || payload.code || 'CognitoServiceException';
  const name = rawName.split('#').pop() || rawName;
  return Object.assign(new Error(payload.message || 'Cognito no pudo procesar la solicitud.'), { name });
};

const cognitoRequest = async <T extends CognitoResponse>(target: string, body: Record<string, unknown>): Promise<T> => {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-amz-json-1.1',
      'X-Amz-Target': `AWSCognitoIdentityProviderService.${target}`,
    },
    body: JSON.stringify(body),
  });

  const payload = (await response.json().catch(() => ({}))) as T & CognitoServiceError;
  if (!response.ok || payload.__type || payload.code) throw makeServiceError(payload);
  return payload;
};

const saveChallenge = async (phone: string, session: string) => {
  await AsyncStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({ phone, session, expiresAt: Date.now() + CHALLENGE_TTL_MS } satisfies ChallengeRecord),
  );
};

const readChallenge = async (phone: string): Promise<ChallengeRecord> => {
  const raw = await AsyncStorage.getItem(STORAGE_KEY);
  if (!raw) throw new CognitoChallengeSessionError();

  try {
    const challenge = JSON.parse(raw) as ChallengeRecord;
    if (
      challenge.phone !== phone ||
      !challenge.session ||
      !Number.isFinite(challenge.expiresAt) ||
      challenge.expiresAt <= Date.now()
    ) {
      throw new CognitoChallengeSessionError();
    }
    return challenge;
  } catch (error) {
    await AsyncStorage.removeItem(STORAGE_KEY);
    if (error instanceof CognitoChallengeSessionError) throw error;
    throw new CognitoChallengeSessionError();
  }
};

const selectSmsChallenge = async (phone: string, initial: CognitoResponse): Promise<CognitoResponse> => {
  if (initial.ChallengeName !== SELECT_CHALLENGE) return initial;
  if (!initial.Session) throw new CognitoChallengeSessionError();

  return cognitoRequest('RespondToAuthChallenge', {
    ClientId: clientId,
    ChallengeName: SELECT_CHALLENGE,
    Session: initial.Session,
    ChallengeResponses: {
      USERNAME: phone,
      ANSWER: SMS_OTP,
    },
  });
};

const cacheAuthenticationResult = async (phone: string, result?: AuthenticationResult) => {
  if (!result?.AccessToken || !result.IdToken) {
    throw new Error('Cognito no devolvió una sesión válida.');
  }

  const accessToken = decodeJWT(result.AccessToken);
  const idToken = decodeJWT(result.IdToken);
  const issuedAt = Number(accessToken.payload.iat || 0) * 1000;

  await cognitoUserPoolsTokenProvider.tokenOrchestrator.setTokens({
    tokens: {
      accessToken,
      idToken,
      refreshToken: result.RefreshToken,
      clockDrift: issuedAt > 0 ? issuedAt - Date.now() : 0,
      username: phone,
      signInDetails: {
        loginId: phone,
        authFlowType: 'USER_AUTH',
      },
    },
  });
};

/**
 * Sends an explicit SMS OTP and stores the Cognito challenge session in
 * AsyncStorage. Unlike Amplify's in-memory signInStore, this survives a
 * React Native Fast Refresh while still expiring before Cognito's session.
 */
export const startPersistentSmsOtp = async (phone: string) => {
  const initial = await cognitoRequest('InitiateAuth', {
    AuthFlow: 'USER_AUTH',
    ClientId: clientId,
    AuthParameters: {
      USERNAME: phone,
      PREFERRED_CHALLENGE: SMS_OTP,
    },
  });

  const response = await selectSmsChallenge(phone, initial);
  if (response.AuthenticationResult) {
    await cacheAuthenticationResult(phone, response.AuthenticationResult);
    await AsyncStorage.removeItem(STORAGE_KEY);
    return { isSignedIn: true as const };
  }

  if (response.ChallengeName !== SMS_OTP || !response.Session) {
    throw new Error('Cognito no pudo iniciar el desafío por SMS.');
  }

  await saveChallenge(phone, response.Session);
  return { isSignedIn: false as const };
};

/**
 * Creates a Driver App user in Cognito's passwordless mode. Amplify's
 * signUp wrapper currently validates that a password is present before it
 * sends the request, while Cognito accepts an omitted Password when SMS OTP
 * is enabled for this driver client.
 */
export const startPasswordlessPhoneSignUp = async (phone: string) => {
  const response = await cognitoRequest('SignUp', {
    ClientId: clientId,
    Username: phone,
    UserAttributes: [
      { Name: 'phone_number', Value: phone },
    ],
  });

  return { userConfirmed: response.UserConfirmed === true };
};

export const confirmPasswordlessPhoneSignUp = async (phone: string, code: string) => {
  await cognitoRequest('ConfirmSignUp', {
    ClientId: clientId,
    Username: phone,
    ConfirmationCode: code,
  });
};

export const resendPasswordlessPhoneSignUpCode = async (phone: string) => {
  await cognitoRequest('ResendConfirmationCode', {
    ClientId: clientId,
    Username: phone,
  });
};

export const confirmPersistentSmsOtp = async (phone: string, code: string) => {
  const challenge = await readChallenge(phone);
  const response = await cognitoRequest('RespondToAuthChallenge', {
    ClientId: clientId,
    ChallengeName: SMS_OTP,
    Session: challenge.session,
    ChallengeResponses: {
      USERNAME: phone,
      SMS_OTP_CODE: code,
    },
  });

  if (!response.AuthenticationResult) {
    throw new Error('Cognito no completó el inicio de sesión.');
  }

  await cacheAuthenticationResult(phone, response.AuthenticationResult);
  await AsyncStorage.removeItem(STORAGE_KEY);
};

export const clearPersistentSmsOtp = async () => {
  await AsyncStorage.removeItem(STORAGE_KEY);
};
