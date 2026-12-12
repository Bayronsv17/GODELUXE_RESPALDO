jest.mock('../src/config/env', () => ({
  DRIVER_LOCATION_UPDATE_ENDPOINT: 'https://example.com/default/godeluxe-driver-update',
}));

import {
  reportDriverLocation,
  type DriverLocationUpdateResponse,
} from '../src/services/driverLocationService';

const createMockResponse = (
  status: number,
  body: DriverLocationUpdateResponse,
): Response => {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
  } as unknown as Response;
};

describe('reportDriverLocation', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    jest.restoreAllMocks();
    if (originalFetch) {
      global.fetch = originalFetch;
      return;
    }

    delete (global as typeof globalThis & { fetch?: typeof fetch }).fetch;
  });

  it('envia la ubicación del conductor al endpoint configurado', async () => {
    const fetchMock = jest.fn(async () =>
      createMockResponse(200, {
        success: true,
        message: 'Ubicación actualizada',
      }),
    ) as unknown as typeof fetch;

    global.fetch = fetchMock;

    const result = await reportDriverLocation({
      driverId: 'driver-001',
      lat: 21.504,
      lng: -104.8947,
    });

    expect(fetchMock).toHaveBeenCalledWith(
      'https://example.com/default/godeluxe-driver-update',
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          driverId: 'driver-001',
          lat: 21.504,
          lng: -104.8947,
        }),
      }),
    );

    expect(result).toEqual({
      success: true,
      message: 'Ubicación actualizada',
      statusCode: 200,
    });
  });

  it('rechaza coordenadas inválidas antes de hacer la petición', async () => {
    await expect(
      reportDriverLocation({
        driverId: 'driver-001',
        lat: 145,
        lng: -104.8947,
      }),
    ).rejects.toThrow('reportDriverLocation: lat fuera de rango');
  });
});