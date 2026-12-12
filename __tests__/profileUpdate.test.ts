jest.mock('aws-amplify/auth', () => ({
  signUp: jest.fn(),
  confirmSignUp: jest.fn(),
  signIn: jest.fn(),
  signOut: jest.fn(),
  getCurrentUser: jest.fn(),
  fetchAuthSession: jest.fn(),
  fetchUserAttributes: jest.fn(),
  resendSignUpCode: jest.fn(),
  resetPassword: jest.fn(),
  confirmResetPassword: jest.fn(),
  updateUserAttribute: jest.fn(),
  confirmUserAttribute: jest.fn(),
}));

import {
  updateUserAttribute,
  confirmUserAttribute,
} from 'aws-amplify/auth';
import {
  authUpdateName,
  authRequestPhoneUpdate,
  authConfirmPhoneUpdate,
} from '../src/services/authService';

const mockedUpdateUserAttribute = jest.mocked(updateUserAttribute);
const mockedConfirmUserAttribute = jest.mocked(confirmUserAttribute);

describe('authUpdateName', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('actualiza el nombre correctamente', async () => {
    mockedUpdateUserAttribute.mockResolvedValueOnce({
      isUpdated: true,
      nextStep: { updateAttributeStep: 'DONE' },
    } as never);

    const result = await authUpdateName({ name: 'Juan Pérez' });
    expect(result.error).toBeNull();
    expect(result.data).toBeUndefined();
    expect(mockedUpdateUserAttribute).toHaveBeenCalledWith({
      userAttribute: { attributeKey: 'name', value: 'Juan Pérez' },
    });
  });

  it('rechaza nombre muy corto sin llamar a Cognito', async () => {
    const result = await authUpdateName({ name: 'A' });
    expect(result.error).toBe('El nombre debe tener al menos 2 caracteres');
    expect(result.data).toBeNull();
    expect(mockedUpdateUserAttribute).not.toHaveBeenCalled();
  });

  it('propaga errores de Cognito', async () => {
    mockedUpdateUserAttribute.mockRejectedValueOnce(
      new Error('Validation error: name is required'),
    );

    const result = await authUpdateName({ name: 'Juan Pérez' });
    expect(result.error).toBe('Validation error: name is required');
    expect(result.data).toBeNull();
  });

  it('recorta espacios del nombre', async () => {
    mockedUpdateUserAttribute.mockResolvedValueOnce({
      isUpdated: true,
      nextStep: { updateAttributeStep: 'DONE' },
    } as never);

    await authUpdateName({ name: '  María García  ' });
    expect(mockedUpdateUserAttribute).toHaveBeenCalledWith({
      userAttribute: { attributeKey: 'name', value: 'María García' },
    });
  });
});

describe('authRequestPhoneUpdate', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('solicita cambio de teléfono con normalización E.164', async () => {
    mockedUpdateUserAttribute.mockResolvedValueOnce({
      isUpdated: false,
      nextStep: {
        updateAttributeStep: 'CONFIRM_WITH_CODE',
        codeDeliveryDetails: {
          destination: '+523111234567',
          deliveryMedium: 'SMS',
          attributeName: 'phone_number',
        },
      },
    } as never);

    const result = await authRequestPhoneUpdate({ phoneNumber: '3111234567' });
    expect(result.error).toBeNull();
    expect(result.data).toEqual({
      destination: '+523111234567',
      deliveryMedium: 'SMS',
    });
    expect(mockedUpdateUserAttribute).toHaveBeenCalledWith({
      userAttribute: { attributeKey: 'phone_number', value: '+523111234567' },
    });
  });

  it('rechaza teléfono inválido sin llamar a Cognito', async () => {
    const result = await authRequestPhoneUpdate({ phoneNumber: '123' });
    expect(result.error).toBe('Ingresa un número telefónico válido');
    expect(result.data).toBeNull();
    expect(mockedUpdateUserAttribute).not.toHaveBeenCalled();
  });

  it('propaga errores de Cognito', async () => {
    mockedUpdateUserAttribute.mockRejectedValueOnce(
      new Error('Invalid phone number format'),
    );

    const result = await authRequestPhoneUpdate({ phoneNumber: '+525512345678' });
    expect(result.error).toBe('Invalid phone number format');
    expect(result.data).toBeNull();
  });

  it('maneja respuesta isUpdated=true (teléfono sin verificación)', async () => {
    mockedUpdateUserAttribute.mockResolvedValueOnce({
      isUpdated: true,
      nextStep: { updateAttributeStep: 'DONE' },
    } as never);

    const result = await authRequestPhoneUpdate({ phoneNumber: '+525512345678' });
    expect(result.error).toBeNull();
    expect(result.data).toEqual({
      destination: '+525512345678',
      deliveryMedium: 'SMS',
    });
  });
});

describe('authConfirmPhoneUpdate', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('confirma el código correctamente', async () => {
    mockedConfirmUserAttribute.mockResolvedValueOnce(undefined as never);

    const result = await authConfirmPhoneUpdate({
      phoneNumber: '+523311234567',
      confirmationCode: '123456',
    });
    expect(result.error).toBeNull();
    expect(result.data).toBeUndefined();
    expect(mockedConfirmUserAttribute).toHaveBeenCalledWith({
      userAttributeKey: 'phone_number',
      confirmationCode: '123456',
    });
  });

  it('rechaza código vacío sin llamar a Cognito', async () => {
    const result = await authConfirmPhoneUpdate({
      phoneNumber: '+523311234567',
      confirmationCode: '',
    });
    expect(result.error).toBe('Ingresa el código de confirmación');
    expect(mockedConfirmUserAttribute).not.toHaveBeenCalled();
  });

  it('propaga errores de Cognito', async () => {
    mockedConfirmUserAttribute.mockRejectedValueOnce(
      new Error('Invalid verification code'),
    );

    const result = await authConfirmPhoneUpdate({
      phoneNumber: '+523311234567',
      confirmationCode: '999999',
    });
    expect(result.error).toBe('Invalid verification code');
  });

  it('recorta espacios del código', async () => {
    mockedConfirmUserAttribute.mockResolvedValueOnce(undefined as never);

    await authConfirmPhoneUpdate({
      phoneNumber: '+523311234567',
      confirmationCode: '  654321  ',
    });
    expect(mockedConfirmUserAttribute).toHaveBeenCalledWith({
      userAttributeKey: 'phone_number',
      confirmationCode: '654321',
    });
  });
});
