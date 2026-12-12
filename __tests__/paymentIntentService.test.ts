/**
 * @format
 *
 * Tests for listStripePaymentMethods error handling.
 * Verifies the contract: never throws, returns customerExists.
 */

jest.mock('@env', () => ({
  CREATE_PAYMENT_INTENT_URL: 'https://test-lambda-url.on.aws/',
}), { virtual: true });

jest.mock('../src/services/authService', () => ({
  getAuthBearerToken: jest.fn(),
  getAuthenticatedUser: jest.fn(),
}));

import { getAuthBearerToken } from '../src/services/authService';
import { listStripePaymentMethods, expireSearchPayment } from '../src/services/paymentIntentService';

const mockedGetAuthBearerToken = jest.mocked(getAuthBearerToken);

let originalFetch: typeof global.fetch;

beforeAll(() => {
  originalFetch = global.fetch;
});

afterEach(() => {
  global.fetch = originalFetch;
});

afterAll(() => {
  global.fetch = originalFetch;
});

describe('listStripePaymentMethods', () => {
  beforeEach(() => {
    mockedGetAuthBearerToken.mockReset().mockResolvedValue('test-bearer-token');
  });

  test('sends request with Authorization: Bearer header', async () => {
    let fetchHeaders: Record<string, string> | undefined;
    global.fetch = jest.fn().mockImplementation((_url, opts) => {
      fetchHeaders = opts?.headers as Record<string, string>;
      return Promise.resolve({
        ok: true,
        status: 200,
        text: jest.fn().mockResolvedValue(JSON.stringify({
          customerId: 'cus_valid',
          methods: [],
          count: 0,
          customerExists: true,
        })),
      } as unknown as Response);
    });

    await listStripePaymentMethods({ customerId: 'cus_valid' });

    expect(fetchHeaders?.['Authorization']).toBe('Bearer test-bearer-token');
    expect(fetchHeaders?.['Content-Type']).toBe('application/json');
  });

  test('returns empty when no customerId provided', async () => {
    const result = await listStripePaymentMethods({ customerId: null });
    expect(result.methods).toEqual([]);
    expect(result.count).toBe(0);
    expect(result.customerId).toBeNull();
    expect(result.customerExists).toBe(false);
  });

  test('returns customerExists: false when backend returns customerExists: false', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: jest.fn().mockResolvedValue(JSON.stringify({
        customerId: 'cus_orphaned',
        methods: [],
        count: 0,
        customerExists: false,
      })),
    } as unknown as Response);

    const result = await listStripePaymentMethods({ customerId: 'cus_orphaned' });
    expect(result.methods).toEqual([]);
    expect(result.count).toBe(0);
    expect(result.customerExists).toBe(false);
    expect(result.customerId).toBe('cus_orphaned');
  });

  test('returns methods when customer is valid', async () => {
    const mockMethods = [
      { id: 'pm_1', brand: 'visa', last4: '4242', expMonth: 12, expYear: 2028, isDefault: true },
      { id: 'pm_2', brand: 'mastercard', last4: '8888', expMonth: 6, expYear: 2027, isDefault: false },
    ];

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: jest.fn().mockResolvedValue(JSON.stringify({
        customerId: 'cus_valid',
        methods: mockMethods,
        count: 2,
        customerExists: true,
      })),
    } as unknown as Response);

    const result = await listStripePaymentMethods({ customerId: 'cus_valid' });
    expect(result.methods).toHaveLength(2);
    expect(result.count).toBe(2);
    expect(result.customerExists).toBe(true);
    expect(result.methods[0].brand).toBe('visa');
    expect(result.methods[0].last4).toBe('4242');
  });

  test('returns gracefully on network error', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('Network request failed'));
    const result = await listStripePaymentMethods({ customerId: 'cus_test' });
    expect(result.methods).toEqual([]);
    expect(result.count).toBe(0);
    expect(result.customerExists).toBe(false);
  });

  test('returns gracefully on HTTP 500', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 500,
      text: jest.fn().mockResolvedValue('Internal Server Error'),
    } as unknown as Response);
    const result = await listStripePaymentMethods({ customerId: 'cus_test' });
    expect(result.methods).toEqual([]);
    expect(result.customerExists).toBe(false);
  });

  test('returns gracefully on timeout', async () => {
    const abortError = new Error('The operation was aborted');
    abortError.name = 'AbortError';
    global.fetch = jest.fn().mockRejectedValue(abortError);
    const result = await listStripePaymentMethods({ customerId: 'cus_test' });
    expect(result.methods).toEqual([]);
    expect(result.customerExists).toBe(false);
  });

  test('returns gracefully on malformed response', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: jest.fn().mockResolvedValue('not-json-at-all'),
    } as unknown as Response);
    const result = await listStripePaymentMethods({ customerId: 'cus_test' });
    expect(result.methods).toEqual([]);
    expect(result.customerExists).toBe(false);
  });

  test('never throws on auth failure', async () => {
    mockedGetAuthBearerToken.mockRejectedValue(new Error('Session expired'));
    const result = await listStripePaymentMethods({ customerId: 'cus_session_expired' });
    expect(result.methods).toEqual([]);
    expect(result.customerExists).toBe(false);
  });
});

describe('expireSearchPayment', () => {
  beforeEach(() => { mockedGetAuthBearerToken.mockReset().mockResolvedValue('test-bearer-token'); });
  const respond = (value: unknown) => {
    global.fetch = jest.fn().mockResolvedValue({ ok: true, status: 200, text: async () => JSON.stringify(value) } as Response);
  };
  it('sends the exact Order and payment with the authenticated expiry action', async () => {
    respond({ orderId: 'order-1', outcome: 'released' });
    await expect(expireSearchPayment({ orderId: 'order-1', paymentIntentId: 'pi_1' })).resolves.toMatchObject({ outcome: 'released' });
    const options = jest.mocked(global.fetch).mock.calls[0][1];
    expect(JSON.parse(options?.body as string)).toEqual({ action: 'expireSearch', orderId: 'order-1', paymentIntentId: 'pi_1' });
  });
  it.each([
    { orderId: 'another-order', outcome: 'released' },
    { orderId: 'order-1', outcome: 'unknown' },
    { orderId: 'order-1', outcome: 'not_due', retryAfterMs: -1 },
  ])('rejects an unconfirmed or unrelated release response', async response => {
    respond(response);
    await expect(expireSearchPayment({ orderId: 'order-1' })).rejects.toThrow('No pudimos confirmar');
  });
});
