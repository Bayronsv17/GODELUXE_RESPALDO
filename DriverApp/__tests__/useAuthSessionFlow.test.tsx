import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import {
  completeNewPassword,
  signInWithEmail,
} from '../src/services/authService';
import { claimDriverSession } from '../src/services/driverSessionService';
import { useAuthStore } from '../src/store/useAuthStore';
import { useAuthSessionFlow } from '../src/screens/AuthSession/hooks/useAuthSessionFlow';

jest.mock('../src/services/authService', () => ({
  closeSession: jest.fn(async () => undefined),
  completeNewPassword: jest.fn(),
  confirmPasswordRecovery: jest.fn(),
  confirmRegistration: jest.fn(),
  registerWithEmail: jest.fn(),
  resendVerificationCode: jest.fn(),
  sendPasswordRecoveryCode: jest.fn(),
  signInWithEmail: jest.fn(),
}));

jest.mock('../src/services/driverSessionService', () => ({
  claimDriverSession: jest.fn(),
  isDriverProviderMissing: jest.fn(() => false),
}));

jest.mock('../src/store/useAuthStore', () => ({
  useAuthStore: jest.fn(),
}));

const mockCompleteNewPassword = completeNewPassword as jest.Mock;
const mockSignInWithEmail = signInWithEmail as jest.Mock;
const mockClaimDriverSession = claimDriverSession as jest.Mock;
const mockUseAuthStore = useAuthStore as unknown as jest.Mock;
const mockSetAuthUser = jest.fn();

let latestFlow: ReturnType<typeof useAuthSessionFlow>;

function HookHarness() {
  latestFlow = useAuthSessionFlow();
  return null;
}

describe('useAuthSessionFlow NEW_PASSWORD_REQUIRED', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseAuthStore.mockReturnValue({ setAuthUser: mockSetAuthUser });
    mockClaimDriverSession.mockResolvedValue(undefined);
  });

  it('does not authorize the driver until the permanent password challenge is complete', async () => {
    mockSignInWithEmail.mockResolvedValueOnce({
      isSignedIn: false,
      nextStep: 'NEW_PASSWORD_REQUIRED',
      missingAttributes: ['email'],
    });

    let renderer: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(<HookHarness />);
    });

    ReactTestRenderer.act(() => {
      latestFlow.setEmail('driver@example.com');
      latestFlow.setPassword('Temporary1!');
    });
    await ReactTestRenderer.act(async () => {
      await latestFlow.handleLogin();
    });

    expect(latestFlow.view).toBe('new_password_required');
    expect(mockClaimDriverSession).not.toHaveBeenCalled();
    expect(mockSetAuthUser).not.toHaveBeenCalled();

    const user = {
      userId: 'driver-1',
      username: 'cognito-uuid',
      email: 'driver@example.com',
    };
    mockCompleteNewPassword.mockResolvedValueOnce(user);

    ReactTestRenderer.act(() => {
      latestFlow.setNewPassword('Permanent1!');
    });
    await ReactTestRenderer.act(async () => {
      await latestFlow.handleCompleteNewPassword();
    });

    expect(mockCompleteNewPassword).toHaveBeenCalledWith(
      'driver@example.com',
      'Permanent1!',
      ['email'],
    );
    expect(mockClaimDriverSession).toHaveBeenCalledTimes(1);
    expect(mockSetAuthUser).toHaveBeenCalledWith(user);

    ReactTestRenderer.act(() => renderer!.unmount());
  });
});
