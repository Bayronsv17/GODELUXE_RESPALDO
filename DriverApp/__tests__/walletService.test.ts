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
    expect(tx.fee).toBe(1704);
    expect(tx.net).toBe(12496);
  });

  it.each(['AUTHORIZED', 'PENDING_CAPTURE', 'SUCCEEDED'])(
    'marks paymentStatus %s as card even before paymentIntentId is visible',
    paymentStatus => {
      expect(resolveWalletPaymentMethod({ paymentStatus })).toBe('CARD');
    },
  );

  it('marks provider CASH as cash even when paymentStatus is generic', () => {
    expect(resolveWalletPaymentMethod({
      paymentProvider: 'CASH',
      paymentStatus: 'REQUIRES_PAYMENT_METHOD',
    })).toBe('CASH');
  });

  it('marks paymentStatus CAPTURED without paymentIntentId as card-like', () => {
    expect(resolveWalletPaymentMethod({ paymentStatus: 'CAPTURED' })).toBe('CARD');
  });

  it('marks provider STRIPE with paymentStatus CAPTURED as card', () => {
    expect(resolveWalletPaymentMethod({
      paymentProvider: 'STRIPE',
      paymentStatus: 'CAPTURED',
    })).toBe('CARD');
  });

  it.each(['REQUIRES_PAYMENT_METHOD', 'PAYMENT_PENDING', 'NO_PAYMENT_INTENT'])(
    'keeps unresolved %s trips pending instead of cash',
    paymentStatus => {
      expect(resolveWalletPaymentMethod({ status: 'COMPLETED', paymentStatus })).toBe('PENDING');
    },
  );

  it('keeps NO_PAYMENT_INTENT pending before the trip is completed', () => {
    const tx = orderToWalletTransaction({
      ...baseOrder,
      status: 'IN_PROGRESS',
      paymentStatus: 'NO_PAYMENT_INTENT',
    });

    expect(tx.paymentMethod).toBe('PENDING');
  });

  it.each(['CASH', 'CASH_CAPTURED'])('marks explicit %s status as cash', paymentStatus => {
    const tx = orderToWalletTransaction({
      ...baseOrder,
      paymentStatus,
    });

    expect(tx.paymentMethod).toBe('CASH');
  });

  it('does not label an order with missing financial fields as cash', () => {
    const tx = orderToWalletTransaction(baseOrder);

    expect(tx.paymentMethod).toBe('PENDING');
  });
});
