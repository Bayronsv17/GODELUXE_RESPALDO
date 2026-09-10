jest.mock('../src/services/driverApiService', () => {
  class MockDriverApiError extends Error {
    code: string;
    status: number;

    constructor(message: string, options: { code?: string; status?: number } = {}) {
      super(message);
      this.code = options.code ?? 'DRIVER_API_ERROR';
      this.status = options.status ?? 0;
    }
  }
  return {
    DriverApiError: MockDriverApiError,
    listDriverTripHistory: jest.fn(),
  };
});
import { DriverApiError, listDriverTripHistory } from '../src/services/driverApiService';
import {
  PerformanceServiceError,
  fetchPerformanceSummary,
  fetchPerformanceTripsPage,
} from '../src/services/performanceService';

const fromDate = '2026-07-13T06:00:00.000Z';
const toDate = '2026-07-20T05:59:59.999Z';

const baseOrder = {
  id: 'trip-1',
  type: 'Go Select',
  status: 'COMPLETED' as const,
  userId: 'passenger-1',
  originLatitude: 21.5,
  originLongitude: -104.9,
  destLatitude: 21.6,
  destLongitude: -104.8,
  createdAt: '2026-07-15T12:00:00.000Z',
};

describe('performanceService canonical driver API', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('normalizes ledger-backed financial data without mutating it', async () => {
    (listDriverTripHistory as jest.Mock).mockResolvedValue({
      items: [{
        ...baseOrder,
        fareTotal: 100,
        paymentProvider: 'STRIPE',
        paymentStatus: 'CAPTURED',
        paymentIntentId: 'pi_trip_1',
        amountCapturedCents: 10000,
        platformFeeAmountCents: 1200,
        providerEarningsAmountCents: 8800,
      }],
      nextToken: null,
    });

    await expect(fetchPerformanceTripsPage({ fromDate, toDate })).resolves.toMatchObject({
      hasMore: false,
      items: [{
        id: 'trip-1',
        financial: { status: 'SETTLED', grossCents: 10000, platformFeeCents: 1200, netCents: 8800 },
      }],
    });
    expect(listDriverTripHistory).toHaveBeenCalledWith(expect.objectContaining({
      limit: 10, fromDate, nextToken: undefined,
    }));
  });

  it('does not call an unresolved or uncaptured payment settled', async () => {
    (listDriverTripHistory as jest.Mock).mockResolvedValue({
      items: [{ ...baseOrder, fareTotal: 100, paymentStatus: 'PENDING_CAPTURE' }],
      nextToken: null,
    });

    const page = await fetchPerformanceTripsPage({ fromDate, toDate });
    expect(page.items[0].financial.status).toBe('MISSING');
  });

  it('does not estimate earnings when a captured trip lacks canonical ledger amounts', async () => {
    (listDriverTripHistory as jest.Mock).mockResolvedValue({
      items: [{
        ...baseOrder,
        fareTotal: 100,
        paymentProvider: 'STRIPE',
        paymentStatus: 'CAPTURED',
        paymentIntentId: 'pi_trip_1',
      }],
      nextToken: null,
    });

    const page = await fetchPerformanceTripsPage({ fromDate, toDate });
    expect(page.items[0].financial).toEqual({ status: 'MISSING' });
  });

  it('derives a read-only summary from canonical completed trips', async () => {
    (listDriverTripHistory as jest.Mock).mockResolvedValue({
      items: [
        {
          ...baseOrder,
          currency: 'mxn',
          distance: 12,
          passengerRating: 5,
          providerRating: 2,
          paymentProvider: 'STRIPE',
          paymentStatus: 'CAPTURED',
          paymentIntentId: 'pi_trip_1',
          fareTotal: 100,
          amountCapturedCents: 10000,
          platformFeeAmountCents: 1200,
          providerEarningsAmountCents: 8800,
        },
        {
          ...baseOrder,
          id: 'trip-2',
          distance: 8,
          passengerRating: 4,
          providerRating: 5,
          paymentStatus: 'PENDING_CAPTURE',
          fareTotal: 50,
        },
      ],
      nextToken: null,
    });

    await expect(fetchPerformanceSummary({ fromDate, toDate })).resolves.toEqual({
      currency: 'MXN',
      netEarningsCents: 8800,
      completedTrips: 2,
      settledTrips: 1,
      averageNetPerSettledTripCents: 8800,
      totalDistanceKm: 20,
      distanceTrips: 2,
      netPerKmCents: 440,
      averageRating: 3.5,
      ratedTrips: 2,
    });
  });

  it('paginates only through backend cursors and forwards AbortSignal', async () => {
    const controller = new AbortController();
    (listDriverTripHistory as jest.Mock)
      .mockResolvedValueOnce({ items: [{ ...baseOrder, paymentStatus: 'CAPTURED' }], nextToken: 'next' })
      .mockResolvedValueOnce({ items: [{ ...baseOrder, id: 'trip-2', paymentStatus: 'CAPTURED' }], nextToken: null });

    const summary = await fetchPerformanceSummary({ fromDate, toDate, signal: controller.signal });
    expect(summary.completedTrips).toBe(2);
    expect(listDriverTripHistory).toHaveBeenNthCalledWith(2, expect.objectContaining({
      nextToken: 'next', signal: controller.signal,
    }));
  });

  it('does not count feedback given to a passenger as a driver rating', async () => {
    (listDriverTripHistory as jest.Mock).mockResolvedValue({ items: [{ ...baseOrder, passengerRating: 5 }], nextToken: null });
    await expect(fetchPerformanceSummary({ fromDate, toDate })).resolves.toMatchObject({ averageRating: null, ratedTrips: 0 });
  });

  it('preserves driver API error code and status', async () => {
    (listDriverTripHistory as jest.Mock).mockRejectedValue(
      new DriverApiError('Financial ledger unavailable', { code: 'LEDGER_UNAVAILABLE', status: 503 }),
    );

    const error = await fetchPerformanceSummary({ fromDate, toDate }).catch(value => value);
    expect(error).toBeInstanceOf(PerformanceServiceError);
    expect(error).toMatchObject({
      message: 'Financial ledger unavailable', code: 'LEDGER_UNAVAILABLE', status: 503,
    });
  });
});
