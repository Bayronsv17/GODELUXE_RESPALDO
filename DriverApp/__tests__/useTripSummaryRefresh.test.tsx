import React from 'react';
import Renderer from 'react-test-renderer';
import { useTripSummaryRefresh } from '../src/hooks/useTripSummaryRefresh';
import { listDriverTripHistory } from '../src/services/driverApiService';
import type { Order } from '../src/types/order';

jest.mock('../src/services/driverApiService', () => ({ listDriverTripHistory: jest.fn() }));
const history = jest.mocked(listDriverTripHistory);
const order = { id: 'trip-1', status: 'COMPLETED', createdAt: '2026-09-05T18:00:00.000Z' } as Order;
const settled = { ...order, paymentProvider: 'STRIPE', paymentStatus: 'CAPTURED', paymentIntentId: 'pi_test',
  amountCapturedCents: 4600, platformFeeAmountCents: 552, providerEarningsAmountCents: 4048, providerRating: 5 };
let latest: Order | null;
function Harness({ trip = order }: { trip?: Order }) {
  latest = useTripSummaryRefresh(trip);
  return null;
}

describe('completed trip refresh', () => {
  let screen: Renderer.ReactTestRenderer;
  beforeEach(() => { jest.useFakeTimers(); history.mockReset(); });
  afterEach(() => { Renderer.act(() => screen?.unmount()); jest.useRealTimers(); });
  const render = async () => { await Renderer.act(async () => { screen = Renderer.create(<Harness />); }); };

  it('picks up delayed settlement and rating and then stops polling', async () => {
    history.mockResolvedValueOnce({ items: [order], nextToken: null });
    await render();
    expect(latest).toEqual(order);
    history.mockResolvedValueOnce({ items: [settled], nextToken: null });
    await Renderer.act(async () => { jest.advanceTimersByTime(5000); });
    expect(latest).toEqual(settled);
    await Renderer.act(async () => { jest.advanceTimersByTime(60000); });
    expect(history).toHaveBeenCalledTimes(2);
  });

  it('locates only the selected order across history pages', async () => {
    history.mockResolvedValueOnce({ items: [{ ...settled, id: 'newer' }], nextToken: 'next' })
      .mockResolvedValueOnce({ items: [settled], nextToken: null });
    await render();
    expect(latest?.id).toBe(order.id);
    expect(history).toHaveBeenNthCalledWith(2, expect.objectContaining({ nextToken: 'next', fromDate: order.createdAt }));
  });

  it('discards an in-flight response when another trip is opened', async () => {
    let resolveOld!: (value: any) => void;
    history.mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; }));
    await render();
    const oldSignal = history.mock.calls[0][0]?.signal;
    const next = { ...settled, id: 'trip-2' };
    history.mockResolvedValueOnce({ items: [next], nextToken: null });
    await Renderer.act(async () => { screen.update(<Harness trip={next} />); });
    await Renderer.act(async () => { resolveOld({ items: [settled], nextToken: null }); });
    expect(oldSignal?.aborted).toBe(true);
    expect(latest?.id).toBe('trip-2');
  });

  it('keeps the last snapshot on failures and bounds retries', async () => {
    history.mockResolvedValueOnce({ items: [order], nextToken: null });
    await render();
    history.mockRejectedValue(new Error('offline'));
    for (let tick = 0; tick < 30; tick += 1) {
      await Renderer.act(async () => { jest.advanceTimersByTime(30000); });
    }
    expect(latest).toEqual(order);
    expect(history).toHaveBeenCalledTimes(24);
  });
});
