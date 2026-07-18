import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import {
  __resetPerformanceCacheForTests,
  usePerformanceData,
} from '../src/hooks/usePerformanceData';
import {
  PerformanceSummary,
  PerformanceTrip,
  fetchPerformanceSummary,
  fetchPerformanceTripsPage,
} from '../src/services/performanceService';

jest.mock('../src/services/performanceService', () => ({
  fetchPerformanceSummary: jest.fn(),
  fetchPerformanceTripsPage: jest.fn(),
}));

type HookResult = ReturnType<typeof usePerformanceData>;

const rangeA = {
  ownerId: 'driver-1',
  fromDate: '2026-07-15T06:00:00.000Z',
  toDate: '2026-07-16T05:59:59.999Z',
};
const rangeB = {
  ownerId: 'driver-1',
  fromDate: '2026-07-14T06:00:00.000Z',
  toDate: '2026-07-15T05:59:59.999Z',
};

const makeSummary = (netEarningsCents = 8800): PerformanceSummary => ({
  currency: 'MXN',
  netEarningsCents,
  completedTrips: 1,
  settledTrips: 1,
  averageNetPerSettledTripCents: netEarningsCents,
  totalDistanceKm: 12,
  distanceTrips: 1,
  netPerKmCents: 733,
  averageRating: 5,
  ratedTrips: 1,
});

const makeTrip = (id: string): PerformanceTrip => ({
  id,
  type: 'LITE',
  status: 'COMPLETED',
  userId: 'passenger-1',
  originLatitude: 21.5,
  originLongitude: -104.9,
  destLatitude: 21.6,
  destLongitude: -104.8,
  createdAt: '2026-07-15T12:00:00.000Z',
  financial: { status: 'SETTLED', grossCents: 10000, platformFeeCents: 1200, netCents: 8800 },
});

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
};

function Harness({
  range,
  onValue,
}: {
  range: { ownerId: string | null; fromDate: string; toDate: string };
  onValue: (value: HookResult) => void;
}) {
  const value = usePerformanceData(range);
  onValue(value);
  return null;
}

const flush = async () => {
  await ReactTestRenderer.act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
};

describe('usePerformanceData', () => {
  let renderer: ReactTestRenderer.ReactTestRenderer | undefined;
  let latest!: HookResult;

  beforeEach(() => {
    jest.clearAllMocks();
    __resetPerformanceCacheForTests();
    (fetchPerformanceSummary as jest.Mock).mockResolvedValue(makeSummary());
    (fetchPerformanceTripsPage as jest.Mock).mockResolvedValue({
      items: [makeTrip('trip-1')],
      nextToken: null,
      hasMore: false,
    });
  });

  afterEach(() => {
    if (renderer) ReactTestRenderer.act(() => renderer?.unmount());
    renderer = undefined;
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  const render = (range = rangeA) => {
    ReactTestRenderer.act(() => {
      renderer = ReactTestRenderer.create(
        <Harness range={range} onValue={value => { latest = value; }} />,
      );
    });
  };

  it('loads summary and history independently', async () => {
    const pendingSummary = deferred<PerformanceSummary>();
    (fetchPerformanceSummary as jest.Mock).mockReturnValue(pendingSummary.promise);

    render();
    await flush();

    expect(fetchPerformanceSummary).toHaveBeenCalledTimes(1);
    expect(fetchPerformanceTripsPage).toHaveBeenCalledTimes(1);
    expect(latest.summaryStatus).toBe('loading');
    expect(latest.historyStatus).toBe('success');
    expect(latest.trips.map(trip => trip.id)).toEqual(['trip-1']);

    pendingSummary.resolve(makeSummary(12345));
    await flush();

    expect(latest.summaryStatus).toBe('success');
    expect(latest.summary?.netEarningsCents).toBe(12345);
  });

  it('remains mounted through the StrictMode effect cleanup and setup cycle', async () => {
    ReactTestRenderer.act(() => {
      renderer = ReactTestRenderer.create(
        <React.StrictMode>
          <Harness range={rangeA} onValue={value => { latest = value; }} />
        </React.StrictMode>,
      );
    });
    await flush();

    expect(latest.summaryStatus).toBe('success');
    expect(latest.historyStatus).toBe('success');
    expect(latest.summary?.netEarningsCents).toBe(8800);
    expect(latest.trips.map(trip => trip.id)).toEqual(['trip-1']);
  });

  it('keeps a summary failure separate from a successful history', async () => {
    (fetchPerformanceSummary as jest.Mock).mockRejectedValue(new Error('summary failed'));

    render();
    await flush();

    expect(latest.summaryStatus).toBe('error');
    expect(latest.summaryError).toBe('summary failed');
    expect(latest.historyStatus).toBe('success');
    expect(latest.historyError).toBeNull();
    expect(latest.trips).toHaveLength(1);
  });

  it('serves a fresh range from the module cache without duplicate requests', async () => {
    render();
    await flush();
    expect(fetchPerformanceSummary).toHaveBeenCalledTimes(1);
    expect(fetchPerformanceTripsPage).toHaveBeenCalledTimes(1);

    ReactTestRenderer.act(() => renderer?.unmount());
    renderer = undefined;
    render();
    await flush();

    expect(latest.summary?.netEarningsCents).toBe(8800);
    expect(latest.trips.map(trip => trip.id)).toEqual(['trip-1']);
    expect(latest.summaryStatus).toBe('success');
    expect(latest.historyStatus).toBe('success');
    expect(fetchPerformanceSummary).toHaveBeenCalledTimes(1);
    expect(fetchPerformanceTripsPage).toHaveBeenCalledTimes(1);
  });

  it('isolates cached ranges by driver owner', async () => {
    render(rangeA);
    await flush();
    ReactTestRenderer.act(() => renderer?.unmount());
    renderer = undefined;

    (fetchPerformanceSummary as jest.Mock).mockResolvedValue(makeSummary(17700));
    (fetchPerformanceTripsPage as jest.Mock).mockResolvedValue({
      items: [makeTrip('trip-other-driver')],
      nextToken: null,
      hasMore: false,
    });
    render({ ...rangeA, ownerId: 'driver-2' });
    await flush();

    expect(fetchPerformanceSummary).toHaveBeenCalledTimes(2);
    expect(fetchPerformanceTripsPage).toHaveBeenCalledTimes(2);
    expect(latest.summary?.netEarningsCents).toBe(17700);
    expect(latest.trips.map(trip => trip.id)).toEqual(['trip-other-driver']);
  });

  it('stays idle and empty until an owner is available', async () => {
    render({ ...rangeA, ownerId: null });
    await flush();

    expect(fetchPerformanceSummary).not.toHaveBeenCalled();
    expect(fetchPerformanceTripsPage).not.toHaveBeenCalled();
    expect(latest).toMatchObject({
      summary: null,
      trips: [],
      summaryStatus: 'idle',
      historyStatus: 'idle',
      summaryError: null,
      historyError: null,
      hasMore: false,
    });

    await ReactTestRenderer.act(async () => {
      await latest.refresh();
      await latest.retrySummary();
      await latest.retryHistory();
      await latest.loadMore();
    });
    expect(fetchPerformanceSummary).not.toHaveBeenCalled();
    expect(fetchPerformanceTripsPage).not.toHaveBeenCalled();
  });

  it('evicts the least recently used range after six cache entries', async () => {
    const rangeAt = (day: number) => ({
      ownerId: 'driver-1',
      fromDate: `2026-07-${String(day).padStart(2, '0')}T06:00:00.000Z`,
      toDate: `2026-07-${String(day + 1).padStart(2, '0')}T05:59:59.999Z`,
    });
    render(rangeAt(1));
    await flush();

    for (let day = 2; day <= 7; day += 1) {
      ReactTestRenderer.act(() => {
        renderer?.update(
          <Harness range={rangeAt(day)} onValue={value => { latest = value; }} />,
        );
      });
      await flush();
    }
    expect(fetchPerformanceSummary).toHaveBeenCalledTimes(7);

    ReactTestRenderer.act(() => {
      renderer?.update(
        <Harness range={rangeAt(1)} onValue={value => { latest = value; }} />,
      );
    });
    await flush();
    expect(fetchPerformanceSummary).toHaveBeenCalledTimes(8);
    expect(fetchPerformanceTripsPage).toHaveBeenCalledTimes(8);
  });

  it('shows stale values while revalidating after the 60 second TTL', async () => {
    let now = 1_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    render();
    await flush();
    ReactTestRenderer.act(() => renderer?.unmount());
    renderer = undefined;

    const pendingSummary = deferred<PerformanceSummary>();
    const pendingHistory = deferred<{ items: PerformanceTrip[]; nextToken: null; hasMore: false }>();
    (fetchPerformanceSummary as jest.Mock).mockReturnValueOnce(pendingSummary.promise);
    (fetchPerformanceTripsPage as jest.Mock).mockReturnValueOnce(pendingHistory.promise);
    now += 60_001;
    render();
    await flush();

    expect(latest.summary?.netEarningsCents).toBe(8800);
    expect(latest.trips.map(trip => trip.id)).toEqual(['trip-1']);
    expect(latest.summaryStatus).toBe('refreshing');
    expect(latest.historyStatus).toBe('refreshing');

    pendingSummary.resolve(makeSummary(9900));
    pendingHistory.resolve({ items: [makeTrip('trip-new')], nextToken: null, hasMore: false });
    await flush();
    expect(latest.summary?.netEarningsCents).toBe(9900);
    expect(latest.trips.map(trip => trip.id)).toEqual(['trip-new']);
  });

  it('aborts and ignores obsolete responses when the range changes', async () => {
    const oldSummary = deferred<PerformanceSummary>();
    const oldHistory = deferred<{ items: PerformanceTrip[]; nextToken: null; hasMore: false }>();
    let oldSummarySignal: AbortSignal | undefined;
    (fetchPerformanceSummary as jest.Mock).mockImplementation((options) => {
      if (options.fromDate === rangeA.fromDate) {
        oldSummarySignal = options.signal;
        return oldSummary.promise;
      }
      return Promise.resolve(makeSummary(22200));
    });
    (fetchPerformanceTripsPage as jest.Mock).mockImplementation((options) => (
      options.fromDate === rangeA.fromDate
        ? oldHistory.promise
        : Promise.resolve({ items: [makeTrip('trip-b')], nextToken: null, hasMore: false })
    ));

    render(rangeA);
    await flush();
    ReactTestRenderer.act(() => {
      renderer?.update(<Harness range={rangeB} onValue={value => { latest = value; }} />);
    });
    await flush();

    expect(oldSummarySignal?.aborted).toBe(true);
    expect(latest.summary?.netEarningsCents).toBe(22200);
    expect(latest.trips.map(trip => trip.id)).toEqual(['trip-b']);

    oldSummary.resolve(makeSummary(11100));
    oldHistory.resolve({ items: [makeTrip('trip-a-late')], nextToken: null, hasMore: false });
    await flush();
    expect(latest.summary?.netEarningsCents).toBe(22200);
    expect(latest.trips.map(trip => trip.id)).toEqual(['trip-b']);
  });

  it('appends one page at a time and deduplicates trips by id', async () => {
    const nextPage = deferred<{ items: PerformanceTrip[]; nextToken: null; hasMore: false }>();
    (fetchPerformanceTripsPage as jest.Mock)
      .mockResolvedValueOnce({
        items: [makeTrip('trip-1'), makeTrip('trip-2')],
        nextToken: 'cursor-1',
        hasMore: true,
      })
      .mockReturnValueOnce(nextPage.promise);

    render();
    await flush();

    ReactTestRenderer.act(() => {
      latest.loadMore();
      latest.loadMore();
    });
    expect(latest.loadingMore).toBe(true);
    expect(fetchPerformanceTripsPage).toHaveBeenCalledTimes(2);

    nextPage.resolve({
      items: [makeTrip('trip-2'), makeTrip('trip-3')],
      nextToken: null,
      hasMore: false,
    });
    await flush();

    expect(latest.trips.map(trip => trip.id)).toEqual(['trip-1', 'trip-2', 'trip-3']);
    expect(latest.loadingMore).toBe(false);
    expect(latest.hasMore).toBe(false);
  });

  it('keeps current trips and exposes a retryable append error', async () => {
    (fetchPerformanceTripsPage as jest.Mock)
      .mockResolvedValueOnce({ items: [makeTrip('trip-1')], nextToken: 'cursor-1', hasMore: true })
      .mockRejectedValueOnce(new Error('append failed'))
      .mockResolvedValueOnce({ items: [makeTrip('trip-2')], nextToken: null, hasMore: false });

    render();
    await flush();
    await ReactTestRenderer.act(async () => latest.loadMore());

    expect(latest.trips.map(trip => trip.id)).toEqual(['trip-1']);
    expect(latest.loadMoreError).toBe('append failed');
    expect(latest.hasMore).toBe(true);

    await ReactTestRenderer.act(async () => latest.loadMore());
    expect(latest.trips.map(trip => trip.id)).toEqual(['trip-1', 'trip-2']);
    expect(latest.loadMoreError).toBeNull();
  });

  it('retains visible data while a manual refresh updates both resources', async () => {
    render();
    await flush();

    const refreshedSummary = deferred<PerformanceSummary>();
    const refreshedHistory = deferred<{ items: PerformanceTrip[]; nextToken: null; hasMore: false }>();
    (fetchPerformanceSummary as jest.Mock).mockReturnValueOnce(refreshedSummary.promise);
    (fetchPerformanceTripsPage as jest.Mock).mockReturnValueOnce(refreshedHistory.promise);
    let refreshPromise!: Promise<void>;
    ReactTestRenderer.act(() => {
      refreshPromise = latest.refresh();
    });

    expect(latest.summary?.netEarningsCents).toBe(8800);
    expect(latest.trips.map(trip => trip.id)).toEqual(['trip-1']);
    expect(latest.summaryStatus).toBe('refreshing');
    expect(latest.historyStatus).toBe('refreshing');

    refreshedSummary.resolve(makeSummary(14400));
    refreshedHistory.resolve({ items: [makeTrip('trip-refreshed')], nextToken: null, hasMore: false });
    await ReactTestRenderer.act(async () => refreshPromise);

    expect(latest.summary?.netEarningsCents).toBe(14400);
    expect(latest.trips.map(trip => trip.id)).toEqual(['trip-refreshed']);
    expect(latest.summaryStatus).toBe('success');
    expect(latest.historyStatus).toBe('success');
  });

  it('times out requests after seven seconds and aborts their signals', async () => {
    jest.useFakeTimers();
    let summarySignal: AbortSignal | undefined;
    (fetchPerformanceSummary as jest.Mock).mockImplementation((options) => {
      summarySignal = options.signal;
      return new Promise(() => undefined);
    });

    render();
    await flush();
    await ReactTestRenderer.act(async () => {
      jest.advanceTimersByTime(7_000);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(summarySignal?.aborted).toBe(true);
    expect(latest.summaryStatus).toBe('error');
    expect(latest.summaryError).toContain('tardó demasiado');
  });
});
