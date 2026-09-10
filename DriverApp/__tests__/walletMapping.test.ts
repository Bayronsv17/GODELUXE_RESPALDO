import { resolveWalletPaymentMethod, toTripTransaction } from '../src/hooks/useWalletData';

const baseOrder = {
  id: 'order-1',
  type: 'Go Select',
  status: 'COMPLETED' as const,
  userId: 'passenger-1',
  originLatitude: 21.5,
  originLongitude: -104.9,
  destLatitude: 21.6,
  destLongitude: -104.8,
  fareTotal: 142,
  createdAt: '2026-06-21T21:16:00.000Z',
};

describe('wallet read-only mapping', () => {
  it.each(['AUTHORIZED', 'PENDING_CAPTURE', 'CAPTURED', 'SUCCEEDED'])(
    'classifies %s as card',
    paymentStatus => {
      expect(resolveWalletPaymentMethod({ paymentStatus })).toBe('CARD');
    },
  );

  it('classifies an explicit cash provider as cash', () => {
    expect(resolveWalletPaymentMethod({
      paymentProvider: 'CASH',
      paymentStatus: 'REQUIRES_PAYMENT_METHOD',
    })).toBe('CASH');
  });

  it.each(['REQUIRES_PAYMENT_METHOD', 'PAYMENT_PENDING', 'NO_PAYMENT_INTENT', undefined])(
    'keeps unresolved status %s pending',
    paymentStatus => {
      expect(resolveWalletPaymentMethod({ paymentStatus })).toBe('PENDING');
    },
  );

  it('does not credit an authorized card trip before capture', () => {
    expect(toTripTransaction({ ...baseOrder, paymentStatus: 'AUTHORIZED' })).toMatchObject({
      paymentMethod: 'CARD',
      status: 'PENDING',
    });
  });

  it('uses canonical ledger amounts after capture', () => {
    expect(toTripTransaction({
      ...baseOrder,
      paymentProvider: 'STRIPE',
      paymentStatus: 'CAPTURED',
      paymentIntentId: 'pi_order_1',
      amountCapturedCents: 14200,
      platformFeeAmountCents: 1704,
      providerEarningsAmountCents: 12496,
    })).toMatchObject({
      paymentMethod: 'CARD', status: 'COMPLETED', amount: 14200, fee: 1704, net: 12496,
    });
  });

  it('keeps SUCCEEDED and incomplete captured data pending without estimating money', () => {
    for (const candidate of [
      { paymentProvider: 'STRIPE', paymentStatus: 'SUCCEEDED', paymentIntentId: 'pi_1', amountCapturedCents: 14200, platformFeeAmountCents: 1704, providerEarningsAmountCents: 12496 },
      { paymentProvider: 'STRIPE', paymentStatus: 'CAPTURED', paymentIntentId: 'pi_1' },
    ]) {
      expect(toTripTransaction({ ...baseOrder, ...candidate })).toMatchObject({
        paymentMethod: 'CARD', status: 'PENDING', amount: 0, fee: 0, net: 0,
      });
    }
  });
});
