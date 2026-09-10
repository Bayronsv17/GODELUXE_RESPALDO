import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { AccessibilityInfo, Linking, Text, useWindowDimensions } from 'react-native';
import {
  initPaymentSheet,
  initStripe,
  loadConnectAndInitialize,
  presentPaymentSheet,
  retrieveSetupIntent,
} from '@stripe/stripe-react-native';
import WalletScreen from '../src/screens/WalletScreen';
import { useWalletData } from '../src/hooks/useWalletData';
import i18n from '../src/i18n';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(),
}));

jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children, ...props }: any) => {
    const { View } = require('react-native');
    return <View {...props}>{children}</View>;
  },
  useSafeAreaInsets: () => ({ top: 24, right: 0, bottom: 20, left: 0 }),
}));

jest.mock('../src/hooks/useWalletData', () => ({
  useWalletData: jest.fn(),
}));

jest.mock('../src/config/appConfig', () => ({
  APP_CONFIG: { REST_API: { STRIPE_PUBLISHABLE_KEY: 'pk_test_driver' } },
}));

const balance = {
  available: 12000,
  pending: 0,
  currency: 'MXN',
  lastUpdated: '2026-07-15T12:00:00.000Z',
  saldoTarjetaCents: 12000,
  comisionEfectivoPendienteCents: 0,
  balanceGeneralCents: 12000,
  isBlocked: false,
  weekStart: null,
  lastMovementAt: null,
};

const baseWallet = (): any => ({
  activeTab: 'TRIPS' as const,
  dateFilter: 'ALL' as const,
  setActiveTab: jest.fn(),
  setDateFilter: jest.fn(),
  walletBalance: balance,
  stripeAccount: {
    status: 'ACTIVE' as const,
    accountId: 'acct_1',
    chargesEnabled: true,
    payoutsEnabled: true,
    bankLast4: '4242',
    bankName: 'Banco',
  },
  backupMethod: { status: 'NOT_CONFIGURED' as const },
  cashPolicy: { debtLimitCents: -50000, netBalanceCents: 12000, cashTripsAllowed: true },
  transactions: [],
  balanceStatus: 'success' as const,
  stripeStatus: 'success' as const,
  historyStatus: 'success' as const,
  balanceError: null,
  stripeError: null,
  historyError: null,
  hydrated: true,
  refreshing: false,
  loadingMore: false,
  hasMore: false,
  lastUpdatedAt: Date.now(),
  refreshCurrent: jest.fn(),
  refreshBalance: jest.fn(),
  refreshStripe: jest.fn(),
  loadHistory: jest.fn(),
  loadMoreHistory: jest.fn(),
  startStripeOnboarding: jest.fn(),
  startBackupMethodSetup: jest.fn(),
  confirmBackupMethodSetup: jest.fn(),
  startBackupMethodSetupIntent: jest.fn(),
  confirmBackupMethodSetupIntent: jest.fn(),
});

const renderWallet = (overrides: Record<string, unknown> = {}) => {
  const wallet = { ...baseWallet(), ...overrides };
  (useWalletData as jest.Mock).mockReturnValue(wallet);
  const onClose = jest.fn();
  let renderer: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    renderer = ReactTestRenderer.create(<WalletScreen onClose={onClose} driverToken="driver-1" />);
  });
  return { renderer: renderer!, wallet, onClose };
};

describe('WalletScreen', () => {
  const renderers: ReactTestRenderer.ReactTestRenderer[] = [];

  beforeEach(async () => {
    await i18n.changeLanguage('es');
    (useWindowDimensions as jest.Mock).mockReturnValue({ width: 390, height: 844, scale: 3, fontScale: 1 });
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  });

  afterEach(() => {
    ReactTestRenderer.act(() => renderers.splice(0).forEach(renderer => renderer.unmount()));
    jest.restoreAllMocks();
    jest.clearAllMocks();
  });

  it('renders a geometry-matched skeleton before cache hydration', () => {
    const result = renderWallet({ hydrated: false, walletBalance: null, stripeAccount: null });
    renderers.push(result.renderer);

    expect(result.renderer.root.findByProps({ testID: 'wallet-initial-skeleton' })).toBeTruthy();
    expect(result.renderer.root.findByProps({ testID: 'wallet-icon-close' })).toBeTruthy();
    expect(result.renderer.root.findByProps({ testID: 'wallet-refresh' }).props.accessibilityRole).toBe('button');
  });

  it('uses Material icon semantics and accessible selected controls', () => {
    const result = renderWallet();
    renderers.push(result.renderer);

    expect(result.renderer.root.findByProps({ testID: 'wallet-icon-account-balance-wallet' })).toBeTruthy();
    expect(result.renderer.root.findByProps({ testID: 'wallet-tab-trips' }).props.accessibilityState.selected).toBe(true);
    expect(result.renderer.root.findByProps({ testID: 'wallet-filter-all' }).props.accessibilityState.selected).toBe(true);
  });

  it('does not flash the bank-link action while Stripe is unresolved', () => {
    const result = renderWallet({ stripeAccount: null, stripeStatus: 'loading' });
    renderers.push(result.renderer);

    expect(result.renderer.root.findAllByProps({ testID: 'wallet-link-bank' })).toHaveLength(0);
  });

  it('shows bank linking only after a valid disconnected response', () => {
    const result = renderWallet({
      stripeAccount: { status: 'NOT_CONNECTED', chargesEnabled: false, payoutsEnabled: false },
      stripeStatus: 'success',
    });
    renderers.push(result.renderer);

    expect(result.renderer.root.findByProps({ testID: 'wallet-link-bank' }).props.accessibilityRole).toBe('button');
  });

  it('opens Stripe embedded onboarding inside the wallet', async () => {
    const startStripeOnboarding = jest.fn().mockResolvedValue({
      clientSecret: 'ek_test_embedded_session_secret_123',
      accountId: 'acct_test',
      expiresAt: '2027-01-01T00:00:00.000Z',
    });
    const result = renderWallet({
      stripeAccount: { status: 'NOT_CONNECTED', chargesEnabled: false, payoutsEnabled: false },
      stripeStatus: 'success',
      startStripeOnboarding,
    });
    renderers.push(result.renderer);

    await ReactTestRenderer.act(async () => {
      await result.renderer.root.findByProps({ testID: 'wallet-link-bank' }).props.onPress();
    });

    const connectOptions = jest.mocked(loadConnectAndInitialize).mock.results.at(-1)?.value as {
      fetchClientSecret: () => Promise<string>;
    };
    await connectOptions.fetchClientSecret();
    expect(startStripeOnboarding).toHaveBeenCalledTimes(1);
    expect(result.renderer.root.findByProps({ testID: 'wallet-stripe-connect-embedded' })).toBeTruthy();
    expect(result.renderer.root.findByProps({ testID: 'mock-connect-account-onboarding' })).toBeTruthy();
  });

  it('shows designed consent and opens native PaymentSheet for backup-card setup', async () => {
    const startBackupMethodSetupIntent = jest.fn().mockResolvedValue({
      setupIntentId: 'seti_test_backup',
      clientSecret: 'seti_test_backup_secret_123',
      customerId: 'cus_driver',
    });
    const confirmBackupMethodSetupIntent = jest.fn().mockResolvedValue({ backupMethod: { status: 'ACTIVE' } });
    const openUrl = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined as never);
    const result = renderWallet({ startBackupMethodSetupIntent, confirmBackupMethodSetupIntent });
    renderers.push(result.renderer);

    ReactTestRenderer.act(() => result.renderer.root.findByProps({ testID: 'wallet-backup-method' }).props.onPress());
    expect(startBackupMethodSetupIntent).not.toHaveBeenCalled();
    expect(result.renderer.root.findByProps({ testID: 'wallet-backup-consent' })).toBeTruthy();
    const actions = result.renderer.root.findByProps({ testID: 'wallet-backup-consent-confirm' });
    expect(actions.props.accessibilityState.disabled).toBe(true);
    ReactTestRenderer.act(() => result.renderer.root.findByProps({ testID: 'wallet-backup-consent-checkbox' }).props.onPress());
    expect(actions.props.accessibilityState.disabled).toBe(false);
    await ReactTestRenderer.act(async () => { actions.props.onPress?.(); });

    await ReactTestRenderer.act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(startBackupMethodSetupIntent).toHaveBeenCalledTimes(1);
    expect(openUrl).not.toHaveBeenCalled();
    expect(initStripe).toHaveBeenCalledWith(expect.objectContaining({
      publishableKey: 'pk_test_driver',
      urlScheme: 'godeluxe',
    }));
    expect(initPaymentSheet).toHaveBeenCalledWith(expect.objectContaining({
      setupIntentClientSecret: 'seti_test_backup_secret_123',
      merchantDisplayName: 'GoDeluxe',
    }));
    expect(presentPaymentSheet).toHaveBeenCalledTimes(1);
    expect(retrieveSetupIntent).toHaveBeenCalledWith('seti_test_backup_secret_123');
    expect(confirmBackupMethodSetupIntent).toHaveBeenCalledWith('seti_test_backup');
  });

  it('keeps loading distinct from a successful empty history', () => {
    const loading = renderWallet({ historyStatus: 'loading' });
    renderers.push(loading.renderer);
    expect(loading.renderer.root.findByProps({ testID: 'wallet-history-skeleton' })).toBeTruthy();
    expect(loading.renderer.root.findAllByProps({ testID: 'wallet-history-empty' })).toHaveLength(0);

    const empty = renderWallet({ historyStatus: 'success' });
    renderers.push(empty.renderer);
    expect(empty.renderer.root.findByProps({ testID: 'wallet-history-empty' })).toBeTruthy();
  });

  it('renders cached movements and labels their metrics as loaded', () => {
    const result = renderWallet({
      transactions: [{
        id: 'trip-1',
        type: 'TRIP_EARNING',
        status: 'COMPLETED',
        amount: 10000,
        net: 8800,
        fee: 1200,
        description: 'Viaje · Centro',
        createdAt: new Date().toISOString(),
        paymentMethod: 'CARD',
      }],
    });
    renderers.push(result.renderer);
    const text = result.renderer.root.findAllByType(Text).map(node => String(node.props.children));

    expect(result.renderer.root.findByProps({ testID: 'wallet-transaction-trip-1' })).toBeTruthy();
    expect(text).toContain('Ganancias cargadas');
  });

  it('provides an explicit retry for a failed history', () => {
    const result = renderWallet({ historyStatus: 'error', historyError: 'Sin conexión' });
    renderers.push(result.renderer);

    const error = result.renderer.root.findByProps({ testID: 'wallet-history-error' });
    const retry = error.findAll(node => node.props.accessibilityLabel === 'Reintentar')[0];
    ReactTestRenderer.act(() => retry.props.onPress());

    expect(result.wallet.loadHistory).toHaveBeenCalledWith('TRIPS', 'ALL', true);
  });
});
