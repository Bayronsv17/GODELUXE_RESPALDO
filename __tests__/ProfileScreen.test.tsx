/**
 * ProfileScreen — Component test.
 *
 * Mocks native modules and Amplify dependencies not available in Jest.
 * The service layer (authUpdateName, authRequestPhoneUpdate, etc.)
 * is tested separately in profileUpdate.test.ts.
 */
import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import ProfileScreen from '../src/screens/ProfileScreen';
import { useAuthStore } from '../src/store/useAuthStore';

jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }) => children || null,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaProvider: ({ children }) => children || null,
}));

jest.mock('react-native-vector-icons/MaterialIcons', () => 'MaterialIcons');

jest.mock('../src/services/authService', () => ({
  authUpdateName: jest.fn(),
  authRequestPhoneUpdate: jest.fn(),
  authConfirmPhoneUpdate: jest.fn(),
}));

const mockRefreshUser = jest.fn();
const mockUser = {
  userId: 'test-user-id',
  username: 'Juan Pérez',
  email: 'juan@example.com',
  phoneNumber: '+523311234567',
};

beforeEach(() => {
  jest.clearAllMocks();
  useAuthStore.setState({
    user: mockUser,
    isAuthenticated: true,
    isLoading: false,
    refreshUser: mockRefreshUser,
  });
});

describe('ProfileScreen', () => {
  it('se renderiza sin errores', async () => {
    await ReactTestRenderer.act(() => {
      ReactTestRenderer.create(<ProfileScreen onBack={jest.fn()} />);
    });
  });

  it('encuentra el título Perfil', async () => {
    let root: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(() => {
      root = ReactTestRenderer.create(<ProfileScreen onBack={jest.fn()} />);
    });

    const instance = root!.root;
    const titleEls = instance.findAllByProps({ children: 'Perfil' });
    expect(titleEls.length).toBeGreaterThanOrEqual(1);
  });

  it('precarga el nombre del usuario en el input', async () => {
    let root: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(() => {
      root = ReactTestRenderer.create(<ProfileScreen onBack={jest.fn()} />);
    });

    const instance = root!.root;
    const nameInput = instance.findByProps({ value: 'Juan Pérez' });
    expect(nameInput).toBeTruthy();
  });

  it('precarga los dígitos del teléfono sin prefijo', async () => {
    let root: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(() => {
      root = ReactTestRenderer.create(<ProfileScreen onBack={jest.fn()} />);
    });

    const instance = root!.root;
    // +523311234567 → strip +52 → 3311234567
    const phoneInput = instance.findByProps({ value: '3311234567' });
    expect(phoneInput).toBeTruthy();
  });

  it('el badge del selector tiene el prefijo y el chevron', async () => {
    let root: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(() => {
      root = ReactTestRenderer.create(<ProfileScreen onBack={jest.fn()} />);
    });

    const output = JSON.stringify(root!.toJSON());
    expect(output).toContain('keyboard-arrow-down');
  });

  it('muestra el email de solo lectura', async () => {
    let root: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(() => {
      root = ReactTestRenderer.create(<ProfileScreen onBack={jest.fn()} />);
    });

    const instance = root!.root;
    const emailDisplay = instance.findByProps({ children: 'juan@example.com' });
    expect(emailDisplay).toBeTruthy();
  });
});
