import {
  confirmResetPassword,
  confirmSignIn,
  confirmSignUp,
  getCurrentUser,
  resendSignUpCode,
  resetPassword,
  signIn,
  signOut,
  signUp,
} from 'aws-amplify/auth';
import { cognitoUserPoolsTokenProvider } from 'aws-amplify/auth/cognito';
import {
  completeNewPassword,
  confirmPasswordRecovery,
  confirmRegistration,
  getAuthBearerToken,
  registerWithEmail,
  resendVerificationCode,
  restoreCurrentSession,
  sendPasswordRecoveryCode,
  signInWithEmail,
} from '../src/services/authService';
import { isPasswordPolicyCompliant } from '../src/screens/AuthSession/constants';

const mockConfirmResetPassword = confirmResetPassword as jest.Mock;
const mockConfirmSignIn = confirmSignIn as jest.Mock;
const mockConfirmSignUp = confirmSignUp as jest.Mock;
const mockGetCurrentUser = getCurrentUser as jest.Mock;
const mockGetTokens = cognitoUserPoolsTokenProvider.getTokens as jest.Mock;
const mockResendSignUpCode = resendSignUpCode as jest.Mock;
const mockResetPassword = resetPassword as jest.Mock;
const mockSignIn = signIn as jest.Mock;
const mockSignOut = signOut as jest.Mock;
const mockSignUp = signUp as jest.Mock;

const EMAIL = 'driver@example.com';
const PASSWORD = 'Secure1!';

const namedError = (name: string, message: string) => Object.assign(new Error(message), { name });

const mockSignedInUser = (email = EMAIL, tokenReads = 1) => {
  for (let index = 0; index < tokenReads; index += 1) {
    mockGetTokens.mockResolvedValueOnce({
      idToken: { payload: { email, phone_number: '+526141234567' } },
    });
  }
  mockGetCurrentUser.mockResolvedValueOnce({
    userId: 'driver-1',
    username: 'cognito-uuid',
    signInDetails: { loginId: email },
  });
};

describe('authService email/password flow', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('normalizes email and signs up with the email attribute', async () => {
    mockSignUp.mockResolvedValueOnce({
      isSignUpComplete: false,
      nextStep: { signUpStep: 'CONFIRM_SIGN_UP' },
      userId: 'driver-1',
    });

    await registerWithEmail('  DRIVER@Example.COM ', PASSWORD);

    expect(mockSignUp).toHaveBeenCalledWith({
      username: EMAIL,
      password: PASSWORD,
      options: { userAttributes: { email: EMAIL } },
    });
  });

  it('confirms and resends sign-up codes with a normalized email', async () => {
    mockConfirmSignUp.mockResolvedValueOnce({
      isSignUpComplete: true,
      nextStep: { signUpStep: 'DONE' },
    });
    mockResendSignUpCode.mockResolvedValueOnce({
      destination: 'd***@example.com',
      deliveryMedium: 'EMAIL',
      attributeName: 'email',
    });

    await confirmRegistration(' DRIVER@Example.COM ', ' 123456 ');
    await resendVerificationCode(' DRIVER@Example.COM ');

    expect(mockConfirmSignUp).toHaveBeenCalledWith({
      username: EMAIL,
      confirmationCode: '123456',
    });
    expect(mockResendSignUpCode).toHaveBeenCalledWith({ username: EMAIL });
  });

  it('signs in explicitly with SRP and returns the Cognito session user', async () => {
    mockSignIn.mockResolvedValueOnce({
      isSignedIn: true,
      nextStep: { signInStep: 'DONE' },
    });
    mockSignedInUser();

    await expect(signInWithEmail(' DRIVER@Example.COM ', PASSWORD)).resolves.toEqual({
      isSignedIn: true,
      user: {
        userId: 'driver-1',
        username: 'cognito-uuid',
        email: EMAIL,
        phone: '+526141234567',
      },
    });
    expect(mockSignIn).toHaveBeenCalledWith({
      username: EMAIL,
      password: PASSWORD,
      options: { authFlowType: 'USER_SRP_AUTH' },
    });
  });

  it('returns NEW_PASSWORD_REQUIRED and preserves missing attributes', async () => {
    mockSignIn.mockResolvedValueOnce({
      isSignedIn: false,
      nextStep: {
        signInStep: 'CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED',
        missingAttributes: ['email'],
      },
    });

    await expect(signInWithEmail(EMAIL, 'Temporary1!')).resolves.toEqual({
      isSignedIn: false,
      nextStep: 'NEW_PASSWORD_REQUIRED',
      missingAttributes: ['email'],
    });
  });

  it('completes NEW_PASSWORD_REQUIRED and supplies a required email attribute', async () => {
    mockConfirmSignIn.mockResolvedValueOnce({
      isSignedIn: true,
      nextStep: { signInStep: 'DONE' },
    });
    mockSignedInUser();

    await expect(completeNewPassword(EMAIL, PASSWORD, ['email'])).resolves.toEqual({
      userId: 'driver-1',
      username: 'cognito-uuid',
      email: EMAIL,
      phone: '+526141234567',
    });
    expect(mockConfirmSignIn).toHaveBeenCalledWith({
      challengeResponse: PASSWORD,
      options: { userAttributes: { email: EMAIL } },
    });
  });

  it('does not mark the session complete when Cognito requests another sign-in step', async () => {
    mockConfirmSignIn.mockResolvedValueOnce({
      isSignedIn: false,
      nextStep: { signInStep: 'CONFIRM_SIGN_IN_WITH_TOTP_CODE' },
    });

    await expect(completeNewPassword(EMAIL, PASSWORD)).rejects.toMatchObject({
      name: 'UnexpectedSignInStepException',
    });
    expect(mockGetCurrentUser).not.toHaveBeenCalled();
  });

  it('maps Cognito next steps to recoverable named errors', async () => {
    mockSignIn
      .mockResolvedValueOnce({
        isSignedIn: false,
        nextStep: { signInStep: 'CONFIRM_SIGN_UP' },
      })
      .mockResolvedValueOnce({
        isSignedIn: false,
        nextStep: { signInStep: 'RESET_PASSWORD' },
      });

    await expect(signInWithEmail(EMAIL, PASSWORD)).rejects.toMatchObject({
      name: 'UserNotConfirmedException',
    });
    await expect(signInWithEmail(EMAIL, PASSWORD)).rejects.toMatchObject({
      name: 'PasswordResetRequiredException',
    });
  });

  it('clears a stale authenticated user and retries the same SRP request', async () => {
    mockSignIn
      .mockRejectedValueOnce(namedError('UserAlreadyAuthenticatedException', 'Already a signed in user'))
      .mockResolvedValueOnce({ isSignedIn: true, nextStep: { signInStep: 'DONE' } });
    mockSignedInUser();

    await signInWithEmail(EMAIL, PASSWORD);

    expect(mockSignOut).toHaveBeenCalledTimes(1);
    expect(mockSignIn).toHaveBeenCalledTimes(2);
    expect(mockSignIn.mock.calls[1][0]).toEqual(mockSignIn.mock.calls[0][0]);
  });

  it('starts and confirms password recovery through email', async () => {
    mockResetPassword.mockResolvedValueOnce({
      isPasswordReset: false,
      nextStep: {
        resetPasswordStep: 'CONFIRM_RESET_PASSWORD_WITH_CODE',
        codeDeliveryDetails: { deliveryMedium: 'EMAIL' },
      },
    });
    mockConfirmResetPassword.mockResolvedValueOnce(undefined);

    await sendPasswordRecoveryCode(' DRIVER@Example.COM ');
    await confirmPasswordRecovery(' DRIVER@Example.COM ', ' 654321 ', PASSWORD);

    expect(mockResetPassword).toHaveBeenCalledWith({ username: EMAIL });
    expect(mockConfirmResetPassword).toHaveBeenCalledWith({
      username: EMAIL,
      confirmationCode: '654321',
      newPassword: PASSWORD,
    });
  });

  it('restores a current session and uses the User Pool ID token as bearer token', async () => {
    mockSignedInUser(EMAIL, 2);
    await expect(restoreCurrentSession()).resolves.toEqual({
      userId: 'driver-1',
      username: 'cognito-uuid',
      email: EMAIL,
      phone: '+526141234567',
    });

    const idToken = { toString: () => 'user-pool-token' };
    mockGetTokens.mockResolvedValueOnce({ idToken });
    await expect(getAuthBearerToken()).resolves.toBe('user-pool-token');
  });

  it('rejects invalid email locally and enforces the configured password policy helper', async () => {
    await expect(registerWithEmail('not-an-email', PASSWORD)).rejects.toThrow('correo electrónico válido');
    expect(mockSignUp).not.toHaveBeenCalled();

    expect(isPasswordPolicyCompliant('lowercase1!')).toBe(false);
    expect(isPasswordPolicyCompliant('UPPERCASE1!')).toBe(false);
    expect(isPasswordPolicyCompliant('NoNumber!')).toBe(false);
    expect(isPasswordPolicyCompliant('NoSpecial1')).toBe(false);
    expect(isPasswordPolicyCompliant('Short1!')).toBe(false);
    expect(isPasswordPolicyCompliant(PASSWORD)).toBe(true);
  });
});
