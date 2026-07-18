import { getWalletFilterFromDate } from '../src/hooks/useWalletData';

describe('wallet date filters', () => {
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date('2026-07-15T18:30:00.000Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('omits the lower bound for All', () => {
    expect(getWalletFilterFromDate('ALL')).toBeUndefined();
  });

  it.each([
    ['TODAY', 0],
    ['WEEK', 6],
    ['MONTH', 29],
  ] as const)('starts %s at local midnight with the correct offset', (filter, dayOffset) => {
    const result = new Date(getWalletFilterFromDate(filter)!);
    const expected = new Date();
    expected.setDate(expected.getDate() - dayOffset);
    expected.setHours(0, 0, 0, 0);
    expect(result.toISOString()).toBe(expected.toISOString());
  });
});
