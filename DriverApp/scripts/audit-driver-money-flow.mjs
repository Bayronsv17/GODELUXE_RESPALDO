#!/usr/bin/env node

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(__dirname, '..');

const DEFAULTS = {
  appsyncRegion: 'us-east-1',
  walletApiRegion: 'us-east-2',
  providerTableName: 'Provider-ighbnatywjdc3jucff2n4suz7u-dev',
  walletApiBaseUrl: 'https://nzx17tqoaf.execute-api.us-east-2.amazonaws.com',
};

const args = parseArgs(process.argv.slice(2));

if (args.help || (!args.orderId && !args.paymentIntentId)) {
  printHelp();
  process.exit(args.help ? 0 : 1);
}

const config = readAmplifyConfig();
const gqlEndpoint = args.graphqlEndpoint || config.aws_appsync_graphqlEndpoint;
const gqlApiKey = args.graphqlApiKey || process.env.APPSYNC_API_KEY || config.aws_appsync_apiKey;
const appsyncRegion = args.appsyncRegion || config.aws_appsync_region || DEFAULTS.appsyncRegion;
const walletApiRegion = args.walletApiRegion || DEFAULTS.walletApiRegion;
const walletApiBaseUrl = args.walletApiBaseUrl || DEFAULTS.walletApiBaseUrl;
const providerTableName = args.providerTableName || process.env.API_GODELUXE_PROVIDERTABLE_NAME || DEFAULTS.providerTableName;
const stripeSecretKey = args.stripeSecretKey || process.env.STRIPE_SECRET_KEY || '';

const report = {
  inputs: redact({
    orderId: args.orderId,
    paymentIntentId: args.paymentIntentId,
    driverUserId: args.driverUserId,
    connectedAccountId: args.connectedAccountId,
    gqlEndpoint,
    appsyncRegion,
    walletApiRegion,
    walletApiBaseUrl,
    providerTableName,
    logGroup: args.logGroup,
    lambdaName: args.lambdaName,
    hasStripeSecretKey: Boolean(stripeSecretKey),
  }),
  checks: [],
  evidence: {},
  risks: [],
  verdict: 'NEEDS_REVIEW',
};

await main();

async function main() {
  await checkOrder();
  await checkProvider();
  await checkWalletLambdaDeployment();
  await checkCloudWatchLogs();
  await checkStripe();
  decideVerdict();
  printReport(report);
}

async function checkOrder() {
  if (!args.orderId) {
    addCheck('AppSync order', 'SKIPPED', 'No orderId was provided.');
    return;
  }

  if (!gqlEndpoint || !gqlApiKey) {
    addCheck('AppSync order', 'WARN', 'Missing GraphQL endpoint or API key; cannot query AppSync.');
    return;
  }

  const query = /* GraphQL */ `
    query AuditOrder($id: ID!) {
      getOrder(id: $id) {
        id
        status
        carId
        userId
        fareTotal
        currency
        paymentIntentId
        paymentStatus
        createdAt
        car { id userId }
      }
    }
  `;

  const data = await graphql(query, { id: args.orderId });
  const order = data?.getOrder || null;
  report.evidence.order = order;

  if (!order) {
    addCheck('AppSync order', 'FAIL', `Order ${args.orderId} was not found.`);
    return;
  }

  if (order.status !== 'COMPLETED') {
    addCheck('AppSync order completed', 'FAIL', `Order status is ${order.status}, expected COMPLETED.`);
  } else {
    addCheck('AppSync order completed', 'PASS', 'Order is COMPLETED.');
  }

  const resolvedPi = args.paymentIntentId || order.paymentIntentId;
  if (!args.paymentIntentId && resolvedPi) {
    args.paymentIntentId = resolvedPi;
  }

  if (resolvedPi) {
    addCheck('Order paymentIntentId', 'PASS', `Order has paymentIntentId ${resolvedPi}.`);
  } else if (isCashStatus(order.paymentStatus)) {
    addCheck('Order paymentIntentId', 'PASS', `Order is explicitly cash-like: ${order.paymentStatus}.`);
  } else {
    addCheck('Order paymentIntentId', 'FAIL', 'Order has no paymentIntentId and is not explicitly cash.');
  }

  if (order.paymentStatus) {
    addCheck('Order paymentStatus', 'PASS', `Order paymentStatus is ${order.paymentStatus}.`);
  } else {
    addCheck('Order paymentStatus', 'WARN', 'Order paymentStatus is empty.');
  }

  if (!args.driverUserId && order.car?.userId) {
    args.driverUserId = order.car.userId;
  }
}

async function checkProvider() {
  if (!args.driverUserId) {
    addCheck('Provider', 'WARN', 'No driver userId available; pass --driver-user-id to verify provider/Connect account.');
    return;
  }

  if (!gqlEndpoint || !gqlApiKey) {
    addCheck('Provider', 'WARN', 'Missing GraphQL endpoint or API key; cannot query provider.');
    return;
  }

  const query = /* GraphQL */ `
    query AuditProvider($userId: ID!) {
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
  `;

  const data = await graphql(query, { userId: args.driverUserId });
  const provider = data?.providersByUserId?.items?.[0] || null;
  report.evidence.provider = provider;

  if (!provider) {
    addCheck('Provider', 'FAIL', `Provider for userId ${args.driverUserId} was not found.`);
    return;
  }

  if (provider.stripeAccountId) {
    args.connectedAccountId ||= provider.stripeAccountId;
    addCheck('Provider Connect account', 'PASS', `Provider has ${provider.stripeAccountId}.`);
  } else {
    addCheck('Provider Connect account', 'FAIL', 'Provider has no stripeAccountId.');
  }

  if (provider.stripePayoutsEnabled || provider.stripeChargesEnabled || provider.stripeAccountStatus === 'ACTIVE') {
    addCheck('Provider Stripe status', 'PASS', `Provider Stripe status is ${provider.stripeAccountStatus || 'enabled flags present'}.`);
  } else {
    addCheck('Provider Stripe status', 'WARN', 'Provider is not clearly ACTIVE/enabled in AppSync.');
  }
}

async function checkWalletLambdaDeployment() {
  const apiId = extractApiId(walletApiBaseUrl);
  if (!apiId) {
    addCheck('Wallet API discovery', 'WARN', `Could not extract API id from ${walletApiBaseUrl}.`);
    return;
  }

  const api = awsJson(['apigatewayv2', 'get-api', '--api-id', apiId, '--region', walletApiRegion]);
  if (!api.ok) {
    addCheck('Wallet API discovery', 'WARN', `AWS CLI could not read API ${apiId}: ${api.error}`);
    return;
  }

  report.evidence.walletApi = {
    ApiId: api.data.ApiId,
    Name: api.data.Name,
    ApiEndpoint: api.data.ApiEndpoint,
    ProtocolType: api.data.ProtocolType,
  };
  addCheck('Wallet API discovery', 'PASS', `Found API ${api.data.ApiId} (${api.data.Name || 'unnamed'}).`);

  const routes = awsJson(['apigatewayv2', 'get-routes', '--api-id', apiId, '--region', walletApiRegion]);
  const integrations = awsJson(['apigatewayv2', 'get-integrations', '--api-id', apiId, '--region', walletApiRegion]);
  if (!routes.ok || !integrations.ok) {
    addCheck('Wallet Lambda integration', 'WARN', 'Could not inspect routes/integrations from API Gateway.');
    return;
  }

  report.evidence.walletRoutes = (routes.data.Items || []).map(route => ({
    RouteKey: route.RouteKey,
    Target: route.Target,
  }));

  const integrationUris = (integrations.data.Items || []).map(i => i.IntegrationUri).filter(Boolean);
  const lambdaArns = integrationUris.filter(uri => uri.includes(':lambda:'));
  report.evidence.walletLambdaArns = lambdaArns;

  const inferredLambdaName = args.lambdaName || inferLambdaName(lambdaArns[0]);
  if (inferredLambdaName) {
    args.lambdaName = inferredLambdaName;
    addCheck('Wallet Lambda integration', 'PASS', `Inferred Lambda ${inferredLambdaName}.`);
  } else {
    addCheck('Wallet Lambda integration', 'WARN', 'Could not infer Lambda name; pass --lambda-name or --log-group.');
  }

  const hasWalletCaptureRoute = JSON.stringify(report.evidence.walletRoutes).includes('/wallet/capture') ||
    JSON.stringify(report.evidence.walletRoutes).includes('$default');
  const hasWalletTransferRoute = JSON.stringify(report.evidence.walletRoutes).includes('/wallet/transfer') ||
    JSON.stringify(report.evidence.walletRoutes).includes('$default');
  addCheck('API routes for wallet capture/transfer', hasWalletCaptureRoute && hasWalletTransferRoute ? 'PASS' : 'WARN',
    hasWalletCaptureRoute && hasWalletTransferRoute
      ? 'API routing can reach capture/transfer.'
      : 'Routes are not explicit; check $default integration or API Gateway mapping.');
}

async function checkCloudWatchLogs() {
  const paymentIntentId = args.paymentIntentId;
  const logGroup = args.logGroup || (args.lambdaName ? `/aws/lambda/${args.lambdaName}` : '');
  if (!paymentIntentId || !logGroup) {
    addCheck('CloudWatch logs', 'WARN', 'Need paymentIntentId and Lambda log group to search logs.');
    return;
  }

  const startTime = String(Date.now() - Number(args.logsLookbackMs || 24 * 60 * 60 * 1000));
  const patterns = [
    paymentIntentId,
    '[Wallet Capture]',
    '[Transfer]',
    'Cuenta Stripe no vinculada',
    'El PaymentIntent no tiene charge asociado',
  ];

  const found = {};
  for (const pattern of patterns) {
    const result = awsJson([
      'logs',
      'filter-log-events',
      '--log-group-name',
      logGroup,
      '--start-time',
      startTime,
      '--filter-pattern',
      pattern,
      '--limit',
      '20',
      '--region',
      walletApiRegion,
    ]);

    found[pattern] = result.ok
      ? (result.data.events || []).map(e => ({ timestamp: e.timestamp, message: e.message }))
      : { error: result.error };
  }

  report.evidence.cloudWatch = { logGroup, found };

  const text = JSON.stringify(found);
  if (text.includes('[Wallet Capture]') && text.includes('[Transfer]')) {
    addCheck('CloudWatch capture/transfer logs', 'PASS', 'Found wallet capture and transfer log evidence.');
  } else if (text.includes(paymentIntentId)) {
    addCheck('CloudWatch capture/transfer logs', 'WARN', 'Found paymentIntentId, but capture/transfer markers are incomplete.');
  } else {
    addCheck('CloudWatch capture/transfer logs', 'WARN', 'No matching wallet logs found in lookback window.');
  }
}

async function checkStripe() {
  if (!stripeSecretKey) {
    addCheck('Stripe API', 'WARN', 'STRIPE_SECRET_KEY not provided; use Stripe Dashboard manually or set env var.');
    return;
  }

  if (!args.paymentIntentId) {
    addCheck('Stripe PaymentIntent', 'SKIPPED', 'No paymentIntentId available.');
    return;
  }

  const pi = await stripeGet(`/v1/payment_intents/${encodeURIComponent(args.paymentIntentId)}`);
  report.evidence.stripePaymentIntent = stripeSummary(pi);

  if (pi.status === 'succeeded') {
    addCheck('Stripe PaymentIntent status', 'PASS', 'PaymentIntent is succeeded.');
  } else {
    addCheck('Stripe PaymentIntent status', 'FAIL', `PaymentIntent status is ${pi.status}.`);
  }

  const gross = Number(pi.amount_received || pi.amount || 0);
  const expectedDriverAmount = Math.round(gross * 0.80);
  report.evidence.expectedDriverAmountCents = expectedDriverAmount;

  const transfers = await stripeGet('/v1/transfers?limit=100');
  const matchingTransfers = (transfers.data || []).filter(t =>
    t.source_transaction === pi.latest_charge ||
    t.metadata?.orderId === args.orderId ||
    t.metadata?.paymentIntentId === args.paymentIntentId
  );
  report.evidence.stripeTransfers = matchingTransfers.map(stripeSummary);

  const exactTransfer = matchingTransfers.find(t =>
    t.amount === expectedDriverAmount &&
    (!args.connectedAccountId || t.destination === args.connectedAccountId)
  );

  if (exactTransfer) {
    addCheck('Stripe Connect transfer', 'PASS', `Found transfer ${exactTransfer.id} for ${exactTransfer.amount} cents.`);
    args.connectedAccountId ||= exactTransfer.destination;
  } else if (matchingTransfers.length > 0) {
    addCheck('Stripe Connect transfer', 'WARN', 'Found transfer(s), but amount or destination does not match expected 80%.');
  } else {
    addCheck('Stripe Connect transfer', 'FAIL', 'No matching Stripe transfer found for this PaymentIntent/order.');
  }

  if (args.connectedAccountId) {
    const balance = await stripeGet('/v1/balance', { 'Stripe-Account': args.connectedAccountId });
    report.evidence.connectedAccountBalance = balance;
    const available = sumMxn(balance.available);
    const pending = sumMxn(balance.pending);
    if (available + pending > 0) {
      addCheck('Connected account balance', 'PASS', `Connected account has MXN balance: available=${available}, pending=${pending}.`);
    } else {
      addCheck('Connected account balance', 'WARN', 'Connected account has no MXN available/pending balance right now.');
    }
  } else {
    addCheck('Connected account balance', 'WARN', 'No connected account id available.');
  }
}

async function graphql(query, variables) {
  const response = await fetch(gqlEndpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': gqlApiKey,
    },
    body: JSON.stringify({ query, variables }),
  });
  const payload = await response.json();
  if (!response.ok || payload.errors?.length) {
    throw new Error(JSON.stringify(payload.errors || payload));
  }
  return payload.data;
}

async function stripeGet(stripePath, extraHeaders = {}) {
  const response = await fetch(`https://api.stripe.com${stripePath}`, {
    method: 'GET',
    headers: {
      authorization: `Bearer ${stripeSecretKey}`,
      'stripe-version': '2024-06-20',
      ...extraHeaders,
    },
  });
  const payload = await response.json();
  if (!response.ok) {
    throw new Error(JSON.stringify(payload));
  }
  return payload;
}

function awsJson(parts) {
  const profileArgs = args.awsProfile ? ['--profile', args.awsProfile] : [];
  const result = spawnSync('aws', [...parts, ...profileArgs, '--output', 'json'], {
    encoding: 'utf8',
    shell: process.platform === 'win32',
  });
  if (result.status !== 0) {
    return { ok: false, error: (result.stderr || result.stdout || '').trim() || `aws exited ${result.status}` };
  }
  try {
    return { ok: true, data: JSON.parse(result.stdout || '{}') };
  } catch (error) {
    return { ok: false, error: `Invalid AWS JSON: ${error.message}` };
  }
}

function readAmplifyConfig() {
  const candidates = [
    path.join(appRoot, 'src', 'amplifyconfiguration.json'),
    path.join(appRoot, 'amplify', 'backend', 'amplify-meta.json'),
  ];
  for (const candidate of candidates) {
    try {
      const data = JSON.parse(readFileSync(candidate, 'utf8'));
      if (data.aws_appsync_graphqlEndpoint) return data;
      const api = data.api?.godeluxe?.output;
      if (api) {
        return {
          aws_appsync_graphqlEndpoint: api.GraphQLAPIEndpointOutput,
          aws_appsync_apiKey: api.GraphQLAPIKeyOutput,
          aws_appsync_region: DEFAULTS.appsyncRegion,
        };
      }
    } catch {}
  }
  return {};
}

function parseArgs(raw) {
  const parsed = {};
  for (let i = 0; i < raw.length; i += 1) {
    const token = raw[i];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    const next = raw[i + 1];
    if (!next || next.startsWith('--')) {
      parsed[key] = true;
    } else {
      parsed[key] = next;
      i += 1;
    }
  }
  return parsed;
}

function addCheck(name, status, detail) {
  report.checks.push({ name, status, detail });
}

function decideVerdict() {
  const hasFail = report.checks.some(c => c.status === 'FAIL');
  const hasWarn = report.checks.some(c => c.status === 'WARN');
  report.verdict = hasFail ? 'FAIL' : hasWarn ? 'NEEDS_REVIEW' : 'PASS';

  if (report.evidence.order?.paymentStatus === 'SUCCEEDED' && !report.evidence.stripeTransfers?.length) {
    report.risks.push('Payment was captured but no matching transfer was found. The driver may not have received funds.');
  }
  if (report.evidence.provider && !report.evidence.provider.stripeAccountId) {
    report.risks.push('Provider has no Stripe Connect account.');
  }
}

function printReport(value) {
  console.log(JSON.stringify(value, null, 2));
}

function printHelp() {
  console.log(`
Usage:
  npm run audit:driver-money -- --order-id ORDER_ID [options]
  npm run audit:driver-money -- --payment-intent-id PI_ID [options]

Options:
  --order-id <id>                 AppSync Order id.
  --payment-intent-id <pi_...>    Stripe PaymentIntent id.
  --driver-user-id <sub>          Cognito sub for the driver, if the order cannot resolve it.
  --connected-account-id <acct_>  Stripe Connect account id, if known.
  --lambda-name <name>            Wallet Lambda name for CloudWatch log discovery.
  --log-group <name>              Explicit CloudWatch log group.
  --aws-profile <profile>         AWS CLI profile.
  --wallet-api-base-url <url>     API Gateway base URL.
  --stripe-secret-key <sk_...>    Stripe secret key. Prefer STRIPE_SECRET_KEY env var.
  --logs-lookback-ms <number>     CloudWatch lookback window. Default: 24h.

Required tools for full audit:
  AWS CLI configured with access to API Gateway, CloudWatch, AppSync/DynamoDB.
  STRIPE_SECRET_KEY for Stripe API checks, or use Stripe Dashboard manually.
`);
}

function extractApiId(url) {
  const match = String(url).match(/^https:\/\/([a-z0-9]+)\.execute-api\./i);
  return match?.[1] || '';
}

function inferLambdaName(lambdaArn) {
  const match = String(lambdaArn || '').match(/function:([^:/]+)/);
  return match?.[1] || '';
}

function isCashStatus(status) {
  const normalized = String(status || '').toUpperCase();
  return normalized === 'NO_PAYMENT_INTENT' || normalized === 'CASH' || normalized === 'CASH_CAPTURED';
}

function sumMxn(rows = []) {
  return rows.filter(r => r.currency === 'mxn').reduce((sum, row) => sum + Number(row.amount || 0), 0);
}

function stripeSummary(object) {
  if (!object || typeof object !== 'object') return object;
  const keys = [
    'id',
    'object',
    'status',
    'amount',
    'amount_received',
    'currency',
    'latest_charge',
    'source_transaction',
    'destination',
    'created',
    'metadata',
  ];
  return Object.fromEntries(keys.filter(key => object[key] !== undefined).map(key => [key, object[key]]));
}

function redact(value) {
  const copy = JSON.parse(JSON.stringify(value));
  if (copy.stripeSecretKey) copy.stripeSecretKey = '[redacted]';
  return copy;
}
