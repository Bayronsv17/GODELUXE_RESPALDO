import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { StyleSheet, Text, useWindowDimensions } from 'react-native';
import i18n from '../src/i18n';
import ProfileScreen from '../src/screens/ProfileScreen';
import { useDriverStore } from '../src/store/useDriverStore';
import { DriverAccount } from '../src/types';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 24, right: 0, bottom: 20, left: 0 }),
}));

jest.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: jest.fn() },
  useTranslation: () => ({
    t: (key: string, fallbackOrOptions?: string | Record<string, unknown>, options?: Record<string, unknown>) => {
      if (typeof fallbackOrOptions === 'string') {
        return require('../src/i18n').default.t(key, {
          defaultValue: fallbackOrOptions,
          ...(options ?? {}),
        });
      }
      return require('../src/i18n').default.t(key, fallbackOrOptions);
    },
  }),
}));

jest.mock('../src/components/S3Image', () => ({
  S3Image: (props: Record<string, unknown>) => {
    const { View: MockView } = require('react-native');
    return <MockView {...props} testID="profile-s3-image" />;
  },
}));

const dimensions = (width: number, height: number, fontScale = 1) => ({
  width,
  height,
  scale: 3,
  fontScale,
});

const baseAccount: DriverAccount = {
  userId: 'driver-1',
  phone: '+523111569113',
  firstName: 'Julian',
  lastName: 'Gomez',
  city: 'Tepic',
  curp: 'ABCD123456HXXXX00',
  serviceType: 'AUTO',
  vehicleBrand: 'Nissan',
  vehicleModel: 'Sentra',
  vehicleYear: '2024',
  vehiclePlate: 'JIEFNEU7',
  vehicleTier: 'Go Deluxe',
  autoColor: 'Negro',
  earningsMultiplier: 1.35,
  documents: {
    profilePhotoUri: 'protected/profile.jpg',
    licensePhotoUri: 'protected/license.jpg',
    inePhotoUri: '',
    circulationCardPhotoUri: 'protected/card.jpg',
  },
  createdAt: '2026-07-14T00:00:00.000Z',
  status: 'APPROVED',
};

const renderProfile = (account: DriverAccount = baseAccount) => {
  const onBack = jest.fn();
  const onOpenSupport = jest.fn();
  const onDeleteAccount = jest.fn();
  let renderer: ReactTestRenderer.ReactTestRenderer | undefined;

  useDriverStore.getState().setDriverAccount(account);
  ReactTestRenderer.act(() => {
    renderer = ReactTestRenderer.create(
      <ProfileScreen
        onBack={onBack}
        onOpenSupport={onOpenSupport}
        onDeleteAccount={onDeleteAccount}
      />,
    );
  });

  return { renderer: renderer!, onBack, onOpenSupport, onDeleteAccount };
};

const renderedText = (renderer: ReactTestRenderer.ReactTestRenderer) =>
  renderer.root.findAllByType(Text).map(node => String(node.props.children));

describe('ProfileScreen', () => {
  const mockUseWindowDimensions = useWindowDimensions as jest.Mock;
  const renderers: ReactTestRenderer.ReactTestRenderer[] = [];

  beforeEach(async () => {
    await i18n.changeLanguage('es');
    mockUseWindowDimensions.mockReturnValue(dimensions(390, 844));
  });

  afterEach(() => {
    ReactTestRenderer.act(() => {
      renderers.splice(0).forEach(renderer => renderer.unmount());
      useDriverStore.getState().setDriverAccount(null);
    });
    jest.clearAllMocks();
  });

  it('renders the compact approved summary and Material icons used by Help', () => {
    const result = renderProfile();
    renderers.push(result.renderer);
    const text = renderedText(result.renderer);

    expect(text).toContain('Julian Gomez');
    expect(text).toContain('Go Deluxe · Nissan Sentra');
    expect(text).toContain('Verificado');
    expect(result.renderer.root.findByProps({ testID: 'profile-icon-verified' })).toBeTruthy();
    expect(result.renderer.root.findByProps({ testID: 'profile-icon-trending-up' })).toBeTruthy();
    expect(result.renderer.root.findByProps({ testID: 'profile-icon-support-agent' })).toBeTruthy();
    expect(result.renderer.root.findByProps({ testID: 'profile-icon-delete-outline' })).toBeTruthy();

    const summaryStyle = StyleSheet.flatten(result.renderer.root.findByProps({ testID: 'profile-summary' }).props.style);
    expect(summaryStyle.minHeight).toBe(124);
    expect(summaryStyle.shadowOpacity).toBeUndefined();
  });

  it.each([
    ['PENDING_APPROVAL', 'En revisión', 'profile-icon-hourglass-top'],
    ['REJECTED', 'Requiere atención', 'profile-icon-error-outline'],
  ] as const)('represents the %s account state with text and an icon', (status, label, iconTestID) => {
    const account: DriverAccount = {
      ...baseAccount,
      status,
      rejectionReason: status === 'REJECTED' ? 'La licencia perdió vigencia.' : undefined,
    };
    const result = renderProfile(account);
    renderers.push(result.renderer);
    const text = renderedText(result.renderer);

    expect(text).toContain(label);
    expect(result.renderer.root.findAllByProps({ testID: iconTestID }).length).toBeGreaterThan(0);
    if (status === 'REJECTED') {
      expect(text).toContain('La licencia perdió vigencia.');
      expect(result.renderer.root.findByProps({ testID: 'profile-rejection-reason' })).toBeTruthy();
    }
  });

  it('calculates document progress and keeps uploaded and pending states explicit', () => {
    const account: DriverAccount = {
      ...baseAccount,
      documents: {
        ...baseAccount.documents,
        circulationCardPhotoUri: '',
      },
    };
    const result = renderProfile(account);
    renderers.push(result.renderer);
    const text = renderedText(result.renderer);

    expect(text).toContain('2 de 3 documentos cargados');
    expect(text.filter(value => value === 'Cargado')).toHaveLength(2);
    expect(text.filter(value => value === 'Pendiente')).toHaveLength(1);
    expect(result.renderer.root.findAllByType(Text).filter(node => node.props.testID === 'profile-icon-check-circle')).toHaveLength(2);
    expect(result.renderer.root.findAllByType(Text).filter(node => node.props.testID === 'profile-icon-schedule')).toHaveLength(1);
  });

  it('opens support and preserves the existing delete and back callbacks', () => {
    const result = renderProfile();
    renderers.push(result.renderer);

    ReactTestRenderer.act(() => result.renderer.root.findByProps({ testID: 'profile-back' }).props.onPress());
    ReactTestRenderer.act(() => result.renderer.root.findByProps({ testID: 'profile-open-support' }).props.onPress());
    ReactTestRenderer.act(() => result.renderer.root.findByProps({ testID: 'profile-delete-account' }).props.onPress());

    expect(result.onBack).toHaveBeenCalledTimes(1);
    expect(result.onOpenSupport).toHaveBeenCalledTimes(1);
    expect(result.onDeleteAccount).toHaveBeenCalledTimes(1);
    expect(result.renderer.root.findByProps({ testID: 'profile-open-support' }).props.accessibilityRole).toBe('button');
  });

  it('shows optional vehicle details and remains readable on narrow screens with large text', () => {
    mockUseWindowDimensions.mockReturnValue(dimensions(320, 568, 2));
    const account: DriverAccount = {
      ...baseAccount,
      firstName: 'María Fernanda de los Ángeles',
      lastName: 'Hernández Ramírez',
    };
    const result = renderProfile(account);
    renderers.push(result.renderer);
    const text = renderedText(result.renderer);
    const summary = result.renderer.root.findByProps({ testID: 'profile-summary' });
    const summaryStyle = StyleSheet.flatten(summary.props.style);
    const name = summary.findAllByType(Text).find(node => String(node.props.children).includes('María Fernanda'));

    expect(text).toContain('2024 · Negro');
    expect(summaryStyle.paddingHorizontal).toBe(14);
    expect(name?.props.numberOfLines).toBeUndefined();
    expect(result.renderer.root.findAllByType(Text).every(node => node.props.adjustsFontSizeToFit !== true)).toBe(true);
  });
});
