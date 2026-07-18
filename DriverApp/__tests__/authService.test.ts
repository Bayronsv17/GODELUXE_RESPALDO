import {
  getCurrentUser,
} from 'aws-amplify/auth';
import { cognitoUserPoolsTokenProvider } from 'aws-amplify/auth/cognito';
import {
  clearPersistentSmsOtp,
  confirmPasswordlessPhoneSignUp,
  confirmPersistentSmsOtp,
  resendPasswordlessPhoneSignUpCode,
  startPasswordlessPhoneSignUp,
  startPersistentSmsOtp,
} from '../src/services/cognitoSmsChallengeService';

jest.mock('../src/services/cognitoSmsChallengeService', () => ({
  clearPersistentSmsOtp: jest.fn(async () => undefined),
  confirmPasswordlessPhoneSignUp: jest.fn(async () => undefined),
  confirmPersistentSmsOtp: jest.fn(async () => undefined),
  resendPasswordlessPhoneSignUpCode: jest.fn(async () => undefined),
  startPasswordlessPhoneSignUp: jest.fn(),
  startPersistentSmsOtp: jest.fn(),
}));
import {
  confirmPhoneAccess,
  getAuthBearerToken,
  normalizeMexicoPhone,
  startPhoneAccess,
} from '../src/services/authService';

const mockGetCurrentUser = getCurrentUser as jest.Mock;
const mockGetTokens = cognitoUserPoolsTokenProvider.getTokens as jest.Mock;
const mockClearPersistentSmsOtp = clearPersistentSmsOtp as jest.Mock;
const mockConfirmPasswordlessPhoneSignUp = confirmPasswordlessPhoneSignUp as jest.Mock;
const mockConfirmPersistentSmsOtp = confirmPersistentSmsOtp as jest.Mock;
const mockResendPasswordlessPhoneSignUpCode = resendPasswordlessPhoneSignUpCode as jest.Mock;
const mockStartPasswordlessPhoneSignUp = startPasswordlessPhoneSignUp as jest.Mock;
const mockStartPersistentSmsOtp = startPersistentSmsOtp as jest.Mock;

const phone = '+523311778093';

const namedError = (name: string, message: string) => Object.assign(new Error(message), { name });

describe('authService phone OTP flow', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('normalizes Mexican mobile numbers to E.164', () => {
    expect(normalizeMexicoPhone('331 177 8093')).toBe(phone);
    expect(normalizeMexicoPhone('+52 331-177-8093')).toBe(phone);
    expect(() => normalizeMexicoPhone('331177809')).toThrow('10 dígitos');
  });

  it('starts registration OTP for a new phone without a password', async () => {
    mockStartPasswordlessPhoneSignUp.mockResolvedValueOnce({ userConfirmed: false });

    await expect(startPhoneAccess('3311778093')).resolves.toEqual({
      isSignedIn: false,
      phone,
      purpose: 'signUp',
    });
    expect(mockStartPasswordlessPhoneSignUp).toHaveBeenCalledWith(phone);
  });

  it('starts a login OTP when the phone already has a confirmed account', async () => {
    mockStartPasswordlessPhoneSignUp.mockRejectedValueOnce(namedError('UsernameExistsException', 'User already exists'));
    mockStartPersistentSmsOtp.mockResolvedValueOnce({ isSignedIn: false });

    await expect(startPhoneAccess(phone)).resolves.toEqual({
      isSignedIn: false,
      phone,
      purpose: 'signIn',
    });
    expect(mockClearPersistentSmsOtp).toHaveBeenCalledTimes(1);
    expect(mockStartPersistentSmsOtp).toHaveBeenCalledWith(phone);
    expect(mockResendPasswordlessPhoneSignUpCode).not.toHaveBeenCalled();
  });

  it('resends the registration code when the existing Cognito user is unconfirmed', async () => {
    mockStartPasswordlessPhoneSignUp.mockRejectedValueOnce(namedError('UsernameExistsException', 'User already exists'));
    mockStartPersistentSmsOtp.mockRejectedValueOnce(
      namedError('UserNotConfirmedException', 'User is not confirmed.'),
    );
    mockResendPasswordlessPhoneSignUpCode.mockResolvedValueOnce(undefined);

    await expect(startPhoneAccess(phone)).resolves.toEqual({
      isSignedIn: false,
      phone,
      purpose: 'signUp',
    });
    expect(mockResendPasswordlessPhoneSignUpCode).toHaveBeenCalledWith(phone);
  });

  it('verifies a new phone without attempting an automatic password sign-in', async () => {
    await expect(confirmPhoneAccess(phone, '12345678', 'signUp')).resolves.toEqual({
      isSignedIn: false,
      nextStep: 'REQUEST_SIGN_IN_OTP',
    });
    expect(mockConfirmPasswordlessPhoneSignUp).toHaveBeenCalledWith(phone, '12345678');
    expect(mockConfirmPersistentSmsOtp).not.toHaveBeenCalled();
  });

  it('accepts Cognito six-digit sign-up confirmations but keeps login OTPs at eight digits', async () => {
    await expect(confirmPhoneAccess(phone, '123456', 'signUp')).resolves.toEqual({
      isSignedIn: false,
      nextStep: 'REQUEST_SIGN_IN_OTP',
    });
    await expect(confirmPhoneAccess(phone, '123456', 'signIn')).rejects.toThrow('8 dígitos');
  });

  it('confirms an existing-user OTP with the persisted Cognito challenge', async () => {
    mockConfirmPersistentSmsOtp.mockResolvedValueOnce(undefined);
    mockGetTokens.mockResolvedValueOnce({
      idToken: { payload: { phone_number: phone } },
    });
    mockGetCurrentUser.mockResolvedValueOnce({ userId: 'driver-1', username: phone });

    await expect(confirmPhoneAccess(phone, '12345678', 'signIn')).resolves.toEqual({
      isSignedIn: true,
      user: { userId: 'driver-1', username: phone, email: '', phone },
    });
    expect(mockConfirmPersistentSmsOtp).toHaveBeenCalledWith(phone, '12345678');
  });

  it('uses the User Pool JWT without requesting identity-pool credentials', async () => {
    const idToken = { toString: () => 'user-pool-token' };
    mockGetTokens.mockResolvedValueOnce({ idToken });

    await expect(getAuthBearerToken()).resolves.toBe('user-pool-token');
    expect(mockGetTokens).toHaveBeenCalledTimes(1);
  });
});
