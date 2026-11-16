import { createDynamoRepository } from '../adapters/dynamo-repository.js';
import { createStripeConnectAdapter } from '../adapters/stripe-connect.js';
import { loadConfig } from '../config.js';
import { unavailable } from '../errors.js';

const PAGE_SIZE = 25;
const MAX_PAGES = 100;

export const payoutDateKey = date => {
  if (!(date instanceof Date) || !Number.isFinite(date.getTime())) {
    throw new TypeError('A valid payout date is required');
  }
  return date.toISOString().slice(0, 10);
};

export const weeklyPayoutId = (driverSub, date) => `WEEKLY#${payoutDateKey(date)}#${driverSub}`;
export const cashOffsetId = (driverSub, balanceUpdatedAt) => `CASH_OFFSET#${driverSub}#${balanceUpdatedAt}`;

const positiveInteger = value => Number.isSafeInteger(value) && value > 0;

export class WeeklyPayoutProcessor {
  constructor({ repository, stripeConnect, clock = () => new Date() }) {
    this.repository = repository;
    this.stripeConnect = stripeConnect;
    this.clock = clock;
  }

  async refreshEligibleProvider(driverSub, expectedAccountId) {
    const provider = await this.repository.getProvider(driverSub);
    if (!provider?.id || provider.userId !== driverSub || !provider.stripeAccountId) return null;
    if (expectedAccountId && provider.stripeAccountId !== expectedAccountId) {
      throw unavailable('PAYOUT_ACCOUNT_CONFLICT', 'Reserved payout belongs to a different connected account');
    }
    const account = await this.stripeConnect.getAccount(provider.stripeAccountId);
    const refreshedAt = this.clock().toISOString();
    const synced = await this.repository.syncStripeAccount(provider.id, driverSub, { ...account, refreshedAt });
    if (!synced || account.status !== 'ACTIVE' || !account.payoutsEnabled) return null;
    return { ...provider, ...synced, stripeAccountId: account.accountId, stripePayoutsEnabled: true, bankAccountId: account.bankAccountId };
  }

  async transferReservedPayout(payout, runDate = this.clock(), allowRetry = true) {
    if (!payout?.id || !payout.providerUserId || !payout.destinationAccountId || !positiveInteger(payout.amountCents)) {
      throw unavailable('PAYOUT_RECORD_INVALID', 'Reserved payout is incomplete');
    }
    if (!Number.isSafeInteger(payout.payoutAttempt ?? 0) || (payout.payoutAttempt ?? 0) < 0 || payout.currency !== 'MXN') {
      throw unavailable('PAYOUT_RECORD_INVALID', 'Reserved payout has an invalid attempt or currency');
    }
    if (payout.transferId && payout.stripePayoutId) {
      // Observe the bank outcome even when onboarding is currently restricted.
      const owner = await this.repository.getProvider(payout.providerUserId);
      // Deleted driver profiles leave financial history behind. There is no
      // safe automatic action without an owner, and retrying cannot restore
      // that identity. Keep the receipt intact and report it for review.
      // Recheck next week so a restored profile can resume reconciliation.
      if (owner == null) return { state: 'manual_review', reason: 'PROVIDER_NOT_FOUND' };
      if (owner?.userId !== payout.providerUserId || owner.stripeAccountId !== payout.destinationAccountId) {
        throw unavailable('PAYOUT_ACCOUNT_CONFLICT', 'Bank payout belongs to a different connected account');
      }
      const bankPayout = await this.stripeConnect.getPayout({
        accountId: payout.destinationAccountId, payoutId: payout.stripePayoutId,
        amountCents: payout.amountCents, currency: payout.currency, canonicalPayoutId: payout.id,
        transferId: payout.transferId, attempt: payout.payoutAttempt ?? 0,
      });
      await this.repository.observeBankPayout(payout, bankPayout, this.clock().toISOString());
      if (!['failed', 'canceled'].includes(bankPayout.status)) return { state: 'replayed' };
      // A manual cancellation must remain canceled. Failed deposits can only
      // be replaced after Stripe proves that the funds have returned.
      if (!allowRetry || bankPayout.status === 'canceled' || payout.retryRunDate === payoutDateKey(runDate)) {
        return { state: 'not_ready' };
      }
      const provider = await this.refreshEligibleProvider(payout.providerUserId, payout.destinationAccountId);
      if (!provider) return { state: 'not_ready' };
      const transientFailure = ['insufficient_funds', 'could_not_process'].includes(bankPayout.failureCode);
      const bankChanged = provider.bankAccountId && bankPayout.destinationId && provider.bankAccountId !== bankPayout.destinationId;
      if (!transientFailure && !bankChanged) return { state: 'not_ready' };
      if (!provider.bankAccountId?.startsWith('ba_')) return { state: 'not_ready' };
      const returned = await this.stripeConnect.confirmPayoutReturn({
        accountId: payout.destinationAccountId, payoutId: bankPayout.payoutId,
        failureBalanceTransaction: bankPayout.failureBalanceTransaction,
        amountCents: payout.amountCents, currency: payout.currency,
      });
      if (!returned) return { state: 'not_ready' };
      const connected = await this.stripeConnect.getBalance(payout.destinationAccountId, payout.currency);
      if (connected.availableCents < payout.amountCents) return { state: 'liquidity_pending' };
      const retry = await this.repository.prepareBankPayoutRetry(
        payout, bankPayout, payoutDateKey(runDate), this.clock().toISOString(),
        { bankAccountId: provider.bankAccountId, bankLast4: provider.stripeExternalAccountLast4 ?? null },
      );
      return this.transferReservedPayout(retry, runDate, false);
    }
    const provider = await this.refreshEligibleProvider(payout.providerUserId, payout.destinationAccountId);
    if (!provider) return { state: 'not_ready' };
    await this.stripeConnect.ensurePlatformManagedPayouts(payout.destinationAccountId);
    let transfer = payout.transferId
      ? { transferId: payout.transferId, reconciled: true }
      : await this.stripeConnect.findTransfer({
        accountId: payout.destinationAccountId,
        amountCents: payout.amountCents,
        currency: payout.currency,
        transferGroup: payout.id,
      });
    if (!transfer) {
      const platformBalance = await this.stripeConnect.getPlatformBalance(payout.currency);
      if (platformBalance.availableCents < payout.amountCents) return { state: 'liquidity_pending' };
      transfer = await this.stripeConnect.createTransfer({
        accountId: payout.destinationAccountId,
        amountCents: payout.amountCents,
        currency: payout.currency,
        idempotencyKey: `weekly-transfer:${payout.id}`,
        transferGroup: payout.id,
        metadata: { payoutId: payout.id, providerUserId: payout.providerUserId },
      });
    }
    if (!payout.transferId) {
      const marked = await this.repository.markPayoutTransferred(payout.id, transfer.transferId, this.clock().toISOString());
      payout = { ...payout, ...marked, transferId: transfer.transferId };
    }
    const bankPayout = await this.stripeConnect.findPayout({
      accountId: payout.destinationAccountId,
      amountCents: payout.amountCents,
      currency: payout.currency,
      canonicalPayoutId: payout.id,
      transferId: transfer.transferId,
      attempt: payout.payoutAttempt ?? 0,
    }) ?? await this.stripeConnect.createPayout({
      accountId: payout.destinationAccountId,
      amountCents: payout.amountCents,
      currency: payout.currency,
      canonicalPayoutId: payout.id,
      transferId: transfer.transferId,
      destinationLast4: payout.destinationLast4 ?? provider.stripeExternalAccountLast4 ?? null,
      bankAccountId: payout.bankDestinationId,
      attempt: payout.payoutAttempt ?? 0,
      idempotencyKey: `weekly-bank-payout:${payout.id}${payout.payoutAttempt ? `:attempt:${payout.payoutAttempt}` : ''}`,
    });
    await this.repository.markPayoutInitiated(
      payout.id,
      transfer.transferId,
      bankPayout.payoutId,
      this.clock().toISOString(),
      payout.payoutAttempt ?? 0,
    );
    if (['paid', 'failed', 'canceled'].includes(bankPayout.status)) {
      return this.transferReservedPayout({ ...payout, stripePayoutId: bankPayout.payoutId }, runDate, allowRetry);
    }
    return { state: transfer.reconciled || bankPayout.reconciled ? 'reconciled' : 'transferred' };
  }

  async reserveAndTransfer(balance, runDate) {
    if (!balance?.providerUserId || !positiveInteger(balance.availableCents)) return { state: 'ignored' };
    if (balance.saldoTarjetaCents !== undefined || balance.comisionEfectivoPendienteCents !== undefined) {
      return { state: 'reconciliation_required' };
    }
    let availableCents = balance.availableCents;
    const cashCommissionDueCents = positiveInteger(balance.cashCommissionDueCents)
      ? balance.cashCommissionDueCents
      : 0;
    if (cashCommissionDueCents > 0) {
      if (typeof balance.updatedAt !== 'string' || !Number.isFinite(Date.parse(balance.updatedAt))) {
        throw unavailable('CASH_COMMISSION_OFFSET_REVISION_MISSING', 'Driver balance revision is required before offsetting cash commission');
      }
      const offsetCents = Math.min(availableCents, cashCommissionDueCents);
      await this.repository.settleCashCommission({
        driverSub: balance.providerUserId,
        amountCents: offsetCents,
        balanceUpdatedAt: balance.updatedAt,
        settlementId: cashOffsetId(balance.providerUserId, balance.updatedAt),
        occurredAt: this.clock().toISOString(),
      });
      availableCents -= offsetCents;
      if (availableCents <= 0) return { state: 'offset' };
    }
    const expectedCashCommissionDueCents = Math.max(0, cashCommissionDueCents - Math.min(balance.availableCents, cashCommissionDueCents));
    const provider = await this.refreshEligibleProvider(balance.providerUserId);
    if (!provider) return { state: 'not_ready' };
    const currency = typeof balance.currency === 'string' && balance.currency.trim()
      ? balance.currency.trim().toUpperCase()
      : 'MXN';
    if (currency !== 'MXN') throw unavailable('PAYOUT_CURRENCY_UNSUPPORTED', 'Driver payout currency is not supported');
    const platformBalance = await this.stripeConnect.getPlatformBalance(currency);
    if (platformBalance.availableCents < availableCents) return { state: 'liquidity_pending' };
    const scheduledAt = this.clock().toISOString();
    const payout = await this.repository.reserveWeeklyPayout({
      payoutId: weeklyPayoutId(balance.providerUserId, runDate),
      provider,
      balance,
      amountCents: availableCents,
      currency,
      expectedCashCommissionDueCents,
      scheduledAt,
    });
    return this.transferReservedPayout(payout, runDate);
  }

  async processPages(scope, loadPage, processItem, summary) {
    let nextToken = this.repository.getWeeklyPayoutCursor
      ? await this.repository.getWeeklyPayoutCursor(scope)
      : null;
    const seenTokens = new Set();
    for (let pageNumber = 0; pageNumber < MAX_PAGES; pageNumber += 1) {
      const page = await loadPage({ limit: PAGE_SIZE, nextToken });
      for (const item of page.items ?? []) {
        try {
          const result = await processItem(item);
          summary[result.state] = (summary[result.state] ?? 0) + 1;
        } catch (error) {
          summary.failed += 1;
          console.error(JSON.stringify({
            operation: 'WEEKLY_PAYOUT_ITEM_FAILED', scope,
            payoutId: item.id ?? null,
            code: typeof error?.code === 'string' ? error.code : 'UNEXPECTED_ERROR',
          }));
        }
      }
      nextToken = page.nextToken ?? null;
      if (this.repository.saveWeeklyPayoutCursor) {
        await this.repository.saveWeeklyPayoutCursor(scope, nextToken, this.clock().toISOString());
      }
      if (!nextToken) return;
      if (seenTokens.has(nextToken)) throw unavailable('PAYOUT_CURSOR_REPEATED', 'Weekly payout pagination repeated a cursor');
      seenTokens.add(nextToken);
    }
    summary.deferred += 1;
  }

  async run(runDate = this.clock()) {
    const summary = { transferred: 0, reconciled: 0, replayed: 0, not_ready: 0, liquidity_pending: 0, ignored: 0, offset: 0, deferred: 0, manual_review: 0, failed: 0 };
    if (this.repository.listPendingPayoutInitiations) {
      await this.processPages(
        'PENDING_BANK_PAYOUTS',
        input => this.repository.listPendingPayoutInitiations(input),
        payout => this.transferReservedPayout(payout, runDate),
        summary,
      );
    }
    await this.processPages(
      'PENDING_TRANSFERS',
      input => this.repository.listPendingPayoutTransfers(input),
      payout => this.transferReservedPayout(payout, runDate),
      summary,
    );
    await this.processPages(
      'PAYOUT_CANDIDATES',
      input => this.repository.listPayoutCandidates(input),
      balance => this.reserveAndTransfer(balance, runDate),
      summary,
    );
    if (summary.failed) {
      const error = unavailable('PAYOUT_BATCH_INCOMPLETE', 'One or more weekly payouts require a safe retry');
      error.summary = summary;
      throw error;
    }
    return summary;
  }
}

let processorPromise;
async function buildProcessor() {
  const config = loadConfig();
  const stripeConnect = createStripeConnectAdapter(config);
  if (!stripeConnect) throw unavailable('STRIPE_NOT_CONFIGURED', 'Stripe Connect payouts are not configured');
  return new WeeklyPayoutProcessor({
    repository: await createDynamoRepository(config),
    stripeConnect,
  });
}

export async function handler(event) {
  const processor = await (processorPromise ??= buildProcessor().catch(error => {
    processorPromise = undefined;
    throw error;
  }));
  const scheduledAt = event?.time ? new Date(event.time) : new Date();
  const summary = await processor.run(scheduledAt);
  console.log(JSON.stringify({ operation: 'WEEKLY_PAYOUT_BATCH', ...summary }));
  return summary;
}
