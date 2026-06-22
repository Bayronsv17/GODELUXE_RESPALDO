jest.mock('@env', () => ({
  STRIPE_PAYMENTS_API_URL: '',
  STRIPE_PUBLISHABLE_KEY: '',
}), { virtual: true });

import { orderToWalletTransaction, resolveWalletPaymentMethod } from '../src/services/walletService';

const baseOrder = {
  id: 'order-1',
  fareTotal: 142,
  createdAt: '2026-06-21T21:16:00.000Z',
  originAddress: 'Origen',
  destAddress: 'Destino',
  status: 'COMPLETED',
};

describe('walletService payment method resolution', () => {
  it('marks an order with a paymentIntentId as card', () => {
    const tx = orderToWalletTransaction({
      ...baseOrder,
      paymentIntentId: 'pi_test_123',
    });

    expect(tx.paymentMethod).toBe('CARD');
    expect(tx.amount).toBe(14200);
    expect(tx.fee).toBe(2840);
    expect(tx.net).toBe(11360);
  });

  it.each(['AUTHORIZED', 'PENDING_CAPTURE', 'CAPTURED', 'SUCCEEDED'])(
    'marks paymentStatus %s as card even before paymentIntentId is visible',
    paymentStatus => {
      expect(resolveWalletPaymentMethod({ paymentStatus })).toBe('CARD');
    },
  );

  it('marks NO_PAYMENT_INTENT as cash', () => {
    const tx = orderToWalletTransaction({
      ...baseOrder,
      paymentStatus: 'NO_PAYMENT_INTENT',
    });

    expect(tx.paymentMethod).toBe('CASH');
  });

  it('does not label an order with missing financial fields as cash', () => {
    const tx = orderToWalletTransaction(baseOrder);

    expect(tx.paymentMethod).toBe('PENDING');
  });
});
