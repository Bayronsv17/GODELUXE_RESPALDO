import type { ScheduledHandler } from 'aws-lambda';

const STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY;
const GRAPHQL_ENDPOINT = process.env.GRAPHQL_ENDPOINT;
const GRAPHQL_API_KEY = process.env.GRAPHQL_API_KEY;
const PLATFORM_FEE_BPS = Math.max(1, Math.min(10000, Number.parseInt(process.env.PLATFORM_FEE_BPS ?? '1200', 10) || 1200));

type GraphQLPayload<TData> = {
  data?: TData;
  errors?: Array<{ message?: string }>;
};

type Provider = {
  id: string;
  userId: string;
  stripeAccountId: string | null;
  stripeChargesEnabled: boolean | null;
  pendingPayoutCents: number | null;
};

type ProvidersResponse = {
  listProviders?: {
    items?: Array<Provider | null> | null;
    nextToken?: string | null;
  } | null;
};

const gqlRequest = async <TData>(query: string, variables: Record<string, unknown>): Promise<TData> => {
  if (!GRAPHQL_ENDPOINT || !GRAPHQL_API_KEY) {
    throw new Error('Missing GRAPHQL_ENDPOINT or GRAPHQL_API_KEY env vars');
  }

  const response = await fetch(GRAPHQL_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': GRAPHQL_API_KEY,
    },
    body: JSON.stringify({ query, variables }),
  });

  const payload = (await response.json()) as GraphQLPayload<TData>;
  if (!response.ok || payload.errors?.length) {
    const details = payload.errors?.map((item) => item.message).filter(Boolean).join(' | ');
    throw new Error(details || `GraphQL HTTP ${response.status}`);
  }

  if (!payload.data) {
    throw new Error('GraphQL response without data');
  }

  return payload.data;
};

const fetchAllProviders = async (): Promise<Provider[]> => {
  const providers: Provider[] = [];
  let nextToken: string | null = null;

  do {
    const data: ProvidersResponse = await gqlRequest<ProvidersResponse>(
      `query ListProviders($nextToken: String) {
        listProviders(nextToken: $nextToken, limit: 100) {
          items {
            id
            userId
            stripeAccountId
            stripeChargesEnabled
            pendingPayoutCents
          }
          nextToken
        }
      }`,
      { nextToken },
    );

    const items = data.listProviders?.items ?? [];
    for (const item of items) {
      if (item?.id) {
        providers.push(item);
      }
    }

    nextToken = data.listProviders?.nextToken ?? null;
  } while (nextToken);

  return providers;
};

const createStripeTransfer = async (params: {
  amountCents: number;
  currency: string;
  destinationAccountId: string;
  metadata: Record<string, string>;
}): Promise<{ id: string | null; amount: number | null }> => {
  const body = new URLSearchParams();
  body.set('amount', String(params.amountCents));
  body.set('currency', params.currency.toLowerCase());
  body.set('destination', params.destinationAccountId);

  Object.entries(params.metadata).forEach(([key, value]) => {
    body.set(`metadata[${key}]`, value);
  });

  const response = await fetch('https://api.stripe.com/v1/transfers', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${STRIPE_SECRET_KEY}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      'Idempotency-Key': `weekly-payout:${params.metadata.providerId}:${Date.now()}`,
    },
    body,
  });

  const responseText = await response.text();
  if (!response.ok) {
    throw new Error(responseText || `Stripe transfer creation failed (${response.status})`);
  }

  const result = JSON.parse(responseText) as { id?: string; amount?: number };
  return {
    id: result.id ?? null,
    amount: result.amount ?? null,
  };
};

const createPayoutRecord = async (params: {
  providerUserId: string;
  transferId: string;
  destinationAccountId: string;
  amountCents: number;
  currency: string;
}): Promise<void> => {
  await gqlRequest(
    `mutation CreatePayout($input: CreatePayoutInput!) {
      createPayout(input: $input) { id }
    }`,
    {
      input: {
        providerUserId: params.providerUserId,
        transferId: params.transferId,
        destinationAccountId: params.destinationAccountId,
        amountCents: params.amountCents,
        currency: params.currency,
        status: 'PENDING',
        scheduledAt: new Date().toISOString(),
      },
    },
  );
};

const createPaymentTransactionForPayout = async (params: {
  transferId: string;
  amountCents: number;
  currency: string;
  destinationAccountId: string;
}): Promise<void> => {
  await gqlRequest(
    `mutation CreatePaymentTransaction($input: CreatePaymentTransactionInput!) {
      createPaymentTransaction(input: $input) { id }
    }`,
    {
      input: {
        orderId: null,
        providerName: 'STRIPE',
        transactionType: 'PAYOUT_PAID',
        transferId: params.transferId,
        idempotencyKey: `weekly-payout:${params.transferId}`,
        amountCents: params.amountCents,
        currency: params.currency.toUpperCase(),
        status: 'PENDING',
        occurredAt: new Date().toISOString(),
        processedAt: new Date().toISOString(),
      },
    },
  );
};

const updateProviderAfterPayout = async (
  providerId: string,
  netAmountCents: number,
): Promise<void> => {
  await gqlRequest(
    `mutation UpdateProviderAfterPayout($input: UpdateProviderInput!) {
      updateProvider(input: $input) { id }
    }`,
    {
      input: {
        id: providerId,
        pendingPayoutCents: 0,
        lastPayoutAt: new Date().toISOString(),
      },
    },
  );

  const provider = await gqlRequest<{ getProvider?: { totalEarningsCents?: number | null } | null }>(
    `query GetProviderTotal($id: ID!) {
      getProvider(id: $id) {
        totalEarningsCents
      }
    }`,
    { id: providerId },
  );

  const currentTotal = provider.getProvider?.totalEarningsCents ?? 0;
  const newTotal = currentTotal + netAmountCents;

  await gqlRequest(
    `mutation UpdateProviderTotal($input: UpdateProviderInput!) {
      updateProvider(input: $input) { id }
    }`,
    {
      input: {
        id: providerId,
        totalEarningsCents: newTotal,
      },
    },
  );
};

export const handler: ScheduledHandler = async () => {
  if (!STRIPE_SECRET_KEY) {
    console.error('Missing STRIPE_SECRET_KEY env var');
    return;
  }

  console.log('Starting weekly payout processing...');
  console.log(`Platform fee: ${PLATFORM_FEE_BPS} basis points (${PLATFORM_FEE_BPS / 100}%)`);

  const providers = await fetchAllProviders();
  console.log(`Found ${providers.length} providers`);

  const eligibleProviders = providers.filter((p) => {
    const hasBalance = (p.pendingPayoutCents ?? 0) > 0;
    const hasStripeAccount = Boolean(p.stripeAccountId);
    const canReceiveTransfers = p.stripeChargesEnabled === true;
    return hasBalance && hasStripeAccount && canReceiveTransfers;
  });

  console.log(`${eligibleProviders.length} providers eligible for payout`);

  let successCount = 0;
  let failCount = 0;
  let totalTransferred = 0;

  for (const provider of eligibleProviders) {
    try {
      const grossAmount = provider.pendingPayoutCents ?? 0;
      const feeAmount = Math.round((grossAmount * PLATFORM_FEE_BPS) / 10000);
      const netAmount = grossAmount - feeAmount;

      if (netAmount <= 0) {
        console.log(`Provider ${provider.id}: net amount is 0 or negative, skipping`);
        continue;
      }

      console.log(`Processing provider ${provider.id}:`);
      console.log(`  Gross: ${grossAmount} cents`);
      console.log(`  Fee (${PLATFORM_FEE_BPS / 100}%): ${feeAmount} cents`);
      console.log(`  Net: ${netAmount} cents`);

      const transfer = await createStripeTransfer({
        amountCents: netAmount,
        currency: 'mxn',
        destinationAccountId: provider.stripeAccountId!,
        metadata: {
          providerId: provider.id,
          userId: provider.userId,
          grossAmountCents: String(grossAmount),
          feeAmountCents: String(feeAmount),
          feeBps: String(PLATFORM_FEE_BPS),
          payoutType: 'weekly',
        },
      });

      if (!transfer.id) {
        throw new Error('Transfer creation failed - no ID returned');
      }

      await createPayoutRecord({
        providerUserId: provider.userId,
        transferId: transfer.id,
        destinationAccountId: provider.stripeAccountId!,
        amountCents: netAmount,
        currency: 'MXN',
      });

      await createPaymentTransactionForPayout({
        transferId: transfer.id,
        amountCents: netAmount,
        currency: 'mxn',
        destinationAccountId: provider.stripeAccountId!,
      });

      await updateProviderAfterPayout(provider.id, netAmount);

      successCount++;
      totalTransferred += netAmount;
      console.log(`  Success: transfer ${transfer.id} created`);
    } catch (error) {
      failCount++;
      const message = error instanceof Error ? error.message : 'Unknown error';
      console.error(`  Failed for provider ${provider.id}: ${message}`);
    }
  }

  console.log('Weekly payout processing complete:');
  console.log(`  Success: ${successCount}`);
  console.log(`  Failed: ${failCount}`);
  console.log(`  Total transferred: ${totalTransferred} cents ($${(totalTransferred / 100).toFixed(2)} MXN)`);

  const providersWithoutStripe = providers.filter((p) => {
    const hasBalance = (p.pendingPayoutCents ?? 0) > 0;
    const noStripeAccount = !p.stripeAccountId;
    return hasBalance && noStripeAccount;
  });

  if (providersWithoutStripe.length > 0) {
    console.log(`Warning: ${providersWithoutStripe.length} providers have pending balance but no Stripe Connect account`);
    for (const p of providersWithoutStripe) {
      console.log(`  Provider ${p.id}: ${p.pendingPayoutCents} cents pending`);
    }
  }
};
