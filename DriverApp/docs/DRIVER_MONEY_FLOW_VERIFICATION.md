# Driver Money Flow Verification

This is the operational checklist for proving that a card trip actually sends money to the driver through Stripe Connect.

## What Success Looks Like

For a card trip:

1. AppSync `Order` is `COMPLETED` and has `paymentIntentId`.
2. Wallet Lambda logs show `/wallet/capture` succeeded.
3. Wallet Lambda logs show `/wallet/transfer` created a Stripe transfer.
4. Stripe Dashboard shows:
   - PaymentIntent `succeeded` for the gross trip amount.
   - Transfer to the driver's `acct_...` for 80% of the captured amount.
   - The connected account has the transfer in `pending` or `available` balance.
5. Driver wallet shows `Tarjeta` or `Procesando pago`, never a false `Efectivo`.

Cash trips should not call Stripe capture or transfer. They should only appear as cash history.

## Important Secret Handling

Never commit, screenshot, or paste `sk_...` keys into code, docs, tickets, logs, or chat. If a secret key was shared outside Stripe/AWS Secrets Manager, rotate it in Stripe after the investigation and update AWS Secrets Manager/Lambda environment with the new value.

## Console-Only Verification

Use this path when AWS CLI is not available.

### 1. Identify the Wallet Lambda in AWS Console

1. Open **AWS Console -> Lambda**.
2. Region must be **Estados Unidos (Norte de Virginia) / us-east-1** for the listed Lambda functions.
3. Search for likely wallet/payment functions:
   - `createPaymentIntent`
   - `processWeeklyPayouts`
   - `stripe`
   - `wallet`
   - `payment`
4. Open the function that backs the driver wallet/payment API.
5. In **Code**, search inside `index.js` or `handler.js` for:
   - `/wallet/capture`
   - `/wallet/transfer`
   - `[Wallet Capture]`
   - `[Transfer]`
6. If the deployed Lambda does not contain those strings, the app code and AWS code are not aligned. The driver app may call endpoints that are missing in production.

### 2. Check Lambda Environment

Inside the same Lambda:

1. Open **Configuration -> Environment variables**.
2. Confirm these exist:
   - `STRIPE_SECRET_KEY`, or SSM/Secrets Manager mapping that resolves it.
   - `API_GODELUXE_PROVIDERTABLE_NAME`, or confirm the code fallback table is correct.
3. Do not reveal the value in screenshots. Only confirm it exists and that it is a test key while Stripe Dashboard is in test mode.

### 3. Find Logs for the Test Payment

1. In Lambda, open **Monitor -> View CloudWatch logs**.
2. Open the most recent log stream around the test time.
3. Search for the `paymentIntentId`, for example `pi_...`.
4. Required evidence for a successful card flow:
   - `[Wallet Capture] Capturando PI`
   - `[Wallet Capture] ... capturado con exito`
   - `[Transfer] gross=`
   - `[Transfer] ... transferId=`
5. If capture exists but transfer does not, the passenger paid but the driver likely did not receive the Connect transfer.
6. If transfer failed, copy only the error message and `paymentIntentId`; do not copy secrets.

### 4. Verify the Order in AppSync

1. Open **AWS Console -> AppSync** in **us-east-1**.
2. Open API `godeluxe` / ID `ighbnatywjdc3jucff2n4suz7u`.
3. Go to **Queries**.
4. Run:

```graphql
query GetOrderForMoneyAudit($id: ID!) {
  getOrder(id: $id) {
    id
    status
    fareTotal
    currency
    carId
    paymentIntentId
    paymentStatus
    createdAt
    car {
      id
      userId
    }
  }
}
```

Variables:

```json
{
  "id": "ORDER_ID_AQUI"
}
```

Expected for card:

- `status`: `COMPLETED`
- `paymentIntentId`: `pi_...`
- `paymentStatus`: `PENDING_CAPTURE`, `SUCCEEDED`, `CAPTURED`, or equivalent captured/succeeded state

### 5. Verify the Driver Provider Record

Use the `car.userId` from the previous query:

```graphql
query GetProviderForMoneyAudit($userId: ID!) {
  providersByUserId(userId: $userId, limit: 1) {
    items {
      id
      userId
      username
      stripeAccountId
      stripeAccountStatus
      stripeChargesEnabled
      stripePayoutsEnabled
      stripeDetailsSubmitted
      stripeExternalAccountLast4
      pendingPayoutCents
      totalEarningsCents
    }
  }
}
```

Variables:

```json
{
  "userId": "DRIVER_USER_ID_AQUI"
}
```

Expected:

- `stripeAccountId`: starts with `acct_`
- `stripeAccountStatus`: ideally `ACTIVE`
- `stripePayoutsEnabled`: `true` if the driver can withdraw to bank

### 6. Verify Stripe Dashboard

1. Open Stripe Dashboard in **test mode**.
2. Search the `paymentIntentId`.
3. Confirm:
   - PaymentIntent status is `Succeeded`.
   - Amount equals the trip gross amount.
   - `latest_charge` exists.
4. Open **Transfers**.
5. Search around the same timestamp, or by connected account `acct_...`.
6. Confirm:
   - Transfer amount is `round(gross * 0.80)`.
   - Destination is the driver's `stripeAccountId`.
   - Transfer metadata includes `orderId` or `driverSub` if available.
7. Open the connected account and check balance:
   - `pending` means transfer arrived but Stripe has not released it for payout.
   - `available` means it can be withdrawn.

### 7. Verify Driver Wallet UI

1. Open DriverApp wallet immediately after the card trip.
2. The trip row must show `Tarjeta` or `Procesando pago`.
3. It must not show `Efectivo` for that card trip.
4. Refresh after Stripe updates; balance may move from `pending` to `available`.

### 8. Cash Control Test

Run one cash trip:

1. AppSync order should be `COMPLETED`.
2. `paymentStatus` can be `NO_PAYMENT_INTENT` or cash-like.
3. CloudWatch should not show `/wallet/capture` or `/wallet/transfer` for that order.
4. Stripe balance should not increase.
5. Driver wallet should show `Efectivo`.

## Automated Audit

From `DriverApp`:

```bash
npm run audit:driver-money -- --order-id ORDER_ID
```

Useful options:

```bash
npm run audit:driver-money -- \
  --order-id ORDER_ID \
  --payment-intent-id pi_... \
  --driver-user-id DRIVER_COGNITO_SUB \
  --connected-account-id acct_... \
  --lambda-name WALLET_LAMBDA_NAME \
  --aws-profile default
```

For Stripe checks, set:

```bash
STRIPE_SECRET_KEY=sk_test_...
```

The script prints JSON with:

- `checks`: PASS/WARN/FAIL per stage.
- `evidence.order`: AppSync order state.
- `evidence.provider`: driver Stripe account state.
- `evidence.cloudWatch`: capture/transfer log matches.
- `evidence.stripePaymentIntent`, `stripeTransfers`, `connectedAccountBalance`.
- `verdict`: `PASS`, `NEEDS_REVIEW`, or `FAIL`.

## Manual AWS Console Verification

1. Open API Gateway in `us-east-2`.
2. Find API id from `https://nzx17tqoaf.execute-api.us-east-2.amazonaws.com`.
3. Open its integrations and identify the Lambda behind wallet routes.
4. In Lambda, verify environment:
   - `STRIPE_SECRET_KEY` exists.
   - `API_GODELUXE_PROVIDERTABLE_NAME` points to the provider table, or fallback is `Provider-ighbnatywjdc3jucff2n4suz7u-dev`.
5. Open CloudWatch logs for the Lambda and search by `paymentIntentId`.
6. Required log markers:
   - `[Wallet Capture] Capturando PI`
   - `[Wallet Capture] ... capturado`
   - `[Transfer] gross=`
   - `[Transfer] ... transferId=`

If capture is present but transfer is missing, the passenger paid but the driver likely did not receive funds.

## Manual Stripe Verification

1. Open Stripe Dashboard in the same mode as the app keys, usually test mode.
2. Search the `paymentIntentId`.
3. Confirm:
   - Status is `succeeded`.
   - Amount is the trip gross amount.
   - `latest_charge` exists.
4. Open Transfers and search by:
   - `metadata.orderId`
   - the driver's connected account id
   - the time of the test
5. Confirm transfer amount is `round(gross * 0.80)`.
6. Open the connected account and verify balance:
   - `pending` means Stripe received it but it is not bank-withdrawable yet.
   - `available` means the driver can request payout.

## Known Risk Areas

- The current DriverApp flow transfers 80% immediately. Some older docs mention weekly payouts and 12%; those are not the current verification target.
- `/wallet/transfer` creates a Stripe transfer but does not create an AppSync `Payout` or `PaymentTransaction` record. Stripe can be correct while internal audit records are incomplete.
- If `captureStalePayments` captures a delayed PaymentIntent, it may not call `/wallet/transfer`. That is the main future failure mode to watch.
- If the connected account is restricted or onboarding is incomplete, the transfer/payout can fail even if the passenger payment succeeded.
- Stripe balance can remain `pending` before becoming `available`; this is normal.

## Evidence Template

Record this after each test:

```text
Order ID:
PaymentIntent ID:
Driver userId:
Connected account:
Gross amount:
Expected driver amount, 80%:
Lambda capture log found: yes/no
Lambda transfer log found: yes/no
Stripe PI status:
Stripe transfer ID:
Connected balance pending:
Connected balance available:
Driver wallet label:
Verdict:
```
