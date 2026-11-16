import { unavailable } from '../errors.js';

const revision = balance => JSON.stringify(balance ? [
  balance.updatedAt, balance.availableCents, balance.reservedPayoutCents,
  balance.cashCommissionDueCents, balance.saldoTarjetaCents, balance.comisionEfectivoPendienteCents,
] : null);

// Read Stripe before reconciling reservations. A transfer reflected in that
// Stripe snapshot must be recorded before the internal and connected balances
// can be added. A changed internal revision requires a fresh snapshot.
export async function reconciledWallet({ repository, stripeConnect, driverSub, provider, clock }) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const before = await repository.getDriverBalance(driverSub);
    const wallet = await repository.getWallet(driverSub, provider);
    const connected = await stripeConnect.getBalance(provider.stripeAccountId, 'MXN');
    let reconciled = false;
    if (wallet.pendingCents > 0) {
      const reservations = await repository.listUnrecordedPayoutTransfers(driverSub);
      if (reservations.reduce((sum, payout) => sum + payout.amountCents, 0) !== wallet.pendingCents) continue;
      for (const payout of reservations) {
        if (payout.providerUserId !== driverSub || payout.destinationAccountId !== provider.stripeAccountId
          || payout.currency !== 'MXN' || !Number.isSafeInteger(payout.amountCents) || payout.amountCents <= 0) {
          throw unavailable('WALLET_RECONCILIATION_PENDING', 'Tu saldo requiere conciliación. Intenta actualizarlo en unos momentos.');
        }
        const transfer = await stripeConnect.findTransfer({
          accountId: provider.stripeAccountId, amountCents: payout.amountCents,
          currency: payout.currency, transferGroup: payout.id,
        });
        if (transfer) {
          await repository.markPayoutTransferred(payout.id, transfer.transferId, clock().toISOString());
          reconciled = true;
        }
      }
    }
    const after = await repository.getDriverBalance(driverSub);
    if (reconciled || revision(before) !== revision(after)) continue;
    return {
      ...wallet,
      availableCents: wallet.availableCents + connected.availableCents,
      pendingCents: wallet.pendingCents + connected.pendingCents,
    };
  }
  throw unavailable('WALLET_RECONCILIATION_PENDING', 'Tu saldo se está conciliando. Actualiza de nuevo en unos momentos.');
}
