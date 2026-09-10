import type { Order } from '../types/order';
import type { PerformanceTripFinancial } from '../types/performance';

const toCanonicalCents = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    ? value
    : undefined;

export const canonicalFinancial = (order: Order): PerformanceTripFinancial => {
  const paymentStatus = String(order.paymentStatus ?? '').toUpperCase();
  const paymentProvider = String(order.paymentProvider ?? '').toUpperCase();
  const grossCents = toCanonicalCents(order.amountCapturedCents);
  const platformFeeCents = toCanonicalCents(order.platformFeeAmountCents);
  const netCents = toCanonicalCents(order.providerEarningsAmountCents);
  const coherentAmounts = grossCents !== undefined
    && grossCents > 0
    && platformFeeCents !== undefined
    && netCents !== undefined
    && platformFeeCents + netCents === grossCents;
  const isCapturedCard = ['STRIPE', 'CARD'].includes(paymentProvider)
    && paymentStatus === 'CAPTURED'
    && typeof order.paymentIntentId === 'string'
    && order.paymentIntentId.trim().length > 0;
  const isCanonicalCash = paymentProvider === 'CASH' && !order.paymentIntentId;

  if (!coherentAmounts || (!isCapturedCard && !isCanonicalCash)) {
    return { status: 'MISSING' };
  }

  return { status: 'SETTLED', grossCents, platformFeeCents, netCents };
};

