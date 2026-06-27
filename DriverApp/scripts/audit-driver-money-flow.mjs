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
  walletApiBaseUrl: 'https://nzx17tqoaf.execute-api.us-east-2.amazonaws.com',
  providerTableName: 'Provider-ighbnatywjdc3jucff2n4suz7u-dev',
  orderTableName: 'Order-ighbnatywjdc3jucff2n4suz7u-dev',
  driverBalanceTableName: 'DriverBalance-ighbnatywjdc3jucff2n4suz7u-dev',
  driverBalanceMovementTableName: 'DriverBalanceMovement-ighbnatywjdc3jucff2n4suz7u-dev',
  platformFeeBps: 1200,
};

const CARD_PAYMENT_STATUSES = new Set([
  'AUTHORIZED',
  'PENDING_CAPTURE',
  'CAPTURED',
  'SUCCEEDED',
  'PROCESSING',
  'REQUIRES_CAPTURE',
]);

const CASH_PAYMENT_STATUSES = new Set([
  'CASH',
  'CASH_CAPTURED',
]);

const UNRESOLVED_PAYMENT_STATUSES = new Set([
  '',
  'PAYMENT_PENDING',
  'NO_PAYMENT_INTENT',
  'REQUIRES_PAYMENT_METHOD',
  'FAILED',
  'FAILED_CAPTURE',
  'NETWORK_TIMEOUT',
]);

const args = parseArgs(process.argv.slice(2));

if (args.help || (!args.orderId && !args.paymentIntentId && !args.carId)) {
  printHelp();
  process.exit(args.help ? 0 : 1);
}

const config = readAmplifyConfig();
const gqlEndpoint = args.graphqlEndpoint || config.aws_appsync_graphqlEndpoint;
const gqlApiKey = args.graphqlApiKey || process.env.APPSYNC_API_KEY || config.aws_appsync_apiKey;
const appsyncRegion = args.appsyncRegion || config.aws_appsync_region || DEFAULTS.appsyncRegion;
const walletApiRegion = args.walletApiRegion || DEFAULTS.walletApiRegion;
const walletApiBaseUrl = args.walletApiBaseUrl || DEFAULTS.walletApiBaseUrl;
const stripeSecretKey = args.stripeSecretKey || process.env.STRIPE_SECRET_KEY || '';

const tableNames = {
  provider: args.providerTableName || process.env.API_GODELUXE_PROVIDERTABLE_NAME || DEFAULTS.providerTableName,
  order: args.orderTableName || process.env.API_GODELUXE_ORDERTABLE_NAME || DEFAULTS.orderTableName,
  driverBalance: args.driverBalanceTableName || process.env.API_GODELUXE_DRIVERBALANCETABLE_NAME || DEFAULTS.driverBalanceTableName,
  driverBalanceMovement: args.driverBalanceMovementTableName || process.env.API_GODELUXE_DRIVERBALANCEMOVEMENTTABLE_NAME || DEFAULTS.driverBalanceMovementTableName,
};

const platformFeeBps = Number.parseInt(String(args.platformFeeBps || process.env.PLATFORM_FEE_BPS || DEFAULTS.platformFeeBps), 10);

const report = {
  inputs: redact({
    orderId: args.orderId,
    paymentIntentId: args.paymentIntentId,
    carId: args.carId,
    driverUserId: args.driverUserId,
    connectedAccountId: args.connectedAccountId,
    gqlEndpoint,
    appsyncRegion,
    walletApiRegion,
    walletApiBaseUrl,
    tableNames,
    platformFeeBps,
    cleanRun: Boolean(args.cleanRun),
    logGroup: args.logGroup,
    lambdaName: args.lambdaName,
    hasStripeSecretKey: Boolean(stripeSecretKey),
  }),
  checks: [],
  evidence: {},
  diagnosis: [],
  nextActions: [],
  verdict: 'NEEDS_REVIEW',
};

await main();

async function main() {
  await discoverLatestOrderByCar();
  await checkOrder();
  await checkProvider();
  await checkWalletDynamo();
  checkLocalClassificationRules();
  await checkPaymentIntentEndpoint();
  await checkWalletLambdaDeployment();
  await checkCloudWatchLogs();
  await checkStripe();
  decideVerdict();
  printReport(report);
}

async function discoverLatestOrderByCar() {
  if (args.orderId || !args.carId) return;

  if (!gqlEndpoint || !gqlApiKey) {
    addCheck('Latest order by car', 'WARN', 'Missing GraphQL endpoint or API key; cannot query ordersByCarCreatedAt.');
    return;
  }

  const query = /* GraphQL */ `
    query AuditLatestOrderByCar($carId: ID!, $limit: Int, $filter: ModelOrderFilterInput) {
      ordersByCarCreatedAt(carId: $carId, sortDirection: DESC, limit: $limit, filter: $filter) {
        items {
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
    }
  `;

  const filter = args.completedOnly ? { status: { eq: 'COMPLETED' } } : null;
  const data = await graphql(query, {
    carId: args.carId,
    limit: Number.parseInt(String(args.latestLimit || 10), 10) || 10,
    filter,
  });
  const items = data?.ordersByCarCreatedAt?.items?.filter(Boolean) || [];
  report.evidence.latestOrdersByCar = items.map(compactOrder);

  if (!items.length) {
    addCheck('Latest order by car', 'FAIL', `No orders found for carId ${args.carId}.`);
    return;
  }

  const selected = items[0];
  args.orderId = selected.id;
  addCheck('Latest order by car', 'PASS', `Selected newest${args.completedOnly ? ' completed' : ''} order ${selected.id}.`);
}

async function checkOrder() {
  if (!args.orderId) {
    addCheck('AppSync order', 'SKIPPED', 'No orderId was provided or discovered.');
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

  if (!args.carId && order.carId) args.carId = order.carId;
  if (!args.driverUserId && order.car?.userId) args.driverUserId = order.car.userId;
  if (!args.paymentIntentId && order.paymentIntentId) args.paymentIntentId = order.paymentIntentId;

  if (order.status !== 'COMPLETED') {
    addCheck('Order completed', 'WARN', `Order status is ${order.status}; movement may not exist yet.`);
  } else {
    addCheck('Order completed', 'PASS', 'Order is COMPLETED.');
  }

  const classification = classifyPayment(order);
  report.evidence.expectedPayment = classification;

  if (classification.method === 'CARD') {
    addCheck('Payment classification', 'PASS', classification.reason);
  } else if (classification.method === 'CASH') {
    addCheck('Payment classification', 'PASS', classification.reason);
  } else {
    addCheck('Payment classification', 'WARN', classification.reason);
    report.diagnosis.push('Payment method is unresolved on the Order. The driver cannot safely create a card or cash balance movement yet.');
  }

  if (!order.paymentIntentId && classification.method !== 'CASH') {
    report.nextActions.push('Trace why the client/backend did not save paymentIntentId before the driver completed this order.');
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

async function checkWalletDynamo() {
  const order = report.evidence.order;
  if (!order?.id) {
    addCheck('Wallet DynamoDB', 'SKIPPED', 'No order available for DriverBalanceMovement lookup.');
    return;
  }

  const expected = report.evidence.expectedPayment || classifyPayment(order);
  const expectedMovementId = `settle:${order.id}`;
  const movementLookup = await getDriverBalanceMovement(expectedMovementId);
  const movement = movementLookup.item;
  report.evidence.driverBalanceMovement = movement || null;

  if (!movementLookup.ok) {
    addCheck('DriverBalanceMovement lookup', 'WARN', movementLookup.error);
  } else if (!movement && expected.method === 'PENDING') {
    addCheck('DriverBalanceMovement', 'PASS', 'No movement exists for unresolved payment, as expected.');
  } else if (!movement) {
    addCheck('DriverBalanceMovement', 'FAIL', `Missing movement ${expectedMovementId} for ${expected.method} order.`);
    report.nextActions.push('Check /wallet/capture logs and settleWalletTrip errors for this order.');
  } else {
    addCheck('DriverBalanceMovement exists', 'PASS', `Found ${movement.id}.`);
    validateMovement(order, movement, expected);
  }

  const balanceId = movement?.balanceId || (args.driverUserId && order.createdAt ? getBalanceId(args.driverUserId, getWeekStart(order.createdAt)) : '');
  if (!balanceId) {
    addCheck('DriverBalance lookup', 'WARN', 'Could not infer balanceId without movement, driverUserId, and order.createdAt.');
    return;
  }

  const balanceLookup = await getDriverBalance(balanceId);
  const balance = balanceLookup.item;
  report.evidence.driverBalance = balance || null;

  if (!balanceLookup.ok) {
    addCheck('DriverBalance lookup', 'WARN', balanceLookup.error);
  } else if (!balance) {
    if (expected.method === 'PENDING') {
      addCheck('DriverBalance', 'PASS', 'No weekly balance found for unresolved payment.');
    } else {
      addCheck('DriverBalance', 'FAIL', `Missing DriverBalance ${balanceId}.`);
    }
  } else {
    addCheck('DriverBalance exists', 'PASS', `Found ${balance.id}.`);
    validateBalance(balance, movement, expected);
  }
}

async function getDriverBalanceMovement(id) {
  if (gqlEndpoint && gqlApiKey) {
    try {
      const query = /* GraphQL */ `
        query AuditDriverBalanceMovement($id: ID!) {
          getDriverBalanceMovement(id: $id) {
            id
            providerUserId
            balanceId
            weekStart
            orderId
            movementType
            paymentMethod
            grossCents
            platformFeeCents
            netCents
            saldoTarjetaDeltaCents
            comisionEfectivoDeltaCents
            balanceGeneralDeltaCents
            idempotencyKey
            currency
            occurredAt
            createdAt
          }
        }
      `;
      const data = await graphql(query, { id });
      return { ok: true, item: data?.getDriverBalanceMovement || null };
    } catch (error) {
      return { ok: false, item: null, error: `GraphQL getDriverBalanceMovement failed: ${error.message}` };
    }
  }

  const result = dynamodbGetItem(tableNames.driverBalanceMovement, { id: { S: id } });
  return {
    ok: result.ok,
    item: result.ok ? unmarshallItem(result.data.Item) : null,
    error: result.error,
  };
}

async function getDriverBalance(id) {
  if (gqlEndpoint && gqlApiKey) {
    try {
      const query = /* GraphQL */ `
        query AuditDriverBalance($id: ID!) {
          getDriverBalance(id: $id) {
            id
            providerUserId
            weekStart
            saldoTarjetaCents
            comisionEfectivoPendienteCents
            balanceGeneralCents
            isBlocked
            lastMovementAt
          }
        }
      `;
      const data = await graphql(query, { id });
      return { ok: true, item: data?.getDriverBalance || null };
    } catch (error) {
      return { ok: false, item: null, error: `GraphQL getDriverBalance failed: ${error.message}` };
    }
  }

  const result = dynamodbGetItem(tableNames.driverBalance, { id: { S: id } });
  return {
    ok: result.ok,
    item: result.ok ? unmarshallItem(result.data.Item) : null,
    error: result.error,
  };
}

function validateMovement(order, movement, expected) {
  const money = expectedMoney(order);
  const method = String(movement.paymentMethod || '').toUpperCase();

  if (method !== expected.method) {
    addCheck('Movement paymentMethod', 'FAIL', `Expected ${expected.method}, got ${method || '<empty>'}.`);
  } else {
    addCheck('Movement paymentMethod', 'PASS', `Movement is ${method}.`);
  }

  if (expected.method === 'CARD') {
    expectNumber('Movement saldoTarjetaDeltaCents', movement.saldoTarjetaDeltaCents, money.netCents);
    expectNumber('Movement comisionEfectivoDeltaCents', movement.comisionEfectivoDeltaCents, 0);
    expectNumber('Movement balanceGeneralDeltaCents', movement.balanceGeneralDeltaCents, money.netCents);
  } else if (expected.method === 'CASH') {
    expectNumber('Movement saldoTarjetaDeltaCents', movement.saldoTarjetaDeltaCents, 0);
    expectNumber('Movement comisionEfectivoDeltaCents', movement.comisionEfectivoDeltaCents, money.platformFeeCents);
    expectNumber('Movement balanceGeneralDeltaCents', movement.balanceGeneralDeltaCents, -money.platformFeeCents);
  }

  report.evidence.expectedMovementAmounts = money;
}

function validateBalance(balance, movement, expected) {
  if (movement?.balanceId && movement.balanceId !== balance.id) {
    addCheck('Balance linkage', 'FAIL', `Movement balanceId ${movement.balanceId} does not match balance ${balance.id}.`);
  } else if (movement?.balanceId) {
    addCheck('Balance linkage', 'PASS', 'Movement points to this weekly balance.');
  }

  if (!args.cleanRun || !movement || expected.method === 'PENDING') {
    return;
  }

  const money = report.evidence.expectedMovementAmounts;
  if (!money) return;

  if (expected.method === 'CARD') {
    expectNumber('Clean balance saldoTarjetaCents', balance.saldoTarjetaCents, money.netCents);
    expectNumber('Clean balance comisionEfectivoPendienteCents', balance.comisionEfectivoPendienteCents, 0);
    expectNumber('Clean balance balanceGeneralCents', balance.balanceGeneralCents, money.netCents);
  } else if (expected.method === 'CASH') {
    expectNumber('Clean balance saldoTarjetaCents', balance.saldoTarjetaCents, 0);
    expectNumber('Clean balance comisionEfectivoPendienteCents', balance.comisionEfectivoPendienteCents, money.platformFeeCents);
    expectNumber('Clean balance balanceGeneralCents', balance.balanceGeneralCents, -money.platformFeeCents);
  }
}

function checkLocalClassificationRules() {
  const walletService = readOptional(path.join(appRoot, 'src', 'services', 'walletService.ts'));
  const lambda = readOptional(path.join(appRoot, 'backend-lambdas', 'stripe-wallet', 'index.js'));

  const badUnresolvedCash = /REQUIRES_PAYMENT_METHOD[\s\S]{0,120}PAYMENT_PENDING[\s\S]{0,120}NO_PAYMENT_INTENT[\s\S]{0,160}return ['"]CASH['"]/;
  const badCapturedCash = /status\s*={2,3}\s*['"]CAPTURED['"][\s\S]{0,80}return ['"]CASH['"]/;

  if (!walletService) {
    addCheck('Local walletService rules', 'WARN', 'Could not read src/services/walletService.ts.');
  } else if (badUnresolvedCash.test(walletService) || badCapturedCash.test(walletService)) {
    addCheck('Local walletService rules', 'FAIL', 'Local walletService still maps unresolved/card-like statuses to CASH.');
  } else {
    addCheck('Local walletService rules', 'PASS', 'Local walletService keeps unresolved payments pending and card-like statuses as card.');
  }

  if (!lambda) {
    addCheck('Local lambda rules', 'WARN', 'Could not read backend-lambdas/stripe-wallet/index.js.');
  } else if (badUnresolvedCash.test(lambda) || badCapturedCash.test(lambda)) {
    addCheck('Local lambda rules', 'FAIL', 'Local stripe-wallet lambda still maps unresolved/card-like statuses to CASH.');
  } else {
    addCheck('Local lambda rules', 'PASS', 'Local stripe-wallet lambda keeps unresolved payments unresolved and card-like statuses as card.');
  }
}

async function checkPaymentIntentEndpoint() {
  if (!walletApiBaseUrl) {
    addCheck('PaymentIntent endpoint', 'WARN', 'Missing wallet API base URL; cannot probe /wallet/payment-intent.');
    return;
  }

  const probeOrderId = `route-probe-${Date.now()}`;
  const endpoint = `${walletApiBaseUrl.replace(/\/+$/, '')}/wallet/payment-intent`;

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${fakeJwt({ sub: 'audit-route-probe' })}`,
      },
      body: JSON.stringify({ orderId: probeOrderId }),
    });

    const payload = await response.json().catch(() => ({}));
    report.evidence.paymentIntentEndpointProbe = {
      endpoint,
      status: response.status,
      body: payload,
    };

    if (response.status === 404 && String(payload.error || '').toLowerCase().includes('viaje no encontrado')) {
      addCheck('PaymentIntent endpoint', 'PASS', '/wallet/payment-intent is deployed and reaches the order lookup.');
      return;
    }

    if (response.status === 404 && String(payload.error || '').toLowerCase().includes('ruta no encontrada')) {
      addCheck('PaymentIntent endpoint', 'FAIL', '/wallet/payment-intent is not deployed in the live wallet Lambda.');
      report.nextActions.push('Deploy backend-lambdas/stripe-wallet so /wallet/payment-intent is available in the live API.');
      return;
    }

    if (response.status === 401 || response.status === 403) {
      addCheck('PaymentIntent endpoint', 'WARN', `/wallet/payment-intent is reachable but returned auth status ${response.status}.`);
      return;
    }

    if (response.status >= 500) {
      addCheck('PaymentIntent endpoint', 'FAIL', `/wallet/payment-intent returned ${response.status}: ${payload.error || 'server error'}.`);
      report.nextActions.push('Check wallet Lambda logs and STRIPE_SECRET_KEY configuration for /wallet/payment-intent.');
      return;
    }

    addCheck('PaymentIntent endpoint', 'WARN', `/wallet/payment-intent returned unexpected status ${response.status}.`);
  } catch (error) {
    addCheck('PaymentIntent endpoint', 'WARN', `Could not probe /wallet/payment-intent: ${error.message}`);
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

  const captureReachable = JSON.stringify(report.evidence.walletRoutes).includes('/wallet/capture') ||
    JSON.stringify(report.evidence.walletRoutes).includes('$default');
  const settleReachable = JSON.stringify(report.evidence.walletRoutes).includes('/wallet/trips/settle') ||
    JSON.stringify(report.evidence.walletRoutes).includes('$default');
  addCheck('API routes for wallet capture/settle', captureReachable && settleReachable ? 'PASS' : 'WARN',
    captureReachable && settleReachable
      ? 'API routing can reach capture and trip settlement.'
      : 'Routes are not explicit; check $default integration or API Gateway mapping.');

  if (args.lambdaName) {
    const configResult = awsJson(['lambda', 'get-function-configuration', '--function-name', args.lambdaName, '--region', walletApiRegion]);
    if (configResult.ok) {
      report.evidence.walletLambdaConfiguration = {
        FunctionName: configResult.data.FunctionName,
        LastModified: configResult.data.LastModified,
        Runtime: configResult.data.Runtime,
        CodeSha256: configResult.data.CodeSha256,
      };
      addCheck('Wallet Lambda deployed metadata', 'PASS', `Lambda last modified ${configResult.data.LastModified}.`);
    } else {
      addCheck('Wallet Lambda deployed metadata', 'WARN', configResult.error);
    }
  }
}

async function checkCloudWatchLogs() {
  const logGroup = args.logGroup || (args.lambdaName ? `/aws/lambda/${args.lambdaName}` : '');
  const patterns = [
    args.orderId,
    args.paymentIntentId,
    '[Wallet Capture]',
    'Movimiento semanal registrado',
    'PAYMENT_METHOD_NOT_RESOLVED',
    'Metodo de pago aun no resuelto',
  ].filter(Boolean);

  if (!logGroup || !patterns.length) {
    addCheck('CloudWatch logs', 'WARN', 'Need lambdaName/logGroup and orderId/paymentIntentId to search logs.');
    return;
  }

  const startTime = String(Date.now() - Number(args.logsLookbackMs || 24 * 60 * 60 * 1000));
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
  if (args.orderId && text.includes(args.orderId) && text.includes('Movimiento semanal registrado')) {
    addCheck('CloudWatch settlement logs', 'PASS', 'Found capture/settlement evidence for this order.');
  } else if (text.includes('PAYMENT_METHOD_NOT_RESOLVED') || text.includes('Metodo de pago aun no resuelto')) {
    addCheck('CloudWatch settlement logs', 'FAIL', 'Lambda logged unresolved payment method for this order.');
  } else if (args.orderId && text.includes(args.orderId)) {
    addCheck('CloudWatch settlement logs', 'WARN', 'Found orderId in logs, but settlement evidence is incomplete.');
  } else {
    addCheck('CloudWatch settlement logs', 'WARN', 'No matching wallet logs found in lookback window.');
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

  if (pi.metadata?.orderId && !args.orderId) {
    args.orderId = pi.metadata.orderId;
  }

  if (pi.status === 'succeeded') {
    addCheck('Stripe PaymentIntent status', 'PASS', 'PaymentIntent is succeeded.');
  } else {
    addCheck('Stripe PaymentIntent status', 'FAIL', `PaymentIntent status is ${pi.status}.`);
  }

  if (args.connectedAccountId) {
    const balance = await stripeGet('/v1/balance', { 'Stripe-Account': args.connectedAccountId });
    report.evidence.connectedAccountBalance = balance;
    addCheck('Connected account balance lookup', 'PASS', `Read Stripe Connect balance for ${args.connectedAccountId}.`);
  } else {
    addCheck('Connected account balance lookup', 'WARN', 'No connected account id available.');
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

function dynamodbGetItem(tableName, key) {
  return awsJson([
    'dynamodb',
    'get-item',
    '--table-name',
    tableName,
    '--key',
    JSON.stringify(key),
    '--region',
    appsyncRegion,
  ]);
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

function classifyPayment(order) {
  const paymentIntentId = String(order?.paymentIntentId || '').trim();
  const paymentStatus = normalize(order?.paymentStatus);
  const paymentProvider = normalize(order?.paymentProvider);

  if (paymentIntentId) {
    return { method: 'CARD', reason: `Order has paymentIntentId ${paymentIntentId}.` };
  }
  if (paymentProvider === 'CASH' || CASH_PAYMENT_STATUSES.has(paymentStatus)) {
    return { method: 'CASH', reason: `Order is explicitly cash-like: ${paymentStatus || paymentProvider}.` };
  }
  if ((paymentProvider === 'STRIPE' || !paymentProvider) && CARD_PAYMENT_STATUSES.has(paymentStatus)) {
    return { method: 'CARD', reason: `Order has card-like paymentStatus ${paymentStatus}.` };
  }
  if (UNRESOLVED_PAYMENT_STATUSES.has(paymentStatus)) {
    return { method: 'PENDING', reason: `Order payment method is unresolved (${paymentStatus || '<empty>'}).` };
  }
  return { method: 'PENDING', reason: `Order payment method is unknown (${paymentStatus || '<empty>'}).` };
}

function expectedMoney(order) {
  const grossCents = Math.round((Number(order?.fareTotal) || 0) * 100);
  const platformFeeCents = Math.round((grossCents * platformFeeBps) / 10000);
  return {
    grossCents,
    platformFeeCents,
    netCents: Math.max(0, grossCents - platformFeeCents),
    platformFeeBps,
  };
}

function expectNumber(name, actual, expected) {
  const normalizedActual = Number(actual || 0);
  if (normalizedActual === expected) {
    addCheck(name, 'PASS', `${normalizedActual} matches expected.`);
  } else {
    addCheck(name, 'FAIL', `Expected ${expected}, got ${normalizedActual}.`);
  }
}

function normalize(value) {
  return String(value || '').trim().toUpperCase();
}

function fakeJwt(payload) {
  const header = { alg: 'none', typ: 'JWT' };
  return `${base64urlJson(header)}.${base64urlJson(payload)}.`;
}

function base64urlJson(value) {
  return Buffer
    .from(JSON.stringify(value), 'utf8')
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function getWeekStart(value) {
  const date = value ? new Date(value) : new Date();
  const day = date.getUTCDay();
  const diff = (day + 6) % 7;
  date.setUTCDate(date.getUTCDate() - diff);
  date.setUTCHours(0, 0, 0, 0);
  return date.toISOString();
}

function getBalanceId(providerUserId, weekStart) {
  return `${providerUserId}#${weekStart.slice(0, 10)}`;
}

function compactOrder(order) {
  return {
    id: order.id,
    status: order.status,
    carId: order.carId,
    fareTotal: order.fareTotal,
    paymentIntentId: order.paymentIntentId,
    paymentStatus: order.paymentStatus,
    createdAt: order.createdAt,
  };
}

function unmarshallItem(item) {
  if (!item) return null;
  return Object.fromEntries(Object.entries(item).map(([key, value]) => [key, unmarshallValue(value)]));
}

function unmarshallValue(value) {
  if (value.S !== undefined) return value.S;
  if (value.N !== undefined) return Number(value.N);
  if (value.BOOL !== undefined) return Boolean(value.BOOL);
  if (value.NULL !== undefined) return null;
  if (value.L !== undefined) return value.L.map(unmarshallValue);
  if (value.M !== undefined) return unmarshallItem(value.M);
  if (value.SS !== undefined) return value.SS;
  if (value.NS !== undefined) return value.NS.map(Number);
  return value;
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

function readOptional(filePath) {
  try {
    return readFileSync(filePath, 'utf8');
  } catch {
    return '';
  }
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

  const expected = report.evidence.expectedPayment;
  const movement = report.evidence.driverBalanceMovement;
  if (expected?.method === 'PENDING' && !movement) {
    report.diagnosis.push('The new trip is behaving as unresolved: no balance movement should appear until paymentIntentId or explicit CASH is present.');
  }
  if (expected?.method === 'CARD' && !movement) {
    report.diagnosis.push('The order looks like card, but no DriverBalanceMovement exists. Focus on /wallet/capture and settleTripFinancials.');
  }
  if (expected?.method === 'CASH' && !movement) {
    report.diagnosis.push('The order looks like cash, but no DriverBalanceMovement exists. Focus on settleWalletTrip from the driver app.');
  }
  if (report.evidence.order?.paymentStatus === 'PAYMENT_PENDING' && !report.evidence.order?.paymentIntentId) {
    report.nextActions.push('Inspect the client app/payment creation path: this order never received a Stripe PaymentIntent.');
  }
}

function printReport(value) {
  console.log(JSON.stringify(value, null, 2));
}

function printHelp() {
  console.log(`
Usage:
  npm run audit:driver-money -- --car-id CAR_ID [--completed-only] [--clean-run]
  npm run audit:driver-money -- --order-id ORDER_ID [--clean-run]
  npm run audit:driver-money -- --payment-intent-id PI_ID [options]

Core options:
  --car-id <id>                              Select latest order through ordersByCarCreatedAt.
  --completed-only                          When using --car-id, only consider completed orders.
  --latest-limit <number>                   Number of recent car orders to fetch. Default: 10.
  --order-id <id>                           AppSync Order id to audit.
  --payment-intent-id <pi_...>              Stripe PaymentIntent id.
  --driver-user-id <sub>                    Cognito sub for the driver if order cannot resolve it.
  --clean-run                               Expect DriverBalance to contain only this test movement.

AWS/AppSync options:
  --aws-profile <profile>                   AWS CLI profile.
  --graphql-endpoint <url>                  Override AppSync GraphQL endpoint.
  --graphql-api-key <key>                   Override AppSync API key.
  --appsync-region <region>                 DynamoDB/AppSync region. Default: ${DEFAULTS.appsyncRegion}.
  --wallet-api-region <region>              Wallet API/Lambda region. Default: ${DEFAULTS.walletApiRegion}.
  --wallet-api-base-url <url>               API Gateway base URL.
  --lambda-name <name>                      Wallet Lambda name for metadata/log discovery.
  --log-group <name>                        Explicit CloudWatch log group.
  --logs-lookback-ms <number>               CloudWatch lookback window. Default: 24h.

Table options:
  --driver-balance-table-name <name>         DriverBalance table.
  --driver-balance-movement-table-name <n>   DriverBalanceMovement table.
  --platform-fee-bps <number>               Fee basis points. Default: ${DEFAULTS.platformFeeBps}.

Stripe options:
  --connected-account-id <acct_>            Stripe Connect account id, if known.
  --stripe-secret-key <sk_...>              Prefer STRIPE_SECRET_KEY env var.

What this verifies:
  Order -> payment classification -> DriverBalanceMovement -> DriverBalance -> Lambda/log evidence.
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

function redact(value) {
  const copy = JSON.parse(JSON.stringify(value));
  if (copy.stripeSecretKey) copy.stripeSecretKey = '[redacted]';
  if (copy.graphqlApiKey) copy.graphqlApiKey = '[redacted]';
  return copy;
}
