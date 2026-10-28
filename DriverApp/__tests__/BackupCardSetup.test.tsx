jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 24, bottom: 20 }) }));
import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { Linking } from 'react-native';
import { handleURLCallback, initPaymentSheet, presentPaymentSheet, retrieveSetupIntent } from '@stripe/stripe-react-native';
import BackupCardSetup, { type BackupCardSetupProps } from '../src/components/stripe/BackupCardSetup';

jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (_key: string, fallback: string) => fallback }) }));

const setup = { setupIntentId: 'seti_test_backup', clientSecret: 'seti_test_backup_secret_123', customerId: 'cus_driver' };
const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
};

describe('native backup card setup', () => {
  let renderer: ReactTestRenderer.ReactTestRenderer;
  let props: BackupCardSetupProps;
  let onUrl: (event: { url: string }) => void;
  let removeUrl: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(initPaymentSheet).mockResolvedValue({});
    jest.mocked(presentPaymentSheet).mockResolvedValue({});
    jest.mocked(retrieveSetupIntent).mockResolvedValue({ setupIntent: { id: setup.setupIntentId, status: 'Succeeded' } } as any);
    removeUrl = jest.fn();
    jest.spyOn(Linking, 'addEventListener').mockImplementation((_event, callback) => {
      onUrl = callback;
      return { remove: removeUrl };
    });
    props = {
      visible: true, publishableKey: 'pk_test_backup', primaryButtonLabel: 'Save securely',
      createSetupIntent: jest.fn().mockResolvedValue(setup),
      confirmSetupIntent: jest.fn().mockResolvedValue({}),
      onComplete: jest.fn(), onCancel: jest.fn(), onError: jest.fn(),
    };
  });

  afterEach(() => {
    act(() => renderer?.unmount());
    jest.restoreAllMocks();
  });

  const render = async () => {
    await act(async () => { renderer = ReactTestRenderer.create(<BackupCardSetup {...props} />); });
  };

  it('confirms only the original ID after native setup succeeds', async () => {
    await render();
    expect(initPaymentSheet).toHaveBeenCalledWith(expect.objectContaining({
      setupIntentClientSecret: setup.clientSecret,
      returnURL: 'godeluxe://wallet/backup/stripe-return',
      allowsDelayedPaymentMethods: false,
    }));
    expect(props.confirmSetupIntent).toHaveBeenCalledWith(setup.setupIntentId);
    expect(props.onComplete).toHaveBeenCalledTimes(1);
  });

  it.each([{ didCancel: true }, { error: { code: 'Canceled', message: 'Canceled' } }])('does not confirm when the native sheet is canceled: %j', async result => {
    jest.mocked(presentPaymentSheet).mockResolvedValueOnce(result as any);
    await render();
    expect(props.onCancel).toHaveBeenCalledTimes(1);
    expect(retrieveSetupIntent).not.toHaveBeenCalled();
    expect(props.confirmSetupIntent).not.toHaveBeenCalled();
    expect(props.onError).not.toHaveBeenCalled();
  });

  it('rejects mismatched credentials before opening a card form', async () => {
    jest.mocked(props.createSetupIntent).mockResolvedValueOnce({ ...setup, clientSecret: 'seti_other_secret_123' });
    await render();
    expect(initPaymentSheet).not.toHaveBeenCalled();
    expect(props.onError).toHaveBeenCalledTimes(1);
  });

  it.each([
    { id: 'seti_other', status: 'Succeeded' },
    { id: setup.setupIntentId, status: 'Processing' },
    { id: setup.clientSecret, status: 'Succeeded' },
  ])('does not confirm invalid Stripe evidence: %j', async evidence => {
    jest.mocked(retrieveSetupIntent).mockResolvedValueOnce({ setupIntent: evidence } as any);
    await render();
    expect(props.confirmSetupIntent).not.toHaveBeenCalled();
    expect(props.onComplete).not.toHaveBeenCalled();
    expect(props.onError).toHaveBeenCalledTimes(1);
  });

  it('keeps a confirmation indicator until the backend verifies registration', async () => {
    const pending = deferred<unknown>();
    jest.mocked(props.confirmSetupIntent).mockReturnValueOnce(pending.promise);
    await render();
    expect(renderer.root.findByProps({ testID: 'wallet-backup-setup-loading' })).toBeTruthy();
    expect(renderer.root.findAllByProps({ testID: 'wallet-backup-setup-cancel' })).toHaveLength(0);
    expect(props.onComplete).not.toHaveBeenCalled();
    await act(async () => { pending.resolve({}); });
    expect(props.onComplete).toHaveBeenCalledTimes(1);
  });

  it('does not report success or expose an SDK secret when confirmation fails', async () => {
    jest.mocked(props.confirmSetupIntent).mockRejectedValueOnce(new Error(`Request failed: ${setup.clientSecret}`));
    await render();
    expect(props.onComplete).not.toHaveBeenCalled();
    const error = jest.mocked(props.onError).mock.calls[0][0];
    expect(error.message).not.toContain(setup.clientSecret);
    expect(error.message).toBe('The backup card could not be confirmed.');
  });

  it('shows the native opening failure without exposing Stripe credentials or identifiers', async () => {
    jest.mocked(presentPaymentSheet).mockResolvedValueOnce({ error: {
      code: 'Failed', stripeErrorCode: 'resource_missing',
      message: `No such setup_intent: ${setup.clientSecret}`,
    } } as any);
    await render();
    const error = jest.mocked(props.onError).mock.calls[0][0];
    expect(error.message).toContain('Stripe could not open the card form.');
    expect(error).toMatchObject({ code: 'STRIPE_BACKUP_SETUP_FAILED', details: { stripeCode: 'resource_missing' } });
    expect(error.message).not.toContain('No such setup_intent');
    expect(error.message).not.toContain(setup.clientSecret);
    expect(error.message).not.toContain(setup.setupIntentId);
  });

  it('identifies a Stripe account mismatch without displaying the client secret', async () => {
    jest.mocked(presentPaymentSheet).mockResolvedValueOnce({ error: {
      code: 'Failed',
      message: `The client_secret provided does not match any associated SetupIntent on this account. ${setup.clientSecret}`,
    } } as any);
    await render();
    const error = jest.mocked(props.onError).mock.calls[0][0];
    expect(error.message).toContain('keys from different Stripe accounts');
    expect(error).toMatchObject({ code: 'STRIPE_BACKUP_ACCOUNT_MISMATCH' });
    expect(error.message).not.toContain(setup.clientSecret);
    expect(props.confirmSetupIntent).not.toHaveBeenCalled();
  });

  it('does not restart the sheet when wallet callbacks change during bank authentication', async () => {
    const pending = deferred<Awaited<ReturnType<typeof presentPaymentSheet>>>();
    jest.mocked(presentPaymentSheet).mockReturnValueOnce(pending.promise);
    await render();
    const nextCreate = jest.fn().mockResolvedValue(setup);
    const nextComplete = jest.fn();
    await act(async () => {
      renderer.update(<BackupCardSetup {...props} createSetupIntent={nextCreate} onComplete={nextComplete} />);
    });
    expect(presentPaymentSheet).toHaveBeenCalledTimes(1);
    expect(nextCreate).not.toHaveBeenCalled();
    await act(async () => { pending.resolve({}); });
    expect(nextComplete).toHaveBeenCalledTimes(1);
  });

  it('ignores a setup response received after cancellation', async () => {
    const pending = deferred<typeof setup>();
    jest.mocked(props.createSetupIntent).mockReturnValueOnce(pending.promise);
    await render();
    act(() => renderer.root.findByProps({ testID: 'wallet-backup-setup-cancel' }).props.onPress());
    await act(async () => { pending.resolve(setup); });
    expect(props.onCancel).toHaveBeenCalledTimes(1);
    expect(initPaymentSheet).not.toHaveBeenCalled();
    expect(props.confirmSetupIntent).not.toHaveBeenCalled();
  });

  it('forwards the bank return only to Stripe and removes its listener when closed', async () => {
    const pending = deferred<Awaited<ReturnType<typeof presentPaymentSheet>>>();
    jest.mocked(presentPaymentSheet).mockReturnValueOnce(pending.promise);
    await render();
    const url = `godeluxe://wallet/backup/stripe-return?setup_intent_client_secret=${setup.clientSecret}`;
    await act(async () => {
      onUrl({ url: 'godeluxe://wallet/success' });
      onUrl({ url: 'godeluxe://wallet/backup/stripe-return-fake' });
      onUrl({ url });
    });
    expect(handleURLCallback).toHaveBeenCalledTimes(1);
    expect(handleURLCallback).toHaveBeenCalledWith(url);
    await act(async () => { renderer.update(<BackupCardSetup {...props} visible={false} />); });
    expect(removeUrl).toHaveBeenCalledTimes(1);
    await act(async () => { pending.resolve({}); });
    expect(props.confirmSetupIntent).not.toHaveBeenCalled();
  });
});
