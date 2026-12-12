jest.mock('../src/config/env', () => ({
  NEARBY_DRIVERS_API_URL: 'https://example.com/drivers/nearby',
}));

import { fetchNearbyDrivers } from '../src/services/nearbyDriversService';

const createMockResponse = (status: number, body: unknown): Response => {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
  } as unknown as Response;
};

describe('fetchNearbyDrivers', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    jest.restoreAllMocks();
    if (originalFetch) {
      global.fetch = originalFetch;
      return;
    }

    delete (global as typeof globalThis & { fetch?: typeof fetch }).fetch;
  });

  it('mapea la respuesta real del backend nearby a los coches del mapa', async () => {
    const fetchMock = jest.fn(async () =>
      createMockResponse(200, {
        success: true,
        total: 2,
        drivers: [
          {
            id: '11111111-1111-4111-8111-111111111111',
            nombre: 'Conductor Premium',
            rating: 5,
            vehiculo: {
              modelo: 'Go Deluxe Sedan',
              color: 'Negro',
              placas: 'S/P',
            },
            ubicacion: {
              lng: -104.89470094442368,
              lat: 21.50400020148907,
            },
            foto: null,
          },
        ],
      }),
    ) as unknown as typeof fetch;

    global.fetch = fetchMock;

    const result = await fetchNearbyDrivers({
      latitude: 21.504,
      longitude: -104.8947,
    });

    expect(fetchMock).toHaveBeenCalledWith(
      'https://example.com/drivers/nearby?lat=21.504&lng=-104.8947&radius=10',
      expect.objectContaining({
        method: 'GET',
        headers: { Accept: 'application/json' },
      }),
    );

    expect(result).toEqual([
      {
        id: '11111111-1111-4111-8111-111111111111',
        latitude: 21.50400020148907,
        longitude: -104.89470094442368,
        heading: 0,
        type: 'Go Deluxe',
        driverName: 'Conductor Premium',
        rating: 5,
        vehicleModel: 'Go Deluxe Sedan',
        vehicleColor: 'Negro',
        licensePlate: 'S/P',
      },
    ]);
  });

  it('soporta también el contrato del PDF con vehicle/lat/lng', async () => {
    const fetchMock = jest.fn(async () =>
      createMockResponse(200, {
        success: true,
        drivers: [
          {
            id: 'Jesus',
            lng: -104.89470094442368,
            lat: 21.50400020148907,
            rating: 5,
            vehicle: {
              model: 'Premium Sedan',
              color: 'Negro',
              plate: 'NY-123',
            },
          },
        ],
      }),
    ) as unknown as typeof fetch;

    global.fetch = fetchMock;

    const result = await fetchNearbyDrivers({
      latitude: 21.504,
      longitude: -104.8947,
      radiusKm: 5,
    });

    expect(result[0]).toMatchObject({
      id: 'Jesus',
      latitude: 21.50400020148907,
      longitude: -104.89470094442368,
      type: 'Go Deluxe',
      rating: 5,
      vehicleModel: 'Premium Sedan',
      licensePlate: 'NY-123',
    });
  });

  it('descarta conductores que están fuera del radio solicitado', async () => {
    const fetchMock = jest.fn(async () =>
      createMockResponse(200, {
        success: true,
        drivers: [
          {
            id: 'cerca',
            lat: 21.5041,
            lng: -104.8948,
            vehicle: { model: 'Go Taxi' },
          },
          {
            // ~10.7 km al norte del centro de búsqueda
            id: 'lejos',
            lat: 21.6,
            lng: -104.8947,
            vehicle: { model: 'Go Taxi' },
          },
        ],
      }),
    ) as unknown as typeof fetch;

    global.fetch = fetchMock;

    const result = await fetchNearbyDrivers({
      latitude: 21.504,
      longitude: -104.8947,
      radiusKm: 5,
    });

    expect(result.map((car) => car.id)).toEqual(['cerca']);
  });

  it('rechaza coordenadas inválidas antes de hacer la petición', async () => {
    await expect(
      fetchNearbyDrivers({
        latitude: 145,
        longitude: -104.8947,
      }),
    ).rejects.toThrow('fetchNearbyDrivers: latitude fuera de rango');
  });
});