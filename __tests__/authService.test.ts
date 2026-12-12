jest.mock('aws-amplify/auth', () => ({
  signUp: jest.fn(),
  confirmSignUp: jest.fn(),
  signIn: jest.fn(),
  signOut: jest.fn(),
  fetchAuthSession: jest.fn(),
  resendSignUpCode: jest.fn(),
  resetPassword: jest.fn(),
  confirmResetPassword: jest.fn(),
}));

import { fetchAuthSession } from 'aws-amplify/auth';
import { getAuthBearerToken } from '../src/services/authService';

const mockedFetchAuthSession = jest.mocked(fetchAuthSession);

describe('getAuthBearerToken', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('usa tokens cacheados sin forzar refresh por defecto', async () => {
    mockedFetchAuthSession.mockResolvedValueOnce({
      tokens: {
        idToken: { toString: () => 'id-token-demo' },
        accessToken: { toString: () => 'access-token-demo' },
      },
    } as never);

    await expect(getAuthBearerToken()).resolves.toBe('id-token-demo');
    expect(mockedFetchAuthSession).toHaveBeenCalledTimes(1);
    expect(mockedFetchAuthSession).toHaveBeenCalledWith(undefined);
  });

  it('fuerza refresh cuando se pide explicitamente', async () => {
    mockedFetchAuthSession.mockResolvedValueOnce({
      tokens: {
        idToken: { toString: () => 'id-token-fresh' },
        accessToken: { toString: () => 'access-token-fresh' },
      },
    } as never);

    await expect(getAuthBearerToken({ forceRefresh: true })).resolves.toBe(
      'id-token-fresh',
    );
    expect(mockedFetchAuthSession).toHaveBeenCalledWith({ forceRefresh: true });
  });

  it('retorna null si fetchAuthSession falla', async () => {
    mockedFetchAuthSession.mockRejectedValue(new Error('network down'));

    await expect(getAuthBearerToken()).resolves.toBeNull();
  });

  it('prefiere idToken sobre accessToken', async () => {
    mockedFetchAuthSession.mockResolvedValueOnce({
      tokens: {
        accessToken: { toString: () => 'access-only' },
      },
    } as never);

    await expect(getAuthBearerToken()).resolves.toBe('access-only');
  });

  it('retorna null si la sesion no tiene tokens', async () => {
    mockedFetchAuthSession.mockResolvedValueOnce({} as never);

    await expect(getAuthBearerToken()).resolves.toBeNull();
  });
});
