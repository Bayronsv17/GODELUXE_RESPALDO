jest.mock('../src/config/env', () => ({
  config: {
    AMPLIFY: {
      PROJECT_REGION: 'us-east-1',
      AUTH_USER_POOL_CLIENT_ID: 'driver-client',
    },
  },
}));

import {
  confirmPasswordlessPhoneSignUp,
  resendPasswordlessPhoneSignUpCode,
  startPasswordlessPhoneSignUp,
} from '../src/services/cognitoSmsChallengeService';

const phone = '+523311778093';
const mockFetch = jest.fn();
const originalFetch = global.fetch;

const cognitoSuccess = (payload: Record<string, unknown> = {}) => ({
  ok: true,
  json: async () => payload,
});

describe('cognitoSmsChallengeService passwordless registration', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = mockFetch as unknown as typeof fetch;
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  it('signs up a driver with phone OTP and omits Password', async () => {
    mockFetch.mockResolvedValueOnce(cognitoSuccess({ UserConfirmed: false }));

    await expect(startPasswordlessPhoneSignUp(phone)).resolves.toEqual({ userConfirmed: false });

    expect(mockFetch).toHaveBeenCalledWith(
      'https://cognito-idp.us-east-1.amazonaws.com/',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          'X-Amz-Target': 'AWSCognitoIdentityProviderService.SignUp',
        }),
      }),
    );

    const request = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(request).toEqual({
      ClientId: 'driver-client',
      Username: phone,
      UserAttributes: [{ Name: 'phone_number', Value: phone }],
    });
    expect(request).not.toHaveProperty('Password');
  });

  it('uses the same driver client to confirm and resend registration OTPs', async () => {
    mockFetch
      .mockResolvedValueOnce(cognitoSuccess())
      .mockResolvedValueOnce(cognitoSuccess());

    await confirmPasswordlessPhoneSignUp(phone, '12345678');
    await resendPasswordlessPhoneSignUpCode(phone);

    const confirmRequest = JSON.parse(mockFetch.mock.calls[0][1].body);
    const resendRequest = JSON.parse(mockFetch.mock.calls[1][1].body);

    expect(confirmRequest).toEqual({
      ClientId: 'driver-client',
      Username: phone,
      ConfirmationCode: '12345678',
    });
    expect(resendRequest).toEqual({
      ClientId: 'driver-client',
      Username: phone,
    });
  });
});
