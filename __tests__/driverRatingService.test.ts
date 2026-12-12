jest.mock('../src/config/env', () => ({
  PASSENGER_TRIPS_API_URL: 'https://example.com/passenger/trips',
}));

jest.mock('../src/services/authService', () => ({
  getAuthBearerToken: jest.fn(async () => 'token-demo'),
}));

import { getDriverRating } from '../src/services/driverRatingService';

const createMockResponse = (status: number, body: unknown): Response => {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
  } as unknown as Response;
};

describe('getDriverRating', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    jest.restoreAllMocks();
    if (originalFetch) {
      global.fetch = originalFetch;
      return;
    }

    delete (global as typeof globalThis & { fetch?: typeof fetch }).fetch;
  });

  it('consulta la calificación del conductor con el JWT de la sesión', async () => {
    const fetchMock = jest.fn(async () =>
      createMockResponse(200, { rating: 4.75, ratingCount: 4 }),
    ) as unknown as typeof fetch;

    global.fetch = fetchMock;

    const result = await getDriverRating('order-123');

    expect(fetchMock).toHaveBeenCalledWith(
      'https://example.com/passenger/trips/order-123/driver-rating',
      expect.objectContaining({
        method: 'GET',
        headers: { Authorization: 'Bearer token-demo' },
      }),
    );

    expect(result).toEqual({ rating: 4.75, ratingCount: 4 });
  });

  it('acepta rating null con ratingCount 0 (conductor nuevo)', async () => {
    const fetchMock = jest.fn(async () =>
      createMockResponse(200, { rating: null, ratingCount: 0 }),
    ) as unknown as typeof fetch;

    global.fetch = fetchMock;

    const result = await getDriverRating('order-123');

    expect(result).toEqual({ rating: null, ratingCount: 0 });
  });

  it('rechaza contratos de respuesta inválidos', async () => {
    const fetchMock = jest.fn(async () =>
      createMockResponse(200, { rating: '4.75', ratingCount: 4 }),
    ) as unknown as typeof fetch;

    global.fetch = fetchMock;

    await expect(getDriverRating('order-123')).rejects.toThrow(
      'getDriverRating: contrato de respuesta inválido',
    );
  });

  it('propaga el error HTTP sin inventar calificación', async () => {
    const fetchMock = jest.fn(async () =>
      createMockResponse(404, { message: 'Order not found' }),
    ) as unknown as typeof fetch;

    global.fetch = fetchMock;

    await expect(getDriverRating('order-123')).rejects.toThrow('Order not found');
  });

  it('rechaza orderId vacío antes de enviar la petición', async () => {
    const fetchMock = jest.fn() as unknown as typeof fetch;
    global.fetch = fetchMock;

    await expect(getDriverRating('   ')).rejects.toThrow(
      'getDriverRating: orderId es obligatorio',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
