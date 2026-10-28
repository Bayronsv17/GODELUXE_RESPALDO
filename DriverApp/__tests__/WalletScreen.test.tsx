import { AppButton } from '../src/components/ui/AppButton';
import { AppDialog } from '../src/components/ui/AppDialog';
import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { AccessibilityInfo, ActivityIndicator, Linking, Text, useWindowDimensions } from 'react-native';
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

jest.mock('../src/services/driverApiService', () => ({
  attachDriverBankAccount: jest.fn().mockResolvedValue({ accountId: 'acct_1', bankAccountId: 'ba_1', clabeLast4: '1234', status: 'ACTIVE' }),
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
  attachBankAccount: jest.fn(async (clabe: string) => {
    return (require('../src/services/driverApiService').attachDriverBankAccount)({
      clabe,
      idempotencyKey: `wallet-bank-${Date.now()}`,
    });
  }),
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

  it('attaches bank account natively with 18-digit CLABE and never mounts embedded Stripe onboarding', async () => {
    const { attachDriverBankAccount } = require('../src/services/driverApiService');
    const refreshStripe = jest.fn().mockResolvedValue({ status: 'ACTIVE', payoutsEnabled: true, bankLast4: '1234' });
    const refreshBalance = jest.fn().mockResolvedValue(balance);
    const result = renderWallet({
      stripeAccount: { status: 'NOT_CONNECTED', chargesEnabled: false, payoutsEnabled: false },
      stripeStatus: 'success',
      refreshStripe,
      refreshBalance,
    });
    renderers.push(result.renderer);

    const clabeInput = result.renderer.root.findByProps({ testID: 'wallet-clabe-input' });
    ReactTestRenderer.act(() => {
      clabeInput.props.onChangeText('646180157012345676');
    });

    await ReactTestRenderer.act(async () => {
      await result.renderer.root.findByProps({ testID: 'wallet-link-bank' }).props.onPress();
    });

    expect(attachDriverBankAccount).toHaveBeenCalledWith(expect.objectContaining({
      clabe: '646180157012345676',
    }));
    expect(refreshStripe).toHaveBeenCalledWith(true);
    expect(result.renderer.root.findAllByProps({ testID: 'wallet-stripe-connect-embedded' })).toHaveLength(0);
    expect(result.renderer.root.findAllByProps({ testID: 'mock-connect-account-onboarding' })).toHaveLength(0);
  });

  it('keeps the backup card idle while CLABE linking is pending', async () => {
    let resolveLink!: (value: any) => void;
    const attachBankAccount = jest.fn(() => new Promise(resolve => { resolveLink = resolve; }));
    const result = renderWallet({
      stripeAccount: { status: 'NOT_CONNECTED', chargesEnabled: false, payoutsEnabled: false },
      backupMethod: { status: 'ACTIVE', brand: 'visa', last4: '4242' },
      attachBankAccount,
    });
    renderers.push(result.renderer);
    ReactTestRenderer.act(() => result.renderer.root.findByProps({ testID: 'wallet-clabe-input' }).props.onChangeText('000000001234567897'));
    let pending: Promise<void>;
    ReactTestRenderer.act(() => { pending = result.renderer.root.findByProps({ testID: 'wallet-link-bank' }).props.onPress(); });
    const backup = result.renderer.root.findByProps({ testID: 'wallet-backup-method' });
    expect(backup.props.accessibilityState.busy).toBe(false);
    expect(backup.findAllByType(ActivityIndicator)).toHaveLength(0);
    expect(result.renderer.root.findByProps({ testID: 'wallet-link-bank' }).findAllByType(ActivityIndicator).length).toBeGreaterThan(0);
    await ReactTestRenderer.act(async () => {
      resolveLink({ clabeLast4: '7897' });
      await pending;
    });
  });

  it('explains a rejected Mexican postal code without exposing Stripe technical text', async () => {
    const attachBankAccount = jest.fn().mockRejectedValue(Object.assign(
      new Error('No se pudieron enviar tus datos de verificación: Invalid MX postal code'),
      { code: 'STRIPE_VERIFICATION_FAILED' },
    ));
    const result = renderWallet({
      stripeAccount: { status: 'NOT_CONNECTED', chargesEnabled: false, payoutsEnabled: false },
      attachBankAccount,
    });
    renderers.push(result.renderer);

    ReactTestRenderer.act(() => result.renderer.root.findByProps({ testID: 'wallet-clabe-input' }).props.onChangeText('000000001234567897'));
    await ReactTestRenderer.act(async () => {
      await result.renderer.root.findByProps({ testID: 'wallet-link-bank' }).props.onPress();
    });

    const dialog = result.renderer.root.findAllByType(AppDialog).find(node => node.props.visible);
    expect(dialog?.props.title).toBe('Revisa tu domicilio');
    expect(dialog?.props.message).toContain('código postal con tu estado y ciudad');
    expect(dialog?.props.message).not.toContain('Invalid MX postal code');
  });

  it('identifies the reported RFC rejection instead of showing an English linking error', async () => {
    const attachBankAccount = jest.fn().mockRejectedValue(Object.assign(
      new Error('No se pudieron enviar tus datos de verificación: That ID number does not appear to be valid'),
      { code: 'STRIPE_VERIFICATION_FAILED', status: 503 },
    ));
    const result = renderWallet({
      stripeAccount: { status: 'NOT_CONNECTED', chargesEnabled: false, payoutsEnabled: false },
      attachBankAccount,
    });
    renderers.push(result.renderer);
    ReactTestRenderer.act(() => result.renderer.root.findByProps({ testID: 'wallet-clabe-input' }).props.onChangeText('000000001234567897'));
    await ReactTestRenderer.act(async () => { await result.renderer.root.findByProps({ testID: 'wallet-link-bank' }).props.onPress(); });
    const dialog = result.renderer.root.findAllByType(AppDialog).find(node => node.props.visible);
    expect(dialog?.props.title).toBe('Revisa tu RFC');
    expect(dialog?.props.message).toContain('13 caracteres');
    expect(dialog?.props.message).toContain('soporte');
    expect(dialog?.props.message).not.toContain('That ID');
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
    const actions = result.renderer.root.findAllByType(AppButton).find(node => node.props.testID === 'wallet-backup-consent-confirm')!;
    expect(actions.props.disabled).toBe(true);
    ReactTestRenderer.act(() => result.renderer.root.findByProps({ testID: 'wallet-backup-consent-checkbox' }).props.onPress());
    expect(actions.props.disabled).toBe(false);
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

  it('shows the masked destination account on a deposit row', () => {
    const result = renderWallet({
      activeTab: 'PAYOUTS',
      transactions: [{
        id: 'po_1',
        type: 'PAYOUT',
        status: 'COMPLETED',
        amount: -41608,
        net: -41608,
        fee: 0,
        description: 'Depósito semanal',
        createdAt: new Date().toISOString(),
        destinationLast4: '7897',
      }],
    });
    renderers.push(result.renderer);
    const text = result.renderer.root.findAllByType(Text).map(node => String(node.props.children));

    expect(text).toContain('Depositado a •••• 7897');
  });

  it('provides an explicit retry for a failed history', () => {
    const result = renderWallet({ historyStatus: 'error', historyError: 'Sin conexión' });
    renderers.push(result.renderer);

    const error = result.renderer.root.findByProps({ testID: 'wallet-history-error' });
    const retry = error.findAll(node => node.props.accessibilityLabel === 'Reintentar')[0];
    ReactTestRenderer.act(() => retry.props.onPress());

    expect(result.wallet.loadHistory).toHaveBeenCalledWith('TRIPS', 'ALL', true);
  });

  it('displays linked bank card and active status when bank account is configured, hiding raw input unless edit is clicked', () => {
    const result = renderWallet({
      stripeAccount: {
        status: 'RESTRICTED',
        chargesEnabled: false,
        payoutsEnabled: false,
        bankLast4: '7897',
        bankName: 'BBVA',
      },
      stripeStatus: 'success',
    });
    renderers.push(result.renderer);

    // Shows change button
    const changeBtn = result.renderer.root.findByProps({ testID: 'wallet-change-bank' });
    expect(changeBtn).toBeTruthy();

    // Raw CLABE input is NOT displayed initially
    expect(result.renderer.root.findAllByProps({ testID: 'wallet-clabe-input' })).toHaveLength(0);

    // Clicking "Cambiar" opens the input field and cancel button
    ReactTestRenderer.act(() => {
      changeBtn.props.onPress();
    });

    expect(result.renderer.root.findByProps({ testID: 'wallet-clabe-input' })).toBeTruthy();
    const cancelBtn = result.renderer.root.findByProps({ testID: 'wallet-cancel-change-bank' });
    expect(cancelBtn).toBeTruthy();

    // Canceling hides the input field again
    ReactTestRenderer.act(() => {
      cancelBtn.props.onPress();
    });
    expect(result.renderer.root.findAllByProps({ testID: 'wallet-clabe-input' })).toHaveLength(0);
  });
});
