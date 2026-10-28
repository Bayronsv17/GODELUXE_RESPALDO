import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useWalletData } from '../src/hooks/useWalletData';
import {
  createDriverConnectSession,
  confirmDriverBackupSetupIntent,
  DriverApiError,
  getDriverWallet,
  submitSavedDriverIdentityDocument,
  listDriverPayouts,
  listDriverTripHistory,
} from '../src/services/driverApiService';
import i18n from '../src/i18n';
import { clearWalletCacheSnapshot } from '../src/store/useWalletStore';

jest.mock('../src/services/driverApiService', () => ({
  ...jest.requireActual('../src/services/driverApiService'),
  getDriverWallet: jest.fn(),
  listDriverPayouts: jest.fn(),
  listDriverTripHistory: jest.fn(),
  createDriverConnectSession: jest.fn(),
  confirmDriverBackupSetupIntent: jest.fn(),
  submitSavedDriverIdentityDocument: jest.fn(),
}));

function Harness({
  onValue,
  onPayoutEvent,
}: {
  onValue: (value: ReturnType<typeof useWalletData>) => void;
  onPayoutEvent?: (payout: unknown) => void;
}) {
  const value = useWalletData({
    driverToken: 'driver-1',
    resolvedCarId: 'car-1',
    onPayoutEvent,
  });
  onValue(value);
  return null;
}

const flush = async () => {
  await ReactTestRenderer.act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
};

describe('useWalletData progressive loading', () => {
  let renderer: ReactTestRenderer.ReactTestRenderer | undefined;
  let latest!: ReturnType<typeof useWalletData>;

  beforeEach(async () => {
    await i18n.changeLanguage('es');
    await clearWalletCacheSnapshot('driver-1');
    await AsyncStorage.clear();
    jest.clearAllMocks();
    (getDriverWallet as jest.Mock).mockResolvedValue({
      availableCents: 0,
      pendingCents: 0,
      cashCommissionDueCents: 0,
      currency: 'MXN',
      isBlocked: false,
      account: {
        status: 'ACTIVE',
        accountId: 'acct_1',
        chargesEnabled: true,
        payoutsEnabled: true,
      },
    });
    (listDriverTripHistory as jest.Mock).mockResolvedValue({ items: [], nextToken: null });
    (listDriverPayouts as jest.Mock).mockResolvedValue({ items: [], nextToken: null });
    (submitSavedDriverIdentityDocument as jest.Mock).mockResolvedValue({ status: 'NOT_REQUIRED', submitted: false });
  });

  afterEach(() => {
    if (renderer) ReactTestRenderer.act(() => renderer?.unmount());
  });

  it('checks the saved INE after loading a wallet with a linked bank', async () => {
    jest.mocked(getDriverWallet).mockResolvedValue({
      availableCents: 0, pendingCents: 0, cashCommissionDueCents: 0,
      currency: 'MXN', isBlocked: false,
      account: { status: 'RESTRICTED', accountId: 'acct_1', chargesEnabled: true, payoutsEnabled: false, bankLast4: '7897' },
    });
    ReactTestRenderer.act(() => {
      renderer = ReactTestRenderer.create(<Harness onValue={value => { latest = value; }} />);
    });
    await flush();
    await flush();
    expect(submitSavedDriverIdentityDocument).toHaveBeenCalledTimes(1);
  });

  it('keeps the confirmed masked card when the following wallet refresh fails', async () => {
    ReactTestRenderer.act(() => {
      renderer = ReactTestRenderer.create(<Harness onValue={value => { latest = value; }} />);
    });
    await flush();
    const backupMethod = { status: 'ACTIVE' as const, brand: 'visa', last4: '4242' };
    jest.mocked(confirmDriverBackupSetupIntent).mockResolvedValueOnce({ backupMethod });
    jest.mocked(getDriverWallet).mockRejectedValueOnce(new Error('Wallet unavailable'));
    await ReactTestRenderer.act(async () => { await latest.confirmBackupMethodSetupIntent('seti_backup'); });
    expect(confirmDriverBackupSetupIntent).toHaveBeenCalledWith({
      setupIntentId: 'seti_backup', idempotencyKey: 'backup-setup-confirm:driver-1:seti_backup',
    });
    expect(latest.backupMethod).toEqual(backupMethod);
    expect(latest.balanceStatus).toBe('error');
  });

  it('loads trips first and prefetches payout history before its tab opens', async () => {
    ReactTestRenderer.act(() => {
      renderer = ReactTestRenderer.create(<Harness onValue={value => { latest = value; }} />);
    });
    await flush();
    await flush();

    expect(getDriverWallet).toHaveBeenCalledTimes(1);
    expect(listDriverTripHistory).toHaveBeenCalledTimes(1);
    expect(listDriverTripHistory).toHaveBeenCalledWith(
      expect.objectContaining({ fromDate: undefined }),
    );
    expect(listDriverPayouts).toHaveBeenCalledTimes(1);

    ReactTestRenderer.act(() => latest.setActiveTab('PAYOUTS'));
    await flush();

    expect(listDriverPayouts).toHaveBeenCalledTimes(1);
    expect(latest.activeTab).toBe('PAYOUTS');
  });

  it('turns backend Stripe configuration details into an operational driver message', async () => {
    (createDriverConnectSession as jest.Mock).mockRejectedValue({
      code: 'STRIPE_NOT_CONFIGURED',
      message: 'Stripe Connect onboarding is not configured',
    });
    ReactTestRenderer.act(() => {
      renderer = ReactTestRenderer.create(<Harness onValue={value => { latest = value; }} />);
    });
    await flush();

    await expect(latest.startStripeOnboarding()).rejects.toThrow(
      'Los depósitos bancarios no están disponibles temporalmente.',
    );
  });

  it('explains when Stripe has not completed the Connect platform profile', async () => {
    (createDriverConnectSession as jest.Mock).mockRejectedValue(new DriverApiError(
      'Stripe did not create the connected account',
      {
        code: 'STRIPE_ACCOUNT_CREATION_FAILED',
        status: 503,
        details: { stripeCode: 'connect_profile_not_submitted' },
      },
    ));
    ReactTestRenderer.act(() => {
      renderer = ReactTestRenderer.create(<Harness onValue={value => { latest = value; }} />);
    });
    await flush();

    await expect(latest.startStripeOnboarding()).rejects.toThrow(
      'Stripe todavía no habilita esta plataforma de GO DELUXE',
    );
  });

  it('rejects an explicit Stripe refresh instead of returning stale account data', async () => {
    ReactTestRenderer.act(() => {
      renderer = ReactTestRenderer.create(<Harness onValue={value => { latest = value; }} />);
    });
    await flush();
    (getDriverWallet as jest.Mock).mockRejectedValueOnce(new Error('Stripe unavailable'));

    await ReactTestRenderer.act(async () => {
      await expect(latest.refreshStripe(true)).rejects.toThrow(
        'Tu información fue enviada, pero no pudimos cargar el estado más reciente de Stripe.',
      );
    });
    expect(latest.stripeError).toContain('Vuelve a intentarlo');
    expect(latest.stripeError).not.toContain('Stripe unavailable');
  });

  it('notifies only when a previously loaded payout reaches a terminal state', async () => {
    const onPayoutEvent = jest.fn();
    (listDriverPayouts as jest.Mock)
      .mockResolvedValueOnce({
        items: [{ id: 'po_1', amountCents: 8800, currency: 'MXN', status: 'IN_TRANSIT', scheduledAt: '2026-09-07T15:00:00.000Z' }],
        nextToken: null,
      })
      .mockResolvedValueOnce({
        items: [{ id: 'po_1', amountCents: 8800, currency: 'MXN', status: 'PAID', scheduledAt: '2026-09-07T15:00:00.000Z', paidAt: '2026-09-08T15:00:00.000Z' }],
        nextToken: null,
      });
    ReactTestRenderer.act(() => {
      renderer = ReactTestRenderer.create(<Harness onValue={value => { latest = value; }} onPayoutEvent={onPayoutEvent} />);
    });
    await flush();
    ReactTestRenderer.act(() => latest.setActiveTab('PAYOUTS'));
    await flush();
    expect(onPayoutEvent).not.toHaveBeenCalled();
    expect(latest.transactions[0].amount).toBe(-8800);

    await ReactTestRenderer.act(async () => {
      await latest.loadHistory('PAYOUTS', 'ALL', true);
    });
    expect(onPayoutEvent).toHaveBeenCalledWith(expect.objectContaining({ id: 'po_1', status: 'PAID' }));
  });
});
