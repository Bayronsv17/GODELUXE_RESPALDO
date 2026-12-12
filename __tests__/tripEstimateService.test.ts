jest.mock('../src/config/env', () => ({
  TRIPS_API_URL: 'https://example.com/trips',
}));

jest.mock('../src/services/authService', () => ({
  getAuthBearerToken: jest.fn(async () => 'token-demo'),
}));

import { estimateTrip } from '../src/services/tripEstimateService';

const createMockResponse = (status: number, body: unknown): Response => {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
  } as unknown as Response;
};

describe('estimateTrip', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    jest.restoreAllMocks();
    if (originalFetch) {
      global.fetch = originalFetch;
      return;
    }

    delete (global as typeof globalThis & { fetch?: typeof fetch }).fetch;
  });

  it('consulta la estimación de tarifa usando el endpoint backend y el token actual', async () => {
    const fetchMock = jest.fn(async () =>
      createMockResponse(200, {
        fareTotal: 128.5,
        distanceKm: 4.32,
      }),
    ) as unknown as typeof fetch;

    global.fetch = fetchMock;

    const result = await estimateTrip({
      origin: { lat: 21.504, lng: -104.8947 },
      destination: { lat: 21.51, lng: -104.88 },
      rideType: 'Go Lite',
    });

    expect(fetchMock).toHaveBeenCalledWith(
      'https://example.com/trips/estimate',
      expect.objectContaining({
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer token-demo',
        },
        body: JSON.stringify({
          origin: { lat: 21.504, lng: -104.8947 },
          destination: { lat: 21.51, lng: -104.88 },
          rideType: 'Go Lite',
        }),
      }),
    );

    expect(result).toEqual({
      amount: 128.5,
      distanceKm: 4.32,
    });
  });

  it('acepta formatos alternos de respuesta para tarifa y distancia', async () => {
    const fetchMock = jest.fn(async () =>
      createMockResponse(200, {
        estimatedFare: { amount: '145' },
        distance_m: 2750,
      }),
    ) as unknown as typeof fetch;

    global.fetch = fetchMock;

    const result = await estimateTrip({
      origin: { lat: 21.504, lng: -104.8947 },
      destination: { lat: 21.51, lng: -104.88 },
      rideType: 'Go Black',
    });

    expect(result).toEqual({
      amount: 145,
      distanceKm: 2.75,
    });
  });

  it('rechaza respuestas sin tarifa válida', async () => {
    const fetchMock = jest.fn(async () =>
      createMockResponse(200, {
        amount: 0,
        distanceKm: 2.75,
      }),
    ) as unknown as typeof fetch;

    global.fetch = fetchMock;

    await expect(
      estimateTrip({
        origin: { lat: 21.504, lng: -104.8947 },
        destination: { lat: 21.51, lng: -104.88 },
        rideType: 'Go Lite',
      }),
    ).rejects.toThrow('estimateTrip: la respuesta no incluye una tarifa válida');
  });
});