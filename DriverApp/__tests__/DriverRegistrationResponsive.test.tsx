import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { StyleSheet, Text, TextInput, TouchableOpacity } from 'react-native';
import DriverRegistrationScreen from '../src/screens/DriverRegistrationScreen';
import { useAppDialogStore } from '../src/store/useAppDialogStore';

let mockDriverAccount: any = null;
let mockAuthUser: any = { userId: 'driver-1', email: 'driver@example.com' };
let mockRegistrationDraft: string | null = null;

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, fallback?: string | Record<string, unknown>) => {
      if (key === 'registration.uploadingDocumentsProgress' && typeof fallback === 'object') {
        return `Uploading ${fallback.completed}/${fallback.total}`;
      }
      return typeof fallback === 'string' ? fallback : key;
    },
  }),
}));

jest.mock('react-native-safe-area-context', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    SafeAreaView: ({ children, ...props }: any) => <View {...props}>{children}</View>,
    useSafeAreaInsets: () => ({ top: 24, right: 0, bottom: 32, left: 0 }),
  };
});

jest.mock('../src/store/useDriverStore', () => ({
  useDriverStore: () => ({
    driverAccount: mockDriverAccount,
    setDriverAccount: jest.fn(),
  }),
}));

jest.mock('../src/store/useAuthStore', () => ({
  useAuthStore: () => ({
    authUser: mockAuthUser,
    setAuthUser: jest.fn(),
  }),
}));

jest.mock('../src/services/authService', () => ({
  closeSession: jest.fn(),
}));

jest.mock('../src/services/providerOnboardingService', () => ({
  submitProviderOnboarding: jest.fn(),
}));

jest.mock('../src/services/documentUploadService', () => ({
  uploadProviderDocumentsIfNeeded: jest.fn(),
}));

jest.mock('../src/services/driverApiService', () => ({
  upsertDriverPrivateProfile: jest.fn(async ({ profile }: any) => profile),
}));

jest.mock('../src/utils/secureStorage', () => ({
  saveSecureData: jest.fn(async () => undefined),
  getSecureData: jest.fn(async () => mockRegistrationDraft),
  removeSecureData: jest.fn(async () => undefined),
  purgeLegacyInsecureData: jest.fn(async () => undefined),
}));

jest.mock('react-native-image-picker', () => ({
  launchImageLibrary: jest.fn(),
}));

describe('DriverRegistrationScreen responsive layout', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDriverAccount = null;
    mockAuthUser = { userId: 'driver-1', email: 'driver@example.com' };
    mockRegistrationDraft = null;
    useAppDialogStore.setState({ queue: [] });
  });

  it('does not derive a verified phone number from digits in an email or username', () => {
    mockAuthUser = {
      userId: 'driver-1',
      email: 'driver1234567890@example.com',
      username: 'driver1234567890@example.com',
    };

    let renderer: ReactTestRenderer.ReactTestRenderer | undefined;
    ReactTestRenderer.act(() => {
      renderer = ReactTestRenderer.create(<DriverRegistrationScreen />);
    });

    const phoneInput = renderer!.root
      .findAllByType(TextInput)
      .find((input) => input.props.textContentType === 'telephoneNumber');

    expect(phoneInput).toBeTruthy();
    expect(phoneInput!.props.value).toBe('');
  });

  it('reserves scroll space for the measured footer height', () => {
    let renderer: ReactTestRenderer.ReactTestRenderer | undefined;

    ReactTestRenderer.act(() => {
      renderer = ReactTestRenderer.create(<DriverRegistrationScreen />);
    });

    const root = renderer!.root;
    const footer = root.findByProps({ testID: 'registration-footer' });

    ReactTestRenderer.act(() => {
      footer.props.onLayout({ nativeEvent: { layout: { height: 92 } } });
    });

    const scroll = root.findByProps({ testID: 'registration-scroll' });
    const scrollContentStyle = StyleSheet.flatten(scroll.props.contentContainerStyle);

    expect(root.findByProps({ testID: 'registration-safe-screen' })).toBeTruthy();
    expect(scrollContentStyle.paddingBottom).toBe(116);
  });

  it('explains a short license identifier and preserves letters and numbers', async () => {
    mockRegistrationDraft = JSON.stringify({ step: 3, vehicleBrand: 'Ford', vehicleModel: 'Focus', vehicleYear: '2024', vehiclePlate: 'ABC1234', licenseNumberText: 'A1', autoColor: 'Blanco' });
    let tree: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      tree = ReactTestRenderer.create(<DriverRegistrationScreen />);
    });
    const license = () => tree!.root.findAllByType(TextInput).find(input => input.props.accessibilityLabel === 'Driver license number')!;
    expect(tree!.root.findByProps({ testID: 'registration-licenseNumberText-feedback' })).toBeTruthy();
    expect(tree!.root.findByProps({ testID: 'registration-footer' }).findByType(TouchableOpacity).props.disabled).toBe(true);
    ReactTestRenderer.act(() => license().props.onChangeText('MX-12345'));
    expect(license().props.value).toBe('MX-12345');
    expect(tree!.root.findByProps({ testID: 'registration-footer' }).findByType(TouchableOpacity).props.disabled).toBe(false);
    ReactTestRenderer.act(() => tree!.unmount());
  });

  it('shows document upload progress while the final registration submit is running', async () => {
    const { uploadProviderDocumentsIfNeeded } = require('../src/services/documentUploadService');
    const { submitProviderOnboarding } = require('../src/services/providerOnboardingService');
    let resolveUpload: ((account: any) => void) | undefined;

    mockRegistrationDraft = JSON.stringify({
      cellphone: '1234567890',
      lastName: 'Lovelace',
      firstName: 'Ada',
      city: 'CDMX',
      curp: 'LOAA000101HDFABC09',
      financialProfile: { birthDate: '1990-01-01', rfc: 'LOAA900101AB1', addressLine1: 'Calle 1', addressLine2: '', state: 'Nayarit', postalCode: '63000' },
      stripeTermsVersion: 'connect-mx-2026-09-15',
      vehicleBrand: 'Tesla',
      vehicleModel: 'Model 3',
      vehicleYear: '2024',
      vehiclePlate: 'ABC1234',
      licenseNumberText: 'LIC12345',
      autoColor: 'Black',
      selectedTier: 'Go Deluxe',
      inePhotoUri: 'file:///ine.jpg',
      ineBackPhotoUri: 'file:///ine-back.jpg',
      licensePhotoUri: 'file:///license.jpg',
      profilePhotoUri: 'file:///profile.jpg',
      circulationCardPhotoUri: 'file:///circulation.jpg',
      step: 5,
    });

    uploadProviderDocumentsIfNeeded.mockImplementation(async (_user: any, account: any, options: any) => {
      options.onProgress({ completed: 1, total: 5 });
      return new Promise((resolve) => {
        resolveUpload = (uploaded: any) => resolve({ ...account, ...uploaded });
      });
    });
    submitProviderOnboarding.mockResolvedValue({ providerId: 'driver-1' });

    let renderer: ReactTestRenderer.ReactTestRenderer | undefined;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(<DriverRegistrationScreen />);
      await Promise.resolve();
      await Promise.resolve();
    });

    const root = renderer!.root;
    expect(root.findByProps({ testID: 'registration-ine-front' })).toBeTruthy();
    expect(root.findByProps({ testID: 'registration-ine-back' })).toBeTruthy();
    const documentCopy = root.findAllByType(Text).map((node) => node.props.children);
    expect(documentCopy).toContain('Sube dos fotos separadas de la INE, con la credencial completa y sin reflejos.');
    expect(documentCopy).toContain('Frente cargado · Toca para cambiarlo');
    expect(documentCopy).toContain('Reverso cargado · Toca para cambiarlo');
    const submitButton = root
      .findByProps({ testID: 'registration-footer' })
      .findAllByType(TouchableOpacity)
      .find((button: any) => button.props.disabled === false);

    expect(submitButton).toBeTruthy();

    await ReactTestRenderer.act(async () => {
      submitButton!.props.onPress();
      await Promise.resolve();
      await Promise.resolve();
    });

    const hasProgressLabel = root
      .findAllByType(Text)
      .some((node) => node.props.children === 'Uploading 1/5');
    const hasLegacyUploadingLabel = root
      .findAllByType(Text)
      .some((node) => node.props.children === 'Uploading documents...');

    expect(hasProgressLabel).toBe(true);
    expect(hasLegacyUploadingLabel).toBe(false);

    await ReactTestRenderer.act(async () => {
      resolveUpload?.({
        documents: {
          inePhotoUri: 'private/identity/providers/driver-1/ine.jpg',
          ineBackPhotoUri: 'private/identity/providers/driver-1/ine-back.jpg',
          licensePhotoUri: 'private/identity/providers/driver-1/license.jpg',
          profilePhotoUri: 'protected/providers/driver-1/profile.jpg',
          circulationCardPhotoUri: 'private/identity/providers/driver-1/circulation.jpg',
        },
      });
      await Promise.resolve();
      await Promise.resolve();
    });
  });

  it('opens the native gallery from each document row without camera controls', async () => {
    const { launchImageLibrary } = require('react-native-image-picker');
    mockRegistrationDraft = JSON.stringify({ step: 5 });
    launchImageLibrary.mockResolvedValue({ assets: [{ uri: 'file:///gallery-back.jpg' }] });

    let renderer: ReactTestRenderer.ReactTestRenderer | undefined;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(<DriverRegistrationScreen />);
      await Promise.resolve();
      await Promise.resolve();
    });
    const root = renderer!.root;
    for (const testID of [
      'registration-ine-front', 'registration-ine-back', 'registration-license-photo',
      'registration-profile-photo', 'registration-circulation-photo',
    ]) {
      expect(root.findByProps({ testID })).toBeTruthy();
      expect(root.findAllByProps({ testID: `${testID}-camera` })).toHaveLength(0);
    }

    await ReactTestRenderer.act(async () => {
      root.findByProps({ testID: 'registration-ine-front' }).props.onPress();
      await Promise.resolve();
    });
    expect(launchImageLibrary).toHaveBeenCalledWith({ mediaType: 'photo', selectionLimit: 1 });
    expect(useAppDialogStore.getState().queue).toHaveLength(0);
    expect(root.findAllByType(Text).some(node => node.props.children === 'Frente cargado · Toca para cambiarlo')).toBe(true);
    expect(root.findAllByType(Text).some(node => node.props.children === 'Elegir de galería')).toBe(true);

    await ReactTestRenderer.act(async () => {
      root.findByProps({ testID: 'registration-ine-back' }).props.onPress();
      await Promise.resolve();
    });
    expect(launchImageLibrary).toHaveBeenCalledTimes(2);
    expect(root.findAllByType(Text).some(node => node.props.children === 'Reverso cargado · Toca para cambiarlo')).toBe(true);
  });

  it('clears previously stored document paths after a rejection and requires four new files', async () => {
    mockDriverAccount = {
      userId: 'driver-1',
      phone: '+521234567890',
      firstName: 'Ada',
      lastName: 'Lovelace',
      city: 'CDMX',
      curp: 'LOAA000101HDFABC09',
      vehicleBrand: 'Tesla',
      vehicleModel: 'Model 3',
      vehicleYear: '2024',
      vehiclePlate: 'ABC1234',
      licenseNumberText: 'LIC12345',
      autoColor: 'Black',
      vehicleTier: 'Go Deluxe',
      status: 'REJECTED',
      documents: {
        inePhotoUri: 'private/identity/providers/driver-1/ine-old.jpg',
        licensePhotoUri: 'private/identity/providers/driver-1/license-old.jpg',
        profilePhotoUri: 'protected/identity/providers/driver-1/profile-old.jpg',
        circulationCardPhotoUri: 'private/identity/providers/driver-1/circulation-old.jpg',
      },
    };

    let renderer: ReactTestRenderer.ReactTestRenderer | undefined;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(<DriverRegistrationScreen />);
      await Promise.resolve();
      await Promise.resolve();
    });

    const root = renderer!.root;
    for (let index = 0; index < 4; index += 1) {
      await ReactTestRenderer.act(async () => {
        root.findByProps({ testID: 'registration-footer' }).findByType(TouchableOpacity).props.onPress();
        await Promise.resolve();
      });
    }

    expect(root.findAllByType(Text).some((node) => node.props.children === 'Document uploaded')).toBe(false);
    expect(root.findByProps({ testID: 'registration-footer' }).findByType(TouchableOpacity).props.disabled).toBe(true);
  });
});
