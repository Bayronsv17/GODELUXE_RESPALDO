import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { Animated, Text } from 'react-native';
import TripSummaryScreen from '../src/screens/TripSummaryScreen';
import { Order } from '../src/types';
import { mergeCompletedOrderFeedback } from '../src/utils/completedOrderUpdates';

jest.mock('../src/i18n', () => ({
  getAppLocale: () => 'en-US',
}));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_key: string, fallback?: string, options?: Record<string, unknown>) => {
      if (typeof fallback !== 'string') return _key;
      if (options?.amount != null) {
        return fallback.replace('{{amount}}', String(options.amount));
      }
      return fallback;
    },
  }),
}));

const baseOrder: Order = {
  id: 'order-1',
  type: 'Go Crew',
  status: 'COMPLETED',
  userId: 'passenger-1',
  originLatitude: 21.5,
  originLongitude: -104.9,
  destLatitude: 21.6,
  destLongitude: -104.8,
  createdAt: '2026-07-08T18:44:00.000Z',
  baseFare: 25,
  multiplierApplied: 1.8,
};

const cardOrder: Order = {
  ...baseOrder,
  paymentIntentId: 'pi_test_123',
  paymentStatus: 'PENDING_CAPTURE',
};

const cashOrder: Order = {
  ...baseOrder,
  paymentStatus: 'CASH_CAPTURED',
};

type HistoricalFinancial = {
  status: 'SETTLED' | 'MISSING';
  grossCents?: number;
  platformFeeCents?: number;
  netCents?: number;
  currency?: string;
};

const renderSummary = (
  order: Order = baseOrder,
  fareTotal = 89,
  quotedDistanceMeters: number | null = 8200,
  financial?: HistoricalFinancial,
) => {
  let renderer: ReactTestRenderer.ReactTestRenderer | undefined;

  ReactTestRenderer.act(() => {
    renderer = ReactTestRenderer.create(
      <TripSummaryScreen
        order={order}
        fareTotal={fareTotal}
        quotedDistanceMeters={quotedDistanceMeters}
        durationMin={18}
        financial={financial}
        onContinue={jest.fn()}
      />,
    );
  });

  return renderer!;
};

const flattenText = (value: unknown): string => {
  if (Array.isArray(value)) return value.map(flattenText).join('');
  if (value == null) return '';
  return String(value);
};

const getTextContent = (renderer: ReactTestRenderer.ReactTestRenderer) =>
  renderer.root.findAllByType(Text).map((node) => flattenText(node.props.children));

describe('TripSummaryScreen earnings breakdown', () => {
  beforeEach(() => {
    jest.spyOn(Animated, 'timing').mockImplementation(() => ({
      start: (callback?: (result: { finished: boolean }) => void) => callback?.({ finished: true }),
      stop: jest.fn(),
      reset: jest.fn(),
    }) as any);
    jest.spyOn(Animated, 'spring').mockImplementation(() => ({
      start: (callback?: (result: { finished: boolean }) => void) => callback?.({ finished: true }),
      stop: jest.fn(),
      reset: jest.fn(),
    }) as any);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('shows card net driver earnings separately from the gross trip fare', () => {
    const texts = getTextContent(renderSummary(cardOrder));

    expect(texts).toContain('Your earnings');
    expect(texts).toContain('Paid by card');
    expect(texts).toContain('$78.32');
    expect(texts).toContain('Trip fare');
    expect(texts).toContain('$89.00');
    expect(texts).toContain('Platform fee');
    expect(texts).toContain('- $10.68');
    expect(texts).toContain('Net earnings');
  });

  it('does not show multiplier details in the trip summary', () => {
    const texts = getTextContent(renderSummary(cardOrder));

    expect(texts).not.toContain('Service multiplier');
    expect(texts).not.toContain('Dynamic multiplier');
    expect(texts).not.toContain('Applied pricing multiplier');
    expect(texts).not.toContain('x1.8');
  });

  it('shows cash collected as the headline and the platform fee as due', () => {
    const texts = getTextContent(renderSummary(cashOrder));

    expect(texts).toContain('Cash collected');
    expect(texts).toContain('Paid in cash');
    expect(texts).toContain('$89.00');
    expect(texts).toContain('Platform fee due');
    expect(texts).toContain('$10.68');
    expect(texts).not.toContain('- $10.68');
    expect(texts).toContain('Net after fee');
    expect(texts).toContain('$78.32');
  });

  it('preserves the cash and base-fare snapshot when passenger feedback arrives', () => {
    const feedbackPayload: Order = {
      ...cashOrder,
      baseFare: null,
      paymentStatus: null,
      providerRating: 5,
      providerComment: 'Excellent driver',
      providerReviewedAt: '2026-07-16T12:00:00.000Z',
    };
    const ratedOrder = mergeCompletedOrderFeedback(cashOrder, feedbackPayload);
    const texts = getTextContent(renderSummary(ratedOrder));

    expect(ratedOrder.baseFare).toBe(25);
    expect(ratedOrder.paymentStatus).toBe('CASH_CAPTURED');
    expect(ratedOrder.providerRating).toBe(5);
    expect(texts).toContain('Cash collected');
    expect(texts).toContain('Paid in cash');
    expect(texts).toContain('$25.00');
    expect(texts).toContain('Passenger rating');
    expect(texts).not.toContain('Payment pending');
  });

  it('does not mislabel the total trip fare as base fare when the base is unavailable', () => {
    const texts = getTextContent(renderSummary({ ...cashOrder, baseFare: null }));

    expect(texts).toContain('—');
    expect(texts.filter(text => text === '$89.00')).toHaveLength(2);
  });

  it('uses estimated fee language when payment method is not resolved', () => {
    const texts = getTextContent(renderSummary(baseOrder));

    expect(texts).toContain('Payment pending');
    expect(texts).toContain('Estimated platform fee');
    expect(texts).toContain('Estimated net earnings');
    expect(texts).not.toContain('Paid by card');
    expect(texts).not.toContain('Paid in cash');
  });

  it('keeps passenger tip displayed as its own line item', () => {
    const texts = getTextContent(renderSummary({ ...cardOrder, tipAmount: 5 }, 94));

    expect(texts).toContain('+ $5.00 tip');
    expect(texts).toContain('Passenger tip');
    expect(texts).toContain('+ $5.00');
  });

  it('shows the quoted distance in metres or kilometres instead of a cleared navigation value', () => {
    const texts = getTextContent(renderSummary(cardOrder));

    expect(texts).toContain('8.2 km');
    expect(texts).not.toContain('0.0 km');
  });

  it('does not turn a missing quoted distance into a false zero', () => {
    const texts = getTextContent(renderSummary(cardOrder, 89, null));

    expect(texts).toContain('Unavailable');
    expect(texts).not.toContain('0 m');
  });

  it('uses the authoritative settled cents instead of recalculating the current local fee', () => {
    const texts = getTextContent(renderSummary(cardOrder, 89, 8200, {
      status: 'SETTLED',
      grossCents: 10_000,
      platformFeeCents: 2_300,
      netCents: 7_700,
      currency: 'MXN',
    }));

    expect(texts).toContain('$100.00');
    expect(texts).toContain('- $23.00');
    expect(texts).toContain('$77.00');
    expect(texts).not.toContain('$78.32');
  });

  it('shows reconciliation pending and never invents historical financial values', () => {
    const texts = getTextContent(renderSummary(cardOrder, 89, 8200, {
      status: 'MISSING',
      currency: 'MXN',
    }));

    expect(texts).toContain('Pending reconciliation');
    expect(texts.filter(text => text === '—')).toHaveLength(4);
    expect(texts).not.toContain('$78.32');
  });
});
