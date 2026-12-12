jest.mock('../src/config/env', () => ({
  TRIPS_API_URL: 'https://example.com/trips',
}));

jest.mock('../src/services/authService', () => ({
  getAuthBearerToken: jest.fn(async () => null),
}));

import { createTrip, getTrip } from '../src/services/tripService';

const createMockResponse = (status: number, body: unknown): Response => {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
  } as unknown as Response;
};

describe('createTrip', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    jest.restoreAllMocks();
    if (originalFetch) {
      global.fetch = originalFetch;
      return;
    }

    delete (global as typeof globalThis & { fetch?: typeof fetch }).fetch;
  });

  it('crea un viaje usando el endpoint configurado', async () => {
    const fetchMock = jest.fn(async () =>
      createMockResponse(201, {
        tripId: '90e773f2-24f7-4825-8ce6-f1e979cdf5df',
        status: 'searching',
        createdAt: '2026-04-16T07:09:16.893Z',
      }),
    ) as unknown as typeof fetch;

    global.fetch = fetchMock;

    const result = await createTrip({
      origin: { lat: 21.504, lng: -104.8947 },
      destination: { lat: 21.51, lng: -104.88 },
      price: 128.5,
    });

    expect(fetchMock).toHaveBeenCalledWith(
      'https://example.com/trips',
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          origin: { lat: 21.504, lng: -104.8947 },
          destination: { lat: 21.51, lng: -104.88 },
          price: 128.5,
        }),
      }),
    );

    expect(result).toEqual({
      tripId: '90e773f2-24f7-4825-8ce6-f1e979cdf5df',
      status: 'searching',
      createdAt: '2026-04-16T07:09:16.893Z',
    });
  });

  it('rechaza precios inválidos antes de enviar la petición', async () => {
    await expect(
      createTrip({
        origin: { lat: 21.504, lng: -104.8947 },
        destination: { lat: 21.51, lng: -104.88 },
        price: 0,
      }),
    ).rejects.toThrow('createTrip: price debe ser mayor a 0');
  });

  it('consulta el detalle de un viaje real por tripId', async () => {
    const fetchMock = jest.fn(async () =>
      createMockResponse(200, {
        id: '90e773f2-24f7-4825-8ce6-f1e979cdf5df',
        status: 'completed',
        createdAt: '2026-04-16T07:09:16.893Z',
        origin: { lat: 21.504, lng: -104.8947 },
        destination: { lat: 21.51, lng: -104.88 },
      }),
    ) as unknown as typeof fetch;

    global.fetch = fetchMock;

    const result = await getTrip('90e773f2-24f7-4825-8ce6-f1e979cdf5df');

    expect(fetchMock).toHaveBeenCalledWith(
      'https://example.com/trips/90e773f2-24f7-4825-8ce6-f1e979cdf5df',
      expect.objectContaining({
        method: 'GET',
        headers: {},
      }),
    );

    expect(result).toEqual({
      id: '90e773f2-24f7-4825-8ce6-f1e979cdf5df',
      status: 'completed',
      createdAt: '2026-04-16T07:09:16.893Z',
      origin: { lat: 21.504, lng: -104.8947 },
      destination: { lat: 21.51, lng: -104.88 },
    });
  });
});