import { conflict } from '../errors.js';

// Preserve the cash policy used by the shared passenger financial ledger.
const PLATFORM_FEE_BPS = 1200;
const MAX_AMOUNT_CENTS = 100_000_000;
const present = value => value !== undefined && value !== null;
const validAmount = value => Number.isSafeInteger(value) && value > 0 && value <= MAX_AMOUNT_CENTS;

export function prepareCashCompletion(order, now) {
  if (order.currency !== 'MXN') {
    throw conflict('FINANCIAL_CURRENCY_INVALID', 'Cash trip requires MXN currency before completion');
  }
  if (present(order.paymentIntentId)) {
    throw conflict('FINANCIAL_CLASSIFICATION_INVALID', 'Cash trip cannot reference a PaymentIntent');
  }

  const amounts = [order.amountCapturedCents, order.platformFeeAmountCents, order.providerEarningsAmountCents];
  if (amounts.some(present)) {
    if (!amounts.every(Number.isSafeInteger)
      || !validAmount(order.amountCapturedCents)
      || order.platformFeeAmountCents < 0 || order.providerEarningsAmountCents < 0
      || amounts.some(value => value > MAX_AMOUNT_CENTS)
      || order.platformFeeAmountCents + order.providerEarningsAmountCents !== order.amountCapturedCents) {
      throw conflict('FINANCIAL_AMOUNTS_INVALID', 'Cash trip has incomplete or inconsistent financial amounts');
    }
    return { fields: {}, initialized: false };
  }

  // Passenger cash initialization has no captured amounts. Previously the
  // passenger waited for COMPLETED to fill them, while FINISH required them.
  // Settle from the stored agreed amount as part of the terminal transaction.
  if (present(order.paymentCapturedAt)
    || present(order.paymentStatus) && order.paymentStatus !== 'REQUIRES_PAYMENT_METHOD') {
    throw conflict('FINANCIAL_AMOUNTS_INVALID', 'Cash payment state requires reconciliation before completion');
  }
  let amountCapturedCents = order.amountAuthorizedCents;
  const source = present(amountCapturedCents) ? 'amountAuthorizedCents' : 'fareTotal';
  if (source === 'fareTotal') {
    const cents = typeof order.fareTotal === 'number' ? order.fareTotal * 100 : NaN;
    amountCapturedCents = Math.round(cents);
    if (!Number.isFinite(cents) || Math.abs(cents - amountCapturedCents) > 0.000001) {
      throw conflict('FINANCIAL_AMOUNTS_INVALID', 'Cash trip requires a valid stored fare before completion');
    }
  }
  if (!validAmount(amountCapturedCents)) {
    throw conflict('FINANCIAL_AMOUNTS_INVALID', 'Cash trip requires a valid stored amount before completion');
  }
  const platformFeeAmountCents = Math.round(amountCapturedCents * PLATFORM_FEE_BPS / 10_000);
  return {
    initialized: true,
    source,
    fields: {
      amountCapturedCents,
      platformFeeAmountCents,
      providerEarningsAmountCents: amountCapturedCents - platformFeeAmountCents,
      paymentStatus: 'CAPTURED',
      paymentCapturedAt: now,
    },
  };
}
