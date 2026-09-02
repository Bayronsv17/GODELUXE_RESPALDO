jest.mock('@env', () => ({
  REST_MAIN_BASE_URL: 'https://api.example.test/',
  STRIPE_PAYMENTS_API_URL: 'https://payments.example.test/',
  STRIPE_PUBLISHABLE_KEY: 'pk_test_placeholder',
}), { virtual: true });

jest.mock('../src/services/authService', () => ({
  getAuthBearerToken: jest.fn(),
}));

import { getAuthBearerToken } from '../src/services/authService';
import {
  PerformanceServiceError,
  fetchPerformanceSummary,
  fetchPerformanceTripsPage,
} from '../src/services/performanceService';

const fromDate = '2026-07-13T06:00:00.000Z';
const toDate = '2026-07-20T05:59:59.999Z';

const jsonResponse = (body: unknown, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  text: async () => JSON.stringify(body),
}) as Response;

describe('performanceService', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    (getAuthBearerToken as jest.Mock).mockResolvedValue('secret-driver-token');
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  it('loads and defensively normalizes a performance summary', async () => {
    const controller = new AbortController();
    global.fetch = jest.fn(async () => jsonResponse({
      currency: 'mxn',
      netEarningsCents: '24680',
      completedTrips: '3',
      settledTrips: 2,
      averageNetPerSettledTripCents: '12340',
      totalDistanceKm: '41.25',
      distanceTrips: 2,
      netPerKmCents: 598.303,
      averageRating: '4.75',
      ratedTrips: 2,
    })) as jest.Mock;

    await expect(fetchPerformanceSummary({ fromDate, toDate, signal: controller.signal }))
      .resolves.toEqual({
        currency: 'MXN',
        netEarningsCents: 24680,
        completedTrips: 3,
        settledTrips: 2,
        averageNetPerSettledTripCents: 12340,
        totalDistanceKm: 41.25,
        distanceTrips: 2,
        netPerKmCents: 598.303,
        averageRating: 4.75,
        ratedTrips: 2,
      });

    const [url, request] = (global.fetch as jest.Mock).mock.calls[0];
    expect(url).toContain('/wallet/performance/summary?');
    expect(url).toContain(`fromDate=${encodeURIComponent(fromDate)}`);
    expect(url).toContain(`toDate=${encodeURIComponent(toDate)}`);
    expect(request).toEqual(expect.objectContaining({
      method: 'GET',
      headers: { Authorization: 'Bearer secret-driver-token' },
      signal: controller.signal,
    }));
  });

  it('uses null for derived metrics without denominator coverage', async () => {
    global.fetch = jest.fn(async () => jsonResponse({
      completedTrips: -2,
      settledTrips: 0,
      averageNetPerSettledTripCents: 999,
      totalDistanceKm: -10,
      distanceTrips: 0,
      netPerKmCents: 999,
      ratedTrips: 0,
      averageRating: 5,
    })) as jest.Mock;

    await expect(fetchPerformanceSummary({ fromDate, toDate })).resolves.toMatchObject({
      currency: 'MXN',
      completedTrips: 0,
      settledTrips: 0,
      averageNetPerSettledTripCents: null,
      totalDistanceKm: 0,
      distanceTrips: 0,
      netPerKmCents: null,
      averageRating: null,
      ratedTrips: 0,
    });
  });

  it('requests ten financially enriched trips and normalizes each financial record', async () => {
    global.fetch = jest.fn(async () => jsonResponse({
      items: [
        {
          id: ' trip-1 ',
          type: 'LITE',
          status: 'COMPLETED',
          financial: {
            status: 'SETTLED',
            grossCents: '10000',
            platformFeeCents: 1200,
            netCents: '8800',
          },
        },
        { id: 'trip-2', type: 'LUX', status: 'COMPLETED' },
        { type: 'LITE', status: 'COMPLETED' },
      ],
      nextToken: 'cursor+/=',
      hasMore: true,
    })) as jest.Mock;

    const page = await fetchPerformanceTripsPage({
      fromDate,
      toDate,
      nextToken: 'previous+/=',
    });

    expect(page).toMatchObject({
      nextToken: 'cursor+/=',
      hasMore: true,
      items: [
        {
          id: 'trip-1',
          financial: {
            status: 'SETTLED',
            grossCents: 10000,
            platformFeeCents: 1200,
            netCents: 8800,
          },
        },
        { id: 'trip-2', financial: { status: 'MISSING' } },
      ],
    });
    expect(page.items).toHaveLength(2);

    const [url] = (global.fetch as jest.Mock).mock.calls[0];
    expect(url).toContain('limit=10');
    expect(url).toContain('includeFinancial=true');
    expect(url).toContain(`nextToken=${encodeURIComponent('previous+/=')}`);
  });

  it('does not claim another page when the server omits its cursor', async () => {
    global.fetch = jest.fn(async () => jsonResponse({ items: [], hasMore: true })) as jest.Mock;

    await expect(fetchPerformanceTripsPage({ fromDate, toDate })).resolves.toMatchObject({
      nextToken: null,
      hasMore: false,
    });
  });

  it('preserves server error text and HTTP status', async () => {
    global.fetch = jest.fn(async () => jsonResponse({ error: 'Financial ledger unavailable' }, 503)) as jest.Mock;

    const error = await fetchPerformanceSummary({ fromDate, toDate }).catch(value => value);

    expect(error).toBeInstanceOf(PerformanceServiceError);
    expect(error).toMatchObject({
      message: 'Financial ledger unavailable',
      code: 'PERFORMANCE_HTTP_ERROR',
      status: 503,
    });
  });

  it('fails before fetch when no authenticated bearer token exists', async () => {
    (getAuthBearerToken as jest.Mock).mockResolvedValue(null);
    global.fetch = jest.fn() as jest.Mock;

    await expect(fetchPerformanceSummary({ fromDate, toDate })).rejects.toMatchObject({
      code: 'AUTH_TOKEN_MISSING',
    });
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
