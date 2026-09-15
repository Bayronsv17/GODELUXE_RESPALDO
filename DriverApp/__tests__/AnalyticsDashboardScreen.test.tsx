import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { Platform, Text, useWindowDimensions } from 'react-native';
import AnalyticsDashboardScreen, {
  canAdvancePerformancePeriod,
  getPerformancePeriodRange,
  shiftPerformanceDate,
} from '../src/screens/AnalyticsDashboardScreen';
import { usePerformanceData } from '../src/hooks/usePerformanceData';
import i18n from '../src/i18n';
import { submitDriverPassengerFeedback } from '../src/services/driverApiService';

jest.mock('../src/services/driverApiService', () => ({ submitDriverPassengerFeedback: jest.fn() }));
jest.mock('../src/screens/RatingScreen', () => {
  const ReactLocal = require('react');
  const { View: ViewLocal } = require('react-native');
  return (props: Record<string, unknown>) => ReactLocal.createElement(ViewLocal, { ...props, testID: 'performance-passenger-rating' });
});

const mockDatePickerOpen = jest.fn();

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 24, right: 0, bottom: 20, left: 0 }),
}));

jest.mock('@react-native-community/datetimepicker', () => {
  const ReactLocal = require('react');
  const { View: ViewLocal } = require('react-native');
  return {
    __esModule: true,
    default: (props: Record<string, unknown>) => ReactLocal.createElement(ViewLocal, props),
    DateTimePickerAndroid: { open: (options: Record<string, unknown>) => mockDatePickerOpen(options) },
  };
});

jest.mock('../src/hooks/usePerformanceData', () => ({
  usePerformanceData: jest.fn(),
}));

jest.mock('../src/store/useDriverStore', () => ({
  useDriverStore: (selector: (state: Record<string, unknown>) => unknown) => selector({
    driverAccount: { userId: 'driver-1' },
    carId: 'car-1',
  }),
}));

jest.mock('../src/screens/TripSummaryScreen', () => {
  const ReactLocal = require('react');
  const { Text: TextLocal, View: ViewLocal } = require('react-native');
  return ({ order, ...props }: { order: { id: string }; onRatePassenger?: () => void }) => ReactLocal.createElement(
    ViewLocal,
    { ...props, testID: 'performance-trip-summary' },
    ReactLocal.createElement(TextLocal, null, order.id),
  );
});

const summary = {
  currency: 'MXN',
  netEarningsCents: 12345,
  completedTrips: 3,
  settledTrips: 2,
  averageNetPerSettledTripCents: 6172.5,
  totalDistanceKm: 20,
  distanceTrips: 2,
  netPerKmCents: 617,
  averageRating: 4.8,
  ratedTrips: 2,
};

const trip = {
  id: 'trip-1',
  type: 'Go Deluxe',
  status: 'COMPLETED' as const,
  userId: 'passenger-1',
  carId: 'car-1',
  originLatitude: 28.63,
  originLongitude: -106.07,
  destLatitude: 28.61,
  destLongitude: -106.09,
  originAddress: 'Centro',
  destAddress: null,
  createdAt: '2026-07-15T15:30:00.000Z',
  distance: 8.5,
  fareTotal: 150,
  financial: {
    status: 'SETTLED' as const,
    grossCents: 15000,
    platformFeeCents: 1800,
    netCents: 13200,
  },
};

const basePerformance = () => ({
  summary,
  trips: [trip],
  summaryStatus: 'success' as const,
  historyStatus: 'success' as const,
  summaryError: null,
  historyError: null,
  loadMoreError: null,
  loadingMore: false,
  hasMore: true,
  refresh: jest.fn(),
  retrySummary: jest.fn(),
  retryHistory: jest.fn(),
  loadMore: jest.fn(),
  submitPassengerFeedback: jest.fn((params) => submitDriverPassengerFeedback(params)),
});

const renderScreen = (overrides: Record<string, unknown> = {}) => {
  const performance = { ...basePerformance(), ...overrides };
  (usePerformanceData as jest.Mock).mockReturnValue(performance);
  const onClose = jest.fn();
  let renderer: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    renderer = ReactTestRenderer.create(<AnalyticsDashboardScreen onClose={onClose} />);
  });
  return { renderer: renderer!, performance, onClose };
};

describe('performance date helpers', () => {
  it('builds Monday-to-Sunday local week ranges', () => {
    const range = getPerformancePeriodRange('week', new Date(2026, 6, 15, 12));
    const from = new Date(range.fromDate);
    const to = new Date(range.toDate);

    expect([from.getFullYear(), from.getMonth(), from.getDate(), from.getDay(), from.getHours()])
      .toEqual([2026, 6, 13, 1, 0]);
    expect([to.getFullYear(), to.getMonth(), to.getDate(), to.getDay(), to.getHours(), to.getMinutes()])
      .toEqual([2026, 6, 19, 0, 23, 59]);
  });

  it('clamps month navigation and prevents a future period', () => {
    const shifted = shiftPerformanceDate(new Date(2025, 0, 31, 12), 'month', 1);
    expect([shifted.getFullYear(), shifted.getMonth(), shifted.getDate()]).toEqual([2025, 1, 28]);

    const today = new Date(2026, 6, 15, 12);
    expect(canAdvancePerformancePeriod('day', new Date(2026, 6, 14, 12), today)).toBe(true);
    expect(canAdvancePerformancePeriod('day', today, today)).toBe(false);
    expect(canAdvancePerformancePeriod('week', today, today)).toBe(false);
    expect(canAdvancePerformancePeriod('month', today, today)).toBe(false);
  });

  it('keeps calendar boundaries correct across years and leap months', () => {
    const week = getPerformancePeriodRange('week', new Date(2027, 0, 1, 12));
    const weekStart = new Date(week.fromDate);
    const weekEnd = new Date(week.toDate);
    expect([weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate()]).toEqual([2026, 11, 28]);
    expect([weekEnd.getFullYear(), weekEnd.getMonth(), weekEnd.getDate()]).toEqual([2027, 0, 3]);

    const leapMonth = getPerformancePeriodRange('month', new Date(2024, 1, 14, 12));
    expect(new Date(leapMonth.toDate).getDate()).toBe(29);
  });
});

describe('AnalyticsDashboardScreen', () => {
  const renderers: ReactTestRenderer.ReactTestRenderer[] = [];
  const originalPlatformDescriptor = Object.getOwnPropertyDescriptor(Platform, 'OS');

  beforeEach(async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2026, 6, 15, 12));
    await i18n.changeLanguage('es');
    (useWindowDimensions as jest.Mock).mockReturnValue({ width: 390, height: 844, scale: 3, fontScale: 1 });
    Object.defineProperty(Platform, 'OS', { configurable: true, get: () => 'ios' });
  });

  afterEach(() => {
    ReactTestRenderer.act(() => renderers.splice(0).forEach(renderer => renderer.unmount()));
    jest.clearAllMocks();
    jest.useRealTimers();
  });

  afterAll(() => {
    if (originalPlatformDescriptor) Object.defineProperty(Platform, 'OS', originalPlatformDescriptor);
  });

  it('renders real net metrics, partial coverage, stored routes, and accessible controls', () => {
    const result = renderScreen();
    renderers.push(result.renderer);
    const text = result.renderer.root.findAllByType(Text).map(node => String(node.props.children));

    expect(usePerformanceData).toHaveBeenCalledWith(expect.objectContaining({ ownerId: 'driver-1' }));
    expect(result.renderer.root.findByProps({ testID: 'performance-summary' })).toBeTruthy();
    expect(result.renderer.root.findByProps({ testID: 'performance-partial-notice' })).toBeTruthy();
    expect(result.renderer.root.findByProps({ testID: 'performance-tab-day' }).props.accessibilityState.selected).toBe(true);
    expect(result.renderer.root.findByProps({ testID: 'performance-date-next' }).props.accessibilityState.disabled).toBe(true);
    expect(result.renderer.root.findByProps({ testID: 'performance-trip-trip-1' }).props.accessibilityRole).toBe('button');
    expect(result.renderer.root.findByProps({ testID: 'performance-load-more' })).toBeTruthy();
    expect(text).toContain('Dirección no disponible');
    expect(text).not.toContain('Completado');
    expect(text).not.toContain('NIVEL DIAMANTE');
  });

  it('keeps the compact 320px layout readable in English', async () => {
    await i18n.changeLanguage('en');
    (useWindowDimensions as jest.Mock).mockReturnValue({ width: 320, height: 720, scale: 2, fontScale: 1.25 });
    const result = renderScreen();
    renderers.push(result.renderer);
    const text = result.renderer.root.findAllByType(Text).map(node => String(node.props.children));

    expect(text).toContain('My Performance');
    expect(text).toContain('Average net / trip');
    expect(text).toContain('Net / km');
    expect(text).toContain('Rating');
  });

  it('retains the selected date when switching to a Monday-based week', () => {
    const result = renderScreen();
    renderers.push(result.renderer);

    ReactTestRenderer.act(() => result.renderer.root.findByProps({ testID: 'performance-tab-week' }).props.onPress());

    const latestCall = (usePerformanceData as jest.Mock).mock.calls.at(-1)?.[0];
    const from = new Date(latestCall.fromDate);
    expect([from.getFullYear(), from.getMonth(), from.getDate(), from.getDay()]).toEqual([2026, 6, 13, 1]);
    expect(result.renderer.root.findByProps({ testID: 'performance-tab-week' }).props.accessibilityState.selected).toBe(true);
  });

  it('opens the imperative Android picker and accepts a date no later than today', () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, get: () => 'android' });
    const result = renderScreen();
    renderers.push(result.renderer);

    ReactTestRenderer.act(() => result.renderer.root.findByProps({ testID: 'performance-date-picker' }).props.onPress());
    expect(mockDatePickerOpen).toHaveBeenCalledTimes(1);
    const options = mockDatePickerOpen.mock.calls[0][0];
    expect(options.maximumDate).toBeInstanceOf(Date);

    ReactTestRenderer.act(() => options.onChange({ type: 'set' }, new Date(2026, 6, 10, 12)));
    const latestCall = (usePerformanceData as jest.Mock).mock.calls.at(-1)?.[0];
    expect(new Date(latestCall.fromDate).getDate()).toBe(10);
  });

  it('keeps summary and history failures independent and gives each a retry', () => {
    const retrySummary = jest.fn();
    const result = renderScreen({
      summary: null,
      trips: [],
      summaryStatus: 'error',
      historyStatus: 'loading',
      summaryError: 'Sin conexión',
      retrySummary,
      hasMore: false,
    });
    renderers.push(result.renderer);

    const summaryError = result.renderer.root.findByProps({ testID: 'performance-summary-error' });
    const retry = summaryError.findAll(node => node.props.accessibilityLabel === 'Reintentar')[0];
    ReactTestRenderer.act(() => retry.props.onPress());

    expect(retrySummary).toHaveBeenCalledTimes(1);
    expect(result.renderer.root.findByProps({ testID: 'performance-history-skeleton' })).toBeTruthy();
  });

  it('uses an explicit footer action and preserves the existing trip summary', () => {
    const result = renderScreen();
    renderers.push(result.renderer);

    ReactTestRenderer.act(() => result.renderer.root.findByProps({ testID: 'performance-load-more' }).props.onPress());
    expect(result.performance.loadMore).toHaveBeenCalledTimes(1);

    ReactTestRenderer.act(() => result.renderer.root.findByProps({ testID: 'performance-trip-trip-1' }).props.onPress());
    expect(result.renderer.root.findByProps({ testID: 'performance-trip-summary' })).toBeTruthy();
  });

  it('recovers an unsaved historical passenger rating and closes the form only on success', async () => {
    const result = renderScreen();
    renderers.push(result.renderer);
    ReactTestRenderer.act(() => result.renderer.root.findByProps({ testID: 'performance-trip-trip-1' }).props.onPress());
    ReactTestRenderer.act(() => result.renderer.root.findByProps({ testID: 'performance-trip-summary' }).props.onRatePassenger());
    const submit = result.renderer.root.findByProps({ testID: 'performance-passenger-rating' }).props.onSubmit;
    jest.mocked(submitDriverPassengerFeedback).mockRejectedValueOnce(new Error('offline'));
    await ReactTestRenderer.act(async () => { await expect(submit(4, '')).rejects.toThrow('offline'); });
    expect(result.renderer.root.findByProps({ testID: 'performance-passenger-rating' })).toBeTruthy();
    expect(result.performance.refresh).not.toHaveBeenCalled();
    jest.mocked(submitDriverPassengerFeedback).mockResolvedValueOnce({ orderId: trip.id, rating: 4 });
    await ReactTestRenderer.act(async () => { await submit(4, ''); });
    expect(result.performance.refresh).toHaveBeenCalledTimes(1);
    expect(result.renderer.root.findByProps({ testID: 'performance-trip-summary' }).props.onRatePassenger).toBeUndefined();
  });

  it('keeps an existing passenger rating immutable in history', () => {
    const result = renderScreen({ trips: [{ ...trip, passengerRating: 5 }] });
    renderers.push(result.renderer);
    ReactTestRenderer.act(() => result.renderer.root.findByProps({ testID: 'performance-trip-trip-1' }).props.onPress());
    expect(result.renderer.root.findByProps({ testID: 'performance-trip-summary' }).props.onRatePassenger).toBeUndefined();
  });
});
