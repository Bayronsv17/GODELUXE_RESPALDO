jest.mock('../src/services/amplifyDataService', () => ({
  createOrder: jest.fn(),
  subscribeToOrder: jest.fn(),
  getCarById: jest.fn(),
  getOrderById: jest.fn(),
  getOrderStatusById: jest.fn(),
  getProviderByUserId: jest.fn(),
  updateOrderStatus: jest.fn(),
  updateOrderFinancialState: jest.fn(),
}));

jest.mock('../src/services/tripService', () => ({
  createTrip: jest.fn(),
}));

jest.mock('../src/services/tripLinkStore', () => ({
  linkOrderToTrip: jest.fn(),
}));

jest.mock('../src/services/financialLedgerService', () => ({
  initializeOrderFinancialState: jest.fn(),
  markOrderFinancialCanceled: jest.fn(),
}));

jest.mock('../src/services/paymentIntentService', () => {
  class MockPaymentServiceError extends Error {
    constructor(message, code) {
      super(message);
      this.name = 'PaymentServiceError';
      this.code = code ?? null;
    }
  }
  return {
    createPaymentIntent: jest.fn(),
    cancelPaymentIntent: jest.fn(),
    expireSearchPayment: jest.fn(),
    PaymentServiceError: MockPaymentServiceError,
  };
});

jest.mock('../src/services/stripeCustomerStore', () => ({
  getStoredStripeCustomerId: jest.fn(),
  setStoredStripeCustomerId: jest.fn(),
  clearStoredStripeCustomerId: jest.fn(),
}));

import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { useDriverSearch, type SearchParams, type UseDriverSearchResult } from '../src/hooks/useDriverSearch';
import {
  createOrder,
  subscribeToOrder,
  getOrderById,
  getOrderStatusById,
  updateOrderStatus,
} from '../src/services/amplifyDataService';
import { createTrip } from '../src/services/tripService';
import { createPaymentIntent, expireSearchPayment, cancelPaymentIntent } from '../src/services/paymentIntentService';

const mockedCreateOrder = jest.mocked(createOrder);
const mockedSubscribeToOrder = jest.mocked(subscribeToOrder);
const mockedGetOrderById = jest.mocked(getOrderById);
const mockedGetOrderStatusById = jest.mocked(getOrderStatusById);
const mockedUpdateOrderStatus = jest.mocked(updateOrderStatus);
const mockedCreateTrip = jest.mocked(createTrip);
const mockedCreatePaymentIntent = jest.mocked(createPaymentIntent);
const mockedExpireSearchPayment = jest.mocked(expireSearchPayment);

const params: SearchParams = {
  userId: 'user-1',
  originLatitude: 21.5,
  originLongitude: -104.89,
  destLatitude: 21.51,
  destLongitude: -104.88,
  originAddress: 'Origen demo',
  destAddress: 'Destino demo',
  distanceKm: 3.2,
  price: 120,
  serviceType: 'Go Lite',
  passengerUsername: 'passenger-1',
  preferences: [],
};

interface HarnessState {
  isReleasePending: boolean;
  startSearch: (searchParams: SearchParams) => Promise<void>;
  cancelSearch: UseDriverSearchResult['cancelSearch'];
  status: string;
  error: string | null;
}

const harnessState: HarnessState = {
  isReleasePending: false,
  startSearch: async () => {},
  cancelSearch: async () => ({ success: false, holdReleaseStatus: 'not_applicable' }),
  status: 'idle',
  error: null,
};

const HookHarness = () => {
  const result = useDriverSearch();

  harnessState.startSearch = result.startSearch;
  harnessState.cancelSearch = result.cancelSearch;
  harnessState.status = result.status;
  harnessState.error = result.error;
  harnessState.isReleasePending = result.isReleasePending;

  return null;
};

const flushMicrotasks = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

describe('useDriverSearch', () => {
  let renderer: ReactTestRenderer | null = null;

  beforeEach(() => {
    jest.useFakeTimers();
    mockedCreateTrip.mockResolvedValue({ tripId: 'trip-1' });
    mockedCreatePaymentIntent.mockResolvedValue({
      paymentIntentId: 'pi_test_123',
      clientSecret: 'pi_test_123_secret',
      status: 'requires_capture',
    });
    mockedExpireSearchPayment.mockReset();
    mockedExpireSearchPayment.mockResolvedValue({ orderId: 'order-1', outcome: 'no_payment' });
    mockedCreateOrder.mockResolvedValue({
      id: 'order-1',
      userId: 'user-1',
      type: 'Go Lite',
      fareTotal: 120,
      passengerUsername: 'passenger-1',
      preferences: [],
      originAddress: 'Origen demo',
      destAddress: 'Destino demo',
      originLatitude: 21.5,
      originLongitude: -104.89,
      destLatitude: 21.51,
      destLongitude: -104.88,
      status: 'PENDING',
      carId: null,
      createdAt: '2026-05-16T00:00:00.000Z',
      updatedAt: '2026-05-16T00:00:00.000Z',
      providerRating: null,
      providerComment: null,
      providerReviewedAt: null,
    });
    mockedSubscribeToOrder.mockReturnValue({ unsubscribe: jest.fn() });
    mockedGetOrderById.mockResolvedValue(null);
    mockedGetOrderStatusById.mockResolvedValue(null as never);
    mockedUpdateOrderStatus.mockResolvedValue(null as never);
  });

  afterEach(() => {
    if (renderer) {
      act(() => {
        renderer?.unmount();
      });
      renderer = null;
    }

    jest.clearAllMocks();
    jest.useRealTimers();
  });

  it('closes the expired search through the server before clearing its identifiers', async () => {
    await act(async () => {
      renderer = create(<HookHarness />);
      await flushMicrotasks();
    });

    await act(async () => {
      void harnessState.startSearch(params);
      await flushMicrotasks();
    });

    await act(async () => {
      jest.advanceTimersByTime(90_000);
      await flushMicrotasks();
    });

    expect(harnessState.status).toBe('error');
    expect(harnessState.error).toContain('No encontramos conductor');
    expect(mockedExpireSearchPayment).toHaveBeenCalledWith({ orderId: 'order-1', paymentIntentId: undefined });
    expect(mockedUpdateOrderStatus).not.toHaveBeenCalled();
  });

  it('releases a card hold at the search deadline through the atomic server operation', async () => {
    mockedExpireSearchPayment.mockResolvedValue({ orderId: 'order-1', outcome: 'released' });
    await act(async () => { renderer = create(<HookHarness />); });
    await act(async () => { await harnessState.startSearch({ ...params, paymentProvider: 'STRIPE', paymentMethodId: 'pm_123' }); });
    await act(async () => { jest.advanceTimersByTime(90_000); await flushMicrotasks(); });
    expect(mockedExpireSearchPayment).toHaveBeenCalledWith({ orderId: 'order-1', paymentIntentId: 'pi_test_123' });
    expect(harnessState.error).toContain('La retención fue liberada');
    expect(cancelPaymentIntent).not.toHaveBeenCalled();
  });

  it('keeps the payment link and retries after a failed release without authorizing again', async () => {
    mockedExpireSearchPayment.mockRejectedValueOnce(new Error('connection lost'));
    mockedExpireSearchPayment.mockResolvedValue({ orderId: 'order-1', outcome: 'released' });
    await act(async () => { renderer = create(<HookHarness />); });
    await act(async () => { await harnessState.startSearch({ ...params, paymentProvider: 'STRIPE', paymentMethodId: 'pm_123' }); });
    await act(async () => { jest.advanceTimersByTime(90_000); await flushMicrotasks(); });
    expect(harnessState.error).toContain('reintentaremos automáticamente');
    expect(harnessState.isReleasePending).toBe(true);
    expect(harnessState.error).not.toContain('fue liberada');
    await act(async () => { jest.advanceTimersByTime(5000); await flushMicrotasks(); });
    expect(mockedExpireSearchPayment).toHaveBeenCalledTimes(2);
    expect(mockedExpireSearchPayment).toHaveBeenLastCalledWith({ orderId: 'order-1', paymentIntentId: 'pi_test_123' });
    expect(mockedCreatePaymentIntent).toHaveBeenCalledTimes(1);
    expect(harnessState.error).toContain('fue liberada');
    expect(harnessState.isReleasePending).toBe(false);
  });

  it('does not cancel or release a search when the server confirms a concurrent assignment', async () => {
    mockedExpireSearchPayment.mockResolvedValue({ orderId: 'order-1', outcome: 'assigned', orderStatus: 'ACCEPTED' });
    await act(async () => { renderer = create(<HookHarness />); });
    await act(async () => { await harnessState.startSearch(params); });
    await act(async () => { jest.advanceTimersByTime(90_000); await flushMicrotasks(); });
    expect(harnessState.status).toBe('searching');
    expect(harnessState.error).toBeNull();
    expect(mockedUpdateOrderStatus).not.toHaveBeenCalled();
    expect(cancelPaymentIntent).not.toHaveBeenCalled();
  });

  it('waits for the authoritative deadline if the server says the search is not due', async () => {
    mockedExpireSearchPayment.mockResolvedValueOnce({ orderId: 'order-1', outcome: 'not_due', retryAfterMs: 2000 });
    await act(async () => { renderer = create(<HookHarness />); });
    await act(async () => { await harnessState.startSearch(params); });
    await act(async () => { jest.advanceTimersByTime(90_000); await flushMicrotasks(); });
    expect(harnessState.status).toBe('searching');
    await act(async () => { jest.advanceTimersByTime(2000); await flushMicrotasks(); });
    expect(mockedExpireSearchPayment).toHaveBeenCalledTimes(2);
    expect(harnessState.status).toBe('error');
  });

  it('manual cancellation after an uncertain timeout retries the same expiry operation', async () => {
    mockedExpireSearchPayment.mockRejectedValueOnce(new Error('response lost'));
    mockedExpireSearchPayment.mockResolvedValue({ orderId: 'order-1', outcome: 'released' });
    await act(async () => { renderer = create(<HookHarness />); });
    await act(async () => { await harnessState.startSearch({ ...params, paymentProvider: 'STRIPE', paymentMethodId: 'pm_123' }); });
    await act(async () => { jest.advanceTimersByTime(90_000); await flushMicrotasks(); });
    await act(async () => { await harnessState.cancelSearch(); });
    expect(mockedExpireSearchPayment).toHaveBeenCalledTimes(2);
    expect(mockedUpdateOrderStatus).not.toHaveBeenCalled();
    expect(harnessState.error).toContain('fue liberada');
  });

  it('still cancels the order when the passenger cancels manually', async () => {
    await act(async () => {
      renderer = create(<HookHarness />);
      await flushMicrotasks();
    });

    await act(async () => {
      void harnessState.startSearch(params);
      await flushMicrotasks();
    });

    await act(async () => {
      await harnessState.cancelSearch();
      await flushMicrotasks();
    });

    expect(mockedUpdateOrderStatus).toHaveBeenCalledWith('order-1', 'CANCELLED');
    expect(harnessState.status).toBe('idle');
  });

  it('cancels the order when Stripe authorization fails', async () => {
    mockedCreatePaymentIntent.mockRejectedValueOnce(new Error('insufficient funds'));

    await act(async () => {
      renderer = create(<HookHarness />);
      await flushMicrotasks();
    });

    await act(async () => {
      void harnessState.startSearch({
        ...params,
        paymentProvider: 'STRIPE',
        paymentMethodId: 'pm_123',
      });
      await flushMicrotasks();
      await flushMicrotasks();
    });

    expect(mockedUpdateOrderStatus).toHaveBeenCalledWith('order-1', 'CANCELLED');
    expect(harnessState.status).toBe('error');
    expect(harnessState.error).toContain('No se pudo autorizar el pago con Stripe');
  });

  it('bloquea el viaje si el PI no queda en requires_capture (ej. requires_payment_method)', async () => {
    mockedCreatePaymentIntent.mockResolvedValueOnce({
      paymentIntentId: 'pi_test_123',
      clientSecret: 'pi_test_123_secret',
      status: 'requires_payment_method',
    });

    await act(async () => {
      renderer = create(<HookHarness />);
      await flushMicrotasks();
    });

    await act(async () => {
      void harnessState.startSearch({
        ...params,
        paymentProvider: 'STRIPE',
        paymentMethodId: 'pm_123',
      });
      await flushMicrotasks();
      await flushMicrotasks();
    });

    expect(mockedUpdateOrderStatus).toHaveBeenCalledWith('order-1', 'CANCELLED');
    expect(harnessState.status).toBe('error');
    expect(harnessState.error).toContain('Selecciona otro método de pago o usa efectivo');
  });

  it('bloquea el viaje si la tarjeta requiere 3DS (requires_action)', async () => {
    mockedCreatePaymentIntent.mockResolvedValueOnce({
      paymentIntentId: 'pi_test_123',
      clientSecret: 'pi_test_123_secret',
      status: 'requires_action',
    });

    await act(async () => {
      renderer = create(<HookHarness />);
      await flushMicrotasks();
    });

    await act(async () => {
      void harnessState.startSearch({
        ...params,
        paymentProvider: 'STRIPE',
        paymentMethodId: 'pm_123',
      });
      await flushMicrotasks();
      await flushMicrotasks();
    });

    expect(mockedUpdateOrderStatus).toHaveBeenCalledWith('order-1', 'CANCELLED');
    expect(harnessState.status).toBe('error');
    expect(harnessState.error).toMatch(/3DS|autenticación/i);
  });

  it('muestra mensaje CVV dinámico con STRIPE_INCORRECT_CVC y bloquea', async () => {
    const { PaymentServiceError } = require('../src/services/paymentIntentService');
    mockedCreatePaymentIntent.mockRejectedValueOnce(
      new PaymentServiceError('CVV incorrecto o dinámico vencido', 'STRIPE_INCORRECT_CVC'),
    );

    await act(async () => {
      renderer = create(<HookHarness />);
      await flushMicrotasks();
    });

    await act(async () => {
      void harnessState.startSearch({
        ...params,
        paymentProvider: 'STRIPE',
        paymentMethodId: 'pm_123',
      });
      await flushMicrotasks();
      await flushMicrotasks();
    });

    expect(mockedUpdateOrderStatus).toHaveBeenCalledWith('order-1', 'CANCELLED');
    expect(harnessState.status).toBe('error');
    expect(harnessState.error).toMatch(/CVV dinámico/i);
  });

  it('muestra mensaje auth con STRIPE_AUTHENTICATION_REQUIRED y bloquea', async () => {
    const { PaymentServiceError } = require('../src/services/paymentIntentService');
    mockedCreatePaymentIntent.mockRejectedValueOnce(
      new PaymentServiceError('requiere autenticación', 'STRIPE_AUTHENTICATION_REQUIRED'),
    );

    await act(async () => {
      renderer = create(<HookHarness />);
      await flushMicrotasks();
    });

    await act(async () => {
      void harnessState.startSearch({
        ...params,
        paymentProvider: 'STRIPE',
        paymentMethodId: 'pm_123',
      });
      await flushMicrotasks();
      await flushMicrotasks();
    });

    expect(mockedUpdateOrderStatus).toHaveBeenCalledWith('order-1', 'CANCELLED');
    expect(harnessState.status).toBe('error');
    expect(harnessState.error).toMatch(/autenticación|CVV dinámico/i);
  });

  it('clears stored customer on STRIPE_RESOURCE_MISSING', async () => {
    const { PaymentServiceError } = require('../src/services/paymentIntentService');
    const { clearStoredStripeCustomerId } = require('../src/services/stripeCustomerStore');
    mockedCreatePaymentIntent.mockRejectedValueOnce(
      new PaymentServiceError('Payment method or customer no longer exists', 'STRIPE_RESOURCE_MISSING'),
    );
    mockedCreatePaymentIntent.mockClear();

    await act(async () => {
      renderer = create(<HookHarness />);
      await flushMicrotasks();
    });

    await act(async () => {
      await harnessState.startSearch({
        ...params,
        paymentProvider: 'STRIPE',
        paymentMethodId: 'pm_123',
      });
    });

    expect(mockedCreatePaymentIntent).toHaveBeenCalledWith(
      expect.objectContaining({ paymentMethodId: 'pm_123' }),
    );
    expect(clearStoredStripeCustomerId).toHaveBeenCalledWith('user-1');
  });

  it('usa el precio autoritativo del servidor para la Order y el monto autorizado', async () => {
    mockedCreateTrip.mockResolvedValueOnce({
      tripId: '90e773f2-24f7-4825-8ce6-f1e979cdf5df',
      status: 'searching',
      createdAt: '2026-05-16T00:00:00.000Z',
      price: 45.34,
    });

    await act(async () => {
      renderer = create(<HookHarness />);
      await flushMicrotasks();
    });

    await act(async () => {
      await harnessState.startSearch({
        ...params,
        price: 30,
        paymentProvider: 'STRIPE',
        paymentMethodId: 'pm_123',
      });
    });

    expect(mockedCreateOrder).toHaveBeenCalledWith(
      expect.objectContaining({ fareTotal: 45.34 }),
    );
    expect(mockedCreatePaymentIntent).toHaveBeenCalledWith(
      expect.objectContaining({ amountCents: 4534 }),
    );
  });

  it('aplica el piso tarifario 38 cuando la Trip API no responde', async () => {
    mockedCreateTrip.mockRejectedValueOnce(new Error('Trip API no disponible'));

    await act(async () => {
      renderer = create(<HookHarness />);
      await flushMicrotasks();
    });

    await act(async () => {
      await harnessState.startSearch({
        ...params,
        price: 20,
        paymentProvider: 'STRIPE',
        paymentMethodId: 'pm_123',
      });
    });

    expect(mockedCreateOrder).toHaveBeenCalledWith(
      expect.objectContaining({ fareTotal: 38 }),
    );
    expect(mockedCreatePaymentIntent).toHaveBeenCalledWith(
      expect.objectContaining({ amountCents: 3800 }),
    );
  });
});
