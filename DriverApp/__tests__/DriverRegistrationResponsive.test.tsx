import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { Linking, StyleSheet, Text, TextInput, TouchableOpacity, Platform, Modal, FlatList } from 'react-native';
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
  launchCamera: jest.fn(),
  launchImageLibrary: jest.fn(),
}));

describe('DriverRegistrationScreen responsive layout', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.replaceProperty(Platform, 'OS', 'android');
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

  it('blocks continuing with a city from another postal code and unlocks after correcting the address', async () => {
    mockRegistrationDraft = JSON.stringify({step:2, firstName:'Prueba',lastName:'Local',city:'Tepic',curp:'GARC900101MNTBRC08',financialProfile:{birthDate:'1990-01-01',rfc:'GARC900101AB3',addressLine1:'Calle Prueba 25',addressLine2:'Benito Juárez',state:'Nayarit',postalCode:'63923'},stripeTermsVersion:'connect-mx-2026-09-15'});
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {renderer = ReactTestRenderer.create(<DriverRegistrationScreen />);});
    const next = () => renderer.root.findByProps({testID:'registration-footer'}).findByType(TouchableOpacity);
    expect(next().props.disabled).toBe(true);
    expect(renderer.root.findByProps({testID:'financial-city-error'})).toBeTruthy();
    ReactTestRenderer.act(() => renderer.root.findByProps({testID:'financial-city'}).props.onPress());
    ReactTestRenderer.act(() => renderer.root.findByType(FlatList).props.renderItem({item:'Ahuacatlán'}).props.onPress());
    expect(next().props.disabled).toBe(true);
    ReactTestRenderer.act(() => renderer.root.findByProps({testID:'financial-addressLine2'}).props.onPress());
    ReactTestRenderer.act(() => renderer.root.findByType(FlatList).props.renderItem({item:'Benito Juárez'}).props.onPress());
    expect(next().props.disabled).toBe(false);
    ReactTestRenderer.act(() => renderer.unmount());
  });

  it('loads an older partial address draft and requires completing its missing colony', async () => {
    mockRegistrationDraft = JSON.stringify({step:2,city:'Ahuacatlán',financialProfile:{state:'Nayarit',postalCode:'63923'}});
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {renderer = ReactTestRenderer.create(<DriverRegistrationScreen />);});
    expect(renderer.root.findByProps({testID:'financial-addressLine1'}).props.value).toBe('');
    ReactTestRenderer.act(() => renderer.root.findByProps({testID:'financial-addressLine2'}).props.onPress());
    expect(renderer.root.findByType(FlatList).props.data).toContain('Benito Juárez');
    expect(renderer.root.findByProps({testID:'registration-footer'}).findByType(TouchableOpacity).props.disabled).toBe(true);
    ReactTestRenderer.act(() => renderer.unmount());
  });

  it('shows document upload progress while the final registration submit is running', async () => {
    const { uploadProviderDocumentsIfNeeded } = require('../src/services/documentUploadService');
    const { submitProviderOnboarding } = require('../src/services/providerOnboardingService');
    let resolveUpload: ((account: any) => void) | undefined;

    mockRegistrationDraft = JSON.stringify({
      cellphone: '1234567890',
      lastName: 'Lovelace',
      firstName: 'Ada',
      city: 'Tepic',
      curp: 'LOAA000101HDFLBSA4',
      financialProfile: { birthDate: '2000-01-01', rfc: 'LOAA000101AB2', addressLine1: 'Calle 1', addressLine2: 'Tepic Centro', state: 'Nayarit', postalCode: '63000' },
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
    expect(documentCopy).toContain('Puedes tomar fotos ahora o elegirlas de la galería. La INE debe verse completa, sin reflejos y con una foto por cada lado.');
    expect(documentCopy).toContain('Frente listo · Toca para cambiar');
    expect(documentCopy).toContain('Reverso listo · Toca para cambiar');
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

  it('offers camera and gallery for all five documents and retains separate INE sides', async () => {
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
      ReactTestRenderer.act(() => root.findByProps({testID}).props.onPress());
      expect(root.findByProps({ testID: `${testID}-camera` })).toBeTruthy();
      expect(root.findByProps({ testID: `${testID}-gallery` })).toBeTruthy();
      ReactTestRenderer.act(() => root.findAllByType(Modal).find(modal => modal.props.visible)!.props.onRequestClose());
    }

    ReactTestRenderer.act(() => root.findByProps({testID: 'registration-ine-front'}).props.onPress());
    await ReactTestRenderer.act(async () => {
      root.findByProps({ testID: 'registration-ine-front-gallery' }).props.onPress();
      await Promise.resolve();
    });
    expect(launchImageLibrary).toHaveBeenCalledWith({ mediaType: 'photo', selectionLimit: 1 });
    expect(useAppDialogStore.getState().queue).toHaveLength(0);
    expect(root.findAllByType(Text).some(node => node.props.children === 'Frente listo · Toca para cambiar')).toBe(true);
    ReactTestRenderer.act(() => root.findByProps({testID: 'registration-ine-front'}).props.onPress());
    expect(root.findByProps({testID: 'registration-ine-front-preview'}).props.source.uri).toBe('file:///gallery-back.jpg');
    ReactTestRenderer.act(() => root.findAllByType(Modal).find(modal => modal.props.visible)!.props.onRequestClose());

    ReactTestRenderer.act(() => root.findByProps({testID: 'registration-ine-back'}).props.onPress());
    await ReactTestRenderer.act(async () => {
      root.findByProps({ testID: 'registration-ine-back-gallery' }).props.onPress();
      await Promise.resolve();
    });
    expect(launchImageLibrary).toHaveBeenCalledTimes(2);
    expect(root.findAllByType(Text).some(node => node.props.children === 'Reverso listo · Toca para cambiar')).toBe(true);
  });

  const renderDocuments = async () => {
    mockRegistrationDraft = JSON.stringify({ step: 5 });
    let renderer: ReactTestRenderer.ReactTestRenderer | undefined;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(<DriverRegistrationScreen />);
      await Promise.resolve();
      await Promise.resolve();
    });
    return renderer!;
  };

  it.each([
    ['registration-ine-front', 'inePhotoUri', 'back'],
    ['registration-ine-back', 'ineBackPhotoUri', 'back'],
    ['registration-license-photo', 'licensePhotoUri', 'back'],
    ['registration-profile-photo', 'profilePhotoUri', 'front'],
    ['registration-circulation-photo', 'circulationCardPhotoUri', 'back'],
  ])('captures %s into its own document field', async (testID, field, cameraType) => {
    const { launchCamera, launchImageLibrary } = require('react-native-image-picker');
    const { saveSecureData } = require('../src/utils/secureStorage');
    launchCamera.mockResolvedValue({ assets: [{ uri: `file:///${field}.jpg` }] });
    const renderer = await renderDocuments();
    ReactTestRenderer.act(() => renderer.root.findByProps({testID}).props.onPress());
    await ReactTestRenderer.act(async () => { await renderer.root.findByProps({ testID: `${testID}-camera` }).props.onPress(); });
    expect(launchCamera).toHaveBeenCalledWith({ mediaType: 'photo', cameraType, quality: 0.9, saveToPhotos: false });
    expect(launchImageLibrary).not.toHaveBeenCalled();
    const draft = JSON.parse(saveSecureData.mock.calls.at(-1)[1]);
    expect(draft[field]).toBe(`file:///${field}.jpg`);
    for (const other of ['inePhotoUri', 'ineBackPhotoUri', 'licensePhotoUri', 'profilePhotoUri', 'circulationCardPhotoUri']) {
      if (other !== field) expect(draft[other]).toBe('');
    }
    expect(useAppDialogStore.getState().queue).toHaveLength(0);
  });

  it('keeps a previously selected photo when the camera is cancelled', async () => {
    const { launchCamera } = require('react-native-image-picker');
    const { saveSecureData } = require('../src/utils/secureStorage');
    launchCamera.mockResolvedValue({ didCancel: true });
    mockRegistrationDraft = JSON.stringify({ step: 5, inePhotoUri: 'file:///keep-front.jpg' });
    let renderer: ReactTestRenderer.ReactTestRenderer | undefined;
    await ReactTestRenderer.act(async () => { renderer = ReactTestRenderer.create(<DriverRegistrationScreen />); await Promise.resolve(); await Promise.resolve(); });
    ReactTestRenderer.act(() => renderer!.root.findByProps({testID: 'registration-ine-front'}).props.onPress());
    await ReactTestRenderer.act(async () => { await renderer!.root.findByProps({ testID: 'registration-ine-front-camera' }).props.onPress(); });
    expect(JSON.parse(saveSecureData.mock.calls.at(-1)[1]).inePhotoUri).toBe('file:///keep-front.jpg');
    expect(useAppDialogStore.getState().queue).toHaveLength(0);
  });

  it('explains camera permissions and opens settings on request', async () => {
    const { launchCamera } = require('react-native-image-picker');
    const settings = jest.spyOn(Linking, 'openSettings').mockResolvedValue();
    launchCamera.mockResolvedValue({ errorCode: 'permission' });
    const renderer = await renderDocuments();
    ReactTestRenderer.act(() => renderer.root.findByProps({testID: 'registration-ine-front'}).props.onPress());
    await ReactTestRenderer.act(async () => { await renderer.root.findByProps({ testID: 'registration-ine-front-camera' }).props.onPress(); });
    const dialog = useAppDialogStore.getState().queue[0];
    expect(dialog.title).toBe('Permiso necesario');
    expect(dialog.message).toContain('cámara');
    await ReactTestRenderer.act(async () => { dialog.buttons!.find(button => button.text === 'Abrir ajustes')!.onPress!(); });
    expect(settings).toHaveBeenCalledTimes(1);
    settings.mockRestore();
  });

  it.each([
    [{ errorCode: 'camera_unavailable' }, 'Cámara no disponible'],
    [{ errorCode: 'others', errorMessage: 'native private details' }, 'No se pudo agregar la foto'],
    [{ assets: [] }, 'No se pudo agregar la foto'],
  ])('handles a camera failure without exposing native errors', async (result, title) => {
    const { launchCamera } = require('react-native-image-picker');
    launchCamera.mockResolvedValue(result);
    const renderer = await renderDocuments();
    ReactTestRenderer.act(() => renderer.root.findByProps({testID: 'registration-ine-front'}).props.onPress());
    await ReactTestRenderer.act(async () => { await renderer.root.findByProps({ testID: 'registration-ine-front-camera' }).props.onPress(); });
    const dialog = useAppDialogStore.getState().queue[0];
    expect(dialog.title).toBe(title);
    expect(dialog.message).not.toContain('native private details');
  });

  it('dismisses the source sheet before opening the native iOS camera', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const {launchCamera} = require('react-native-image-picker');
    launchCamera.mockResolvedValue({didCancel:true});
    const renderer = await renderDocuments();
    ReactTestRenderer.act(() => renderer.root.findByProps({testID:'registration-ine-front'}).props.onPress());
    const modal = renderer.root.findAllByType(Modal).find(item => item.props.visible)!;
    ReactTestRenderer.act(() => renderer.root.findByProps({testID:'registration-ine-front-camera'}).props.onPress());
    expect(launchCamera).not.toHaveBeenCalled();
    expect(modal.props.visible).toBe(false);
    await ReactTestRenderer.act(async () => {await modal.props.onDismiss();});
    expect(launchCamera).toHaveBeenCalledTimes(1);
  });

  it('blocks simultaneous pickers and enables the controls after cancellation', async () => {
    const { launchCamera, launchImageLibrary } = require('react-native-image-picker');
    let resolveCamera!: (result: object) => void;
    launchCamera.mockImplementationOnce(() => new Promise(resolve => { resolveCamera = resolve; }));
    const renderer = await renderDocuments();
    ReactTestRenderer.act(() => renderer.root.findByProps({testID: 'registration-ine-front'}).props.onPress());
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({ testID: 'registration-ine-front-camera' }).props.onPress();
    });
    expect(launchCamera).toHaveBeenCalledTimes(1);
    expect(launchImageLibrary).not.toHaveBeenCalled();
    expect(renderer.root.findByProps({ testID: 'registration-profile-photo' }).props.disabled).toBe(true);
    await ReactTestRenderer.act(async () => { resolveCamera({ didCancel: true }); });
    expect(renderer.root.findByProps({ testID: 'registration-profile-photo' }).props.disabled).toBe(false);
  });

  it('clears previously stored document paths after a rejection and requires four new files', async () => {
    mockDriverAccount = {
      userId: 'driver-1',
      phone: '+521234567890',
      firstName: 'Ada',
      lastName: 'Lovelace',
      city: 'CDMX',
      curp: 'LOAA000101HDFLBSA4',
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
