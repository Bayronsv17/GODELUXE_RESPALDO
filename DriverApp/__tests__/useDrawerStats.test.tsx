import React from 'react';
import Renderer from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useDrawerStats } from '../src/hooks/useDrawerStats';
import { listDriverTripHistory } from '../src/services/driverApiService';

jest.mock('../src/services/driverApiService', () => ({ listDriverTripHistory: jest.fn() }));

let latest: ReturnType<typeof useDrawerStats>;
function Harness({ open = true, userId = 'driver-1' }: { open?: boolean; userId?: string }) {
  latest = useDrawerStats(open, userId, `car-${userId}`);
  return null;
}
const history = jest.mocked(listDriverTripHistory);

describe('drawer history and received ratings', () => {
  let screen: Renderer.ReactTestRenderer;
  beforeEach(() => {
    jest.clearAllMocks();
    history.mockReset();
    jest.spyOn(AsyncStorage, 'getItem').mockResolvedValue(null);
    jest.spyOn(AsyncStorage, 'setItem').mockResolvedValue(undefined);
  });
  afterEach(() => {
    Renderer.act(() => screen?.unmount());
    jest.restoreAllMocks();
  });
  const render = async () => { await Renderer.act(async () => { screen = Renderer.create(<Harness />); }); };

  it('uses pages within the API limit and counts completed trips independently from feedback received', async () => {
    history.mockResolvedValueOnce({ items: [
      { id: 'trip-1', status: 'COMPLETED', passengerRating: 5 },
      { id: 'cancelled', status: 'CANCELLED', providerRating: 5 },
    ] as any, nextToken: 'page2' }).mockResolvedValueOnce({ items: [
      { id: 'trip-1', status: 'COMPLETED', passengerRating: 5 },
      { id: 'trip-2', status: 'COMPLETED', providerRating: 4 },
    ] as any, nextToken: null });
    await render();
    expect(history).toHaveBeenNthCalledWith(1, { limit: 50, nextToken: null, signal: expect.anything() });
    expect(history).toHaveBeenNthCalledWith(2, { limit: 50, nextToken: 'page2', signal: expect.anything() });
    expect(latest).toEqual({ stats: { rating: '4.0', completed: 2, totalHistory: 2, ratedTrips: 1 }, hasError: false });
  });

  it('does not invent zero trips when the history request fails', async () => {
    history.mockRejectedValue(new Error('history unavailable'));
    await render();
    expect(latest).toEqual({ stats: null, hasError: true });
    expect(AsyncStorage.setItem).not.toHaveBeenCalled();
  });

  it('refreshes when reopened after a completion, even within two minutes', async () => {
    history.mockResolvedValueOnce({ items: [], nextToken: null });
    await render();
    expect(latest.stats?.completed).toBe(0);
    await Renderer.act(async () => { screen.update(<Harness open={false} />); });
    history.mockResolvedValueOnce({ items: [{ id: 'trip-new', status: 'COMPLETED' }] as any, nextToken: null });
    await Renderer.act(async () => { screen.update(<Harness open />); });
    expect(latest.stats).toMatchObject({ completed: 1, rating: '--', ratedTrips: 0 });
  });

  it('does not discard successful counts when local cache persistence fails', async () => {
    jest.mocked(AsyncStorage.setItem).mockRejectedValue(new Error('storage full'));
    history.mockResolvedValue({ items: [{ id: 'trip-new', status: 'COMPLETED' }] as any, nextToken: null });
    await render();
    expect(latest).toMatchObject({ stats: { completed: 1 }, hasError: false });
  });

  it('ignores a response from a previous driver after an account switch', async () => {
    let resolveOld!: (value: any) => void;
    history.mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; }));
    await render();
    const oldSignal = history.mock.calls[0][0]?.signal;
    history.mockResolvedValueOnce({ items: [], nextToken: null });
    await Renderer.act(async () => { screen.update(<Harness userId="driver-2" />); });
    expect(oldSignal?.aborted).toBe(true);
    await Renderer.act(async () => { resolveOld({ items: [{ id: 'other-driver-trip', status: 'COMPLETED', providerRating: 5 }], nextToken: null }); });
    expect(latest.stats).toMatchObject({ completed: 0, ratedTrips: 0 });
  });
});
