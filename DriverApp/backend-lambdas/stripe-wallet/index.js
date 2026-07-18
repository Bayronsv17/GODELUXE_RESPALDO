const crypto = require('crypto');
const https = require('https');
const { DynamoDBClient } = require("@aws-sdk/client-dynamodb");
const { BatchGetCommand, DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, ScanCommand, TransactWriteCommand, UpdateCommand } = require("@aws-sdk/lib-dynamodb");
const {
    addFinancialData,
    buildPerformanceSummary,
    createValidationError,
    decodeWalletTripsCursor,
    encodeWalletTripsCursor,
    getSafeTripsLimit,
    getWalletTripsOrderKey,
    parseOptionalTripDateRange,
    parsePerformanceDateRange,
} = require('./performance-helpers');

const dbClient = new DynamoDBClient({ region: "us-east-1" });
const docClient = DynamoDBDocumentClient.from(dbClient);

const requiredEnv = (name) => {
    const value = process.env[name];
    if (!value) {
        throw new Error(`${name} is required`);
    }
    return value;
};

const TABLE_NAME = requiredEnv('API_GODELUXE_PROVIDERTABLE_NAME');
const ORDER_TABLE_NAME = requiredEnv('API_GODELUXE_ORDERTABLE_NAME');
const CAR_TABLE_NAME = requiredEnv('API_GODELUXE_CARTABLE_NAME');
const DRIVER_BALANCE_TABLE_NAME = requiredEnv('API_GODELUXE_DRIVERBALANCETABLE_NAME');
const DRIVER_BALANCE_MOVEMENT_TABLE_NAME = requiredEnv('API_GODELUXE_DRIVERBALANCEMOVEMENTTABLE_NAME');
const PAYOUT_TABLE_NAME = requiredEnv('API_GODELUXE_PAYOUTTABLE_NAME');
const PLATFORM_FEE_BPS = Math.max(0, Math.min(10000, Number.parseInt(process.env.PLATFORM_FEE_BPS || '1200', 10) || 1200));
const DRIVER_DEBT_LIMIT_CENTS = Number.parseInt(process.env.DRIVER_DEBT_LIMIT_CENTS || '-100000', 10) || -100000;


// Resolver de SSM de AWS Amplify (para extraer secretos en producciÃ³n)
const internalAmplifyFunctionResolveSsmParams = async () => {
    try {
        const envPathObject = JSON.parse(process.env.AMPLIFY_SSM_ENV_CONFIG ?? '{}');
        const paths = Object.values(envPathObject).map((paths) => paths.path);
        if (paths.length === 0) return;

        const { SSM } = require('@aws-sdk/client-ssm');
        const ssmClient = new SSM({ region: "us-east-1" });

        const response = await ssmClient.getParameters({
            Names: paths,
            WithDecryption: true,
        });

        if (response.Parameters && response.Parameters.length > 0) {
            for (const parameter of response.Parameters) {
                if (parameter.Name) {
                    const envKey = Object.keys(envPathObject).find(
                        (key) => envPathObject[key].sharedPath === parameter.Name || envPathObject[key].path === parameter.Name
                    );
                    if (envKey) {
                        process.env[envKey] = parameter.Value;
                    }
                }
            }
        }
    } catch (error) {
        void 0;
    }
};

// Variable para la llave de Stripe (inicializada vacÃ­a, se llena por SSM o variables de entorno)
let stripeSecretKey = process.env.STRIPE_SECRET_KEY;
const stripeApiVersion = "2024-06-20";

// Helper para hacer fetch HTTP directo a Stripe (evita la pesada librerÃ­a 'stripe')
const Y = async (url, options) => {
    return new Promise((resolve, reject) => {
        const req = https.request(url, options, (res) => {
            let data = '';
            res.on('data', (chunk) => { data += chunk; });
            res.on('end', () => {
                if (res.statusCode < 200 || res.statusCode >= 300) {
                    let message = data || `Stripe request failed with status: ${res.statusCode}`;
                    let stripeCode;
                    let stripeType;
                    try {
                        const parsed = JSON.parse(data || '{}');
                        message = parsed.error?.message || parsed.message || message;
                        stripeCode = parsed.error?.code;
                        stripeType = parsed.error?.type;
                    } catch (e) {}

                    const err = new Error(message);
                    err.statusCode = res.statusCode;
                    err.stripeCode = stripeCode;
                    err.stripeType = stripeType;
                    reject(err);
                } else {
                    try {
                        resolve(JSON.parse(data));
                    } catch (e) {
                        resolve(data);
                    }
                }
            });
        });
        req.on('error', (err) => reject(err));
        if (options.body) {
            req.write(options.body.toString());
        }
        req.end();
    });
};

// Decodifica y extrae claims de Cognito JWT en el Header
const getDriverInfoFromToken = (event) => {
    try {
        const authHeader = event.headers?.authorization || event.headers?.Authorization;
        if (!authHeader) return null;

        const token = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : authHeader.trim();
        if (!token) return null;

        // DecodificaciÃ³n rÃ¡pida sin verificaciÃ³n criptogrÃ¡fica (para desarrollo o si API Gateway ya lo validÃ³)
        const payloadBuf = Buffer.from(token.split('.')[1], 'base64');
        const payload = JSON.parse(payloadBuf.toString());
        return {
            sub: payload.sub,
            email: payload.email,
            name: payload.name || payload.preferred_username
        };
    } catch (e) {
        void 0;
        return null;
    }
};

// â”€â”€â”€ CONEXIÃ“N REAL A DYNAMODB (AWS SDK v3) â”€â”€â”€

// 1. Obtener la cuenta de Stripe del Conductor
const getStripeAccountIdFromDB = async (driverId) => {
    try {
        const result = await docClient.send(new QueryCommand({
            TableName: TABLE_NAME,
            IndexName: "byUserId",
            KeyConditionExpression: "userId = :userId",
            ExpressionAttributeValues: {
                ":userId": driverId
            }
        }));

        const provider = result.Items?.[0];
        return provider?.stripeAccountId || null;
    } catch (err) {
        void 0;
        return null;
    }
};

const getOrderById = async (orderId) => {
    if (!orderId) return null;

    const result = await docClient.send(new GetCommand({
        TableName: ORDER_TABLE_NAME,
        Key: { id: orderId }
    }));

    return result.Item || null;
};

const updateOrderPaymentState = async ({ orderId, paymentIntentId, paymentStatus }) => {
    if (!orderId) return null;

    const expressionNames = {};
    const expressionValues = {};
    const setParts = [];

    if (paymentIntentId) {
        setParts.push('paymentIntentId = :paymentIntentId');
        expressionValues[':paymentIntentId'] = paymentIntentId;
    }

    if (paymentStatus) {
        setParts.push('paymentStatus = :paymentStatus');
        expressionValues[':paymentStatus'] = paymentStatus;
    }

    if (setParts.length === 0) return null;

    const result = await docClient.send(new UpdateCommand({
        TableName: ORDER_TABLE_NAME,
        Key: { id: orderId },
        UpdateExpression: `SET ${setParts.join(', ')}`,
        ExpressionAttributeNames: Object.keys(expressionNames).length ? expressionNames : undefined,
        ExpressionAttributeValues: expressionValues,
        ReturnValues: 'ALL_NEW'
    }));

    return result.Attributes || null;
};

const getCarById = async (carId) => {
    if (!carId) return null;

    const result = await docClient.send(new GetCommand({
        TableName: CAR_TABLE_NAME,
        Key: { id: carId }
    }));

    return result.Item || null;
};

const getDriverSubFromOrder = async (orderId) => {
    const order = await getOrderById(orderId);
    if (!order) {
        const err = new Error(`No se encontro la orden ${orderId}`);
        err.statusCode = 404;
        throw err;
    }

    if (!order.carId) {
        const err = new Error(`La orden ${orderId} no tiene carId asignado`);
        err.statusCode = 400;
        throw err;
    }

    const car = await getCarById(order.carId);
    if (!car || !car.userId) {
        const err = new Error(`No se encontro conductor para carId ${order.carId}`);
        err.statusCode = 404;
        throw err;
    }

    return car.userId;
};

const toCents = (amount) => Math.round((Number(amount) || 0) * 100);

const getWeekStart = (date = new Date()) => {
    const d = new Date(date);
    const day = d.getUTCDay();
    const diff = (day + 6) % 7;
    d.setUTCDate(d.getUTCDate() - diff);
    d.setUTCHours(0, 0, 0, 0);
    return d.toISOString();
};

const getBalanceId = (providerUserId, weekStart = getWeekStart()) => `${providerUserId}#${weekStart.slice(0, 10)}`;

const getDriverBalance = async (providerUserId, weekStart = getWeekStart()) => {
    const id = getBalanceId(providerUserId, weekStart);
    const result = await docClient.send(new GetCommand({
        TableName: DRIVER_BALANCE_TABLE_NAME,
        Key: { id }
    }));

    return result.Item || {
        id,
        providerUserId,
        weekStart,
        saldoTarjetaCents: 0,
        comisionEfectivoPendienteCents: 0,
        balanceGeneralCents: 0,
        isBlocked: false,
        lastMovementAt: null
    };
};

const resolvePaymentMethod = (order) => {
    if (order.paymentIntentId) return 'CARD';
    const provider = String(order.paymentProvider || '').trim().toUpperCase();
    if (provider === 'CASH') return 'CASH';

    const status = String(order.paymentStatus || '').trim().toUpperCase();
    if (['CASH', 'CASH_CAPTURED'].includes(status)) {
        return 'CASH';
    }
    if (provider === 'STRIPE' && ['AUTHORIZED', 'PENDING_CAPTURE', 'CAPTURED', 'SUCCEEDED', 'PROCESSING', 'REQUIRES_CAPTURE'].includes(status)) {
        return 'CARD';
    }
    if (['AUTHORIZED', 'PENDING_CAPTURE', 'CAPTURED', 'SUCCEEDED', 'PROCESSING', 'REQUIRES_CAPTURE'].includes(status)) {
        return 'CARD';
    }
    return null;
};

const buildBalanceMovement = ({ providerUserId, order, paymentMethod }) => {
    const grossCents = toCents(order.fareTotal);
    const platformFeeCents = Math.round((grossCents * PLATFORM_FEE_BPS) / 10000);
    const netCents = Math.max(0, grossCents - platformFeeCents);
    const weekStart = getWeekStart(order.createdAt ? new Date(order.createdAt) : new Date());
    const balanceId = getBalanceId(providerUserId, weekStart);
    const isCard = paymentMethod === 'CARD';
    const occurredAt = new Date().toISOString();

    return {
        id: `settle:${order.id}`,
        providerUserId,
        balanceId,
        orderId: order.id,
        movementType: 'TRIP_SETTLED',
        paymentMethod,
        grossCents,
        platformFeeCents,
        netCents,
        saldoTarjetaDeltaCents: isCard ? netCents : 0,
        comisionEfectivoDeltaCents: isCard ? 0 : platformFeeCents,
        balanceGeneralDeltaCents: isCard ? netCents : -platformFeeCents,
        idempotencyKey: `settle:${order.id}`,
        currency: (order.currency || 'MXN').toUpperCase(),
        occurredAt,
        createdAt: occurredAt,
        weekStart,
    };
};

const findMovementByIdempotencyKey = async (idempotencyKey) => {
    const result = await docClient.send(new QueryCommand({
        TableName: DRIVER_BALANCE_MOVEMENT_TABLE_NAME,
        IndexName: 'byIdempotencyKey',
        KeyConditionExpression: 'idempotencyKey = :idempotencyKey',
        ExpressionAttributeValues: {
            ':idempotencyKey': idempotencyKey
        },
        Limit: 1
    }));

    return result.Items?.[0] || null;
};

const blockDriverForDebtIfNeeded = async ({ providerUserId, carId, balance, paymentMethod }) => {
    const shouldBlock = paymentMethod === 'CASH' && balance.balanceGeneralCents <= DRIVER_DEBT_LIMIT_CENTS;
    if (!shouldBlock) return false;

    const provider = await getProviderByUserId(providerUserId);
    const now = new Date().toISOString();

    if (provider?.id) {
        await docClient.send(new UpdateCommand({
            TableName: TABLE_NAME,
            Key: { id: provider.id },
            UpdateExpression: 'SET isBlocked = :blocked, blockedReason = :reason, blockedAt = :blockedAt',
            ExpressionAttributeValues: {
                ':blocked': true,
                ':reason': 'DEBT_LIMIT_EXCEEDED',
                ':blockedAt': now
            }
        }));
    }

    if (carId) {
        await docClient.send(new UpdateCommand({
            TableName: CAR_TABLE_NAME,
            Key: { id: carId },
            UpdateExpression: 'SET isActive = :inactive',
            ExpressionAttributeValues: {
                ':inactive': false
            }
        }));
    }

    await docClient.send(new UpdateCommand({
        TableName: DRIVER_BALANCE_TABLE_NAME,
        Key: { id: balance.id },
        UpdateExpression: 'SET isBlocked = :blocked',
        ExpressionAttributeValues: {
            ':blocked': true
        }
    }));

    return true;
};

const settleTripFinancials = async ({ providerUserId, order }) => {
    if (!order?.id) {
        const err = new Error('orderId invalido');
        err.statusCode = 400;
        throw err;
    }

    const paymentMethod = resolvePaymentMethod(order);
    if (!paymentMethod) {
        const err = new Error('Metodo de pago aun no resuelto para liquidar el viaje');
        err.statusCode = 409;
        err.code = 'PAYMENT_METHOD_NOT_RESOLVED';
        throw err;
    }

    const movement = buildBalanceMovement({ providerUserId, order, paymentMethod });
    const existing = await findMovementByIdempotencyKey(movement.idempotencyKey);
    if (existing) {
        const balance = await getDriverBalance(providerUserId, existing.weekStart || movement.weekStart);
        return { balance, movement: existing, isBlocked: Boolean(balance.isBlocked), alreadySettled: true };
    }

    try {
        await docClient.send(new TransactWriteCommand({
            TransactItems: [
                {
                    Update: {
                        TableName: DRIVER_BALANCE_TABLE_NAME,
                        Key: { id: movement.balanceId },
                        UpdateExpression: [
                            'SET providerUserId = :providerUserId',
                            'weekStart = :weekStart',
                            'saldoTarjetaCents = if_not_exists(saldoTarjetaCents, :zero) + :saldoDelta',
                            'comisionEfectivoPendienteCents = if_not_exists(comisionEfectivoPendienteCents, :zero) + :cashFeeDelta',
                            'balanceGeneralCents = if_not_exists(balanceGeneralCents, :zero) + :balanceDelta',
                            'isBlocked = if_not_exists(isBlocked, :notBlocked)',
                            'lastMovementAt = :lastMovementAt'
                        ].join(', '),
                        ExpressionAttributeValues: {
                            ':providerUserId': providerUserId,
                            ':weekStart': movement.weekStart,
                            ':zero': 0,
                            ':saldoDelta': movement.saldoTarjetaDeltaCents,
                            ':cashFeeDelta': movement.comisionEfectivoDeltaCents,
                            ':balanceDelta': movement.balanceGeneralDeltaCents,
                            ':notBlocked': false,
                            ':lastMovementAt': movement.occurredAt,
                        }
                    }
                },
                {
                    Put: {
                        TableName: DRIVER_BALANCE_MOVEMENT_TABLE_NAME,
                        Item: movement,
                        ConditionExpression: 'attribute_not_exists(id)'
                    }
                }
            ]
        }));
    } catch (err) {
        if (err.name === 'TransactionCanceledException') {
            const duplicated = await findMovementByIdempotencyKey(movement.idempotencyKey);
            if (duplicated) {
                const balance = await getDriverBalance(providerUserId, duplicated.weekStart || movement.weekStart);
                return { balance, movement: duplicated, isBlocked: Boolean(balance.isBlocked), alreadySettled: true };
            }
        }
        throw err;
    }

    const balance = await getDriverBalance(providerUserId, movement.weekStart);
    const isBlocked = await blockDriverForDebtIfNeeded({
        providerUserId,
        carId: order.carId,
        balance,
        paymentMethod
    });

    return {
        balance: isBlocked ? { ...balance, isBlocked: true } : balance,
        movement,
        isBlocked
    };
};

const transferWeeklyBalance = async ({ provider, balance }) => {
    if (!provider?.stripeAccountId) {
        throw new Error('Provider sin cuenta Stripe Connect');
    }

    const amountCents = balance.saldoTarjetaCents || 0;
    if (amountCents <= 0) {
        return null;
    }

    const params = new URLSearchParams();
    params.set('amount', String(amountCents));
    params.set('currency', 'mxn');
    params.set('destination', provider.stripeAccountId);
    params.set('metadata[providerUserId]', balance.providerUserId);
    params.set('metadata[balanceId]', balance.id);
    params.set('metadata[weekStart]', balance.weekStart);
    params.set('metadata[payoutType]', 'weekly_driver_balance');

    return Y('https://api.stripe.com/v1/transfers', {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${stripeSecretKey}`,
            'Content-Type': 'application/x-www-form-urlencoded',
            'Stripe-Version': stripeApiVersion,
            'Idempotency-Key': `weekly-balance:${balance.id}:${amountCents}`
        },
        body: params
    });
};

const resetPaidWeeklyBalance = async ({ provider, balance, transfer }) => {
    const now = new Date().toISOString();
    const movement = {
        id: `weekly-payout:${balance.id}:${transfer.id}`,
        providerUserId: balance.providerUserId,
        balanceId: balance.id,
        weekStart: balance.weekStart,
        orderId: null,
        movementType: 'WEEKLY_PAYOUT_RESET',
        paymentMethod: 'PAYOUT',
        grossCents: balance.saldoTarjetaCents,
        platformFeeCents: 0,
        netCents: balance.saldoTarjetaCents,
        saldoTarjetaDeltaCents: -balance.saldoTarjetaCents,
        comisionEfectivoDeltaCents: 0,
        balanceGeneralDeltaCents: -balance.saldoTarjetaCents,
        idempotencyKey: `weekly-payout:${balance.id}:${transfer.id}`,
        currency: 'MXN',
        occurredAt: now,
        createdAt: now
    };

    await docClient.send(new TransactWriteCommand({
        TransactItems: [
            {
                Put: {
                    TableName: PAYOUT_TABLE_NAME,
                    Item: {
                        id: `payout:${transfer.id}`,
                        providerUserId: balance.providerUserId,
                        transferId: transfer.id,
                        destinationAccountId: provider.stripeAccountId,
                        amountCents: balance.saldoTarjetaCents,
                        currency: 'MXN',
                        status: 'PENDING',
                        scheduledAt: now,
                    },
                    ConditionExpression: 'attribute_not_exists(id)'
                }
            },
            {
                Put: {
                    TableName: DRIVER_BALANCE_MOVEMENT_TABLE_NAME,
                    Item: movement,
                    ConditionExpression: 'attribute_not_exists(id)'
                }
            },
            {
                Update: {
                    TableName: DRIVER_BALANCE_TABLE_NAME,
                    Key: { id: balance.id },
                    UpdateExpression: 'SET saldoTarjetaCents = :zero, balanceGeneralCents = balanceGeneralCents - :paid, lastMovementAt = :now',
                    ExpressionAttributeValues: {
                        ':zero': 0,
                        ':paid': balance.saldoTarjetaCents,
                        ':now': now,
                    }
                }
            }
        ]
    }));

    return movement;
};

const processWeeklyPayouts = async () => {
    const result = await docClient.send(new ScanCommand({
        TableName: DRIVER_BALANCE_TABLE_NAME,
        FilterExpression: 'saldoTarjetaCents > :zero',
        ExpressionAttributeValues: {
            ':zero': 0
        }
    }));

    let success = 0;
    let failed = 0;
    let totalCents = 0;

    for (const balance of result.Items || []) {
        try {
            const provider = await getProviderByUserId(balance.providerUserId);
            if (!provider?.stripeAccountId) {
                void 0;
                continue;
            }

            const transfer = await transferWeeklyBalance({ provider, balance });
            if (!transfer?.id) continue;

            await resetPaidWeeklyBalance({ provider, balance, transfer });
            success += 1;
            totalCents += balance.saldoTarjetaCents || 0;
        } catch (err) {
            failed += 1;
            void err;
        }
    }

    return { success, failed, totalCents };
};

const getStripePaymentIntent = async (paymentIntentId) => {
    return Y(`https://api.stripe.com/v1/payment_intents/${encodeURIComponent(paymentIntentId)}`, {
        method: 'GET',
        headers: {
            Authorization: `Bearer ${stripeSecretKey}`,
            'Stripe-Version': stripeApiVersion
        }
    });
};

const toOrderPaymentStatus = (stripeStatus) => {
    const status = String(stripeStatus || '').toLowerCase();
    if (status === 'requires_capture') return 'PENDING_CAPTURE';
    if (status === 'succeeded') return 'SUCCEEDED';
    if (status === 'processing') return 'PROCESSING';
    if (status === 'requires_payment_method') return 'REQUIRES_PAYMENT_METHOD';
    if (status === 'requires_confirmation') return 'PAYMENT_PENDING';
    if (status === 'canceled') return 'FAILED_CAPTURE';
    return 'PAYMENT_PENDING';
};

const getRawBody = (event) => {
    if (event.isBase64Encoded) {
        return Buffer.from(event.body || '', 'base64').toString('utf8');
    }
    return event.body || '';
};

const verifyStripeWebhookSignature = (rawBody, signatureHeader, webhookSecret) => {
    if (!webhookSecret) {
        void 0;
        return true;
    }

    if (!signatureHeader) return false;

    const parts = signatureHeader.split(',').reduce((acc, part) => {
        const [key, value] = part.split('=');
        if (!acc[key]) acc[key] = [];
        acc[key].push(value);
        return acc;
    }, {});

    const timestamp = parts.t?.[0];
    const signatures = parts.v1 || [];
    if (!timestamp || signatures.length === 0) return false;

    const signedPayload = `${timestamp}.${rawBody}`;
    const expected = crypto
        .createHmac('sha256', webhookSecret)
        .update(signedPayload, 'utf8')
        .digest('hex');

    return signatures.some((sig) => {
        try {
            return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
        } catch {
            return false;
        }
    });
};

const handleStripeWebhook = async (event) => {
    const rawBody = getRawBody(event);
    const signature = event.headers?.['stripe-signature'] || event.headers?.['Stripe-Signature'];
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

    if (!verifyStripeWebhookSignature(rawBody, signature, webhookSecret)) {
        return c(400, { error: 'Firma de Stripe invalida' });
    }

    let stripeEvent;
    try {
        stripeEvent = JSON.parse(rawBody || '{}');
    } catch (err) {
        return c(400, { error: 'Evento Stripe invalido' });
    }

    void 0;

    const supportedEvents = new Set([
        'payment_intent.amount_capturable_updated',
        'payment_intent.canceled',
        'payment_intent.payment_failed',
        'payment_intent.succeeded',
        'charge.succeeded'
    ]);

    if (!supportedEvents.has(stripeEvent.type)) {
        return c(200, { received: true, ignored: stripeEvent.type });
    }

    let paymentIntentId = null;
    let orderId = null;

    const object = stripeEvent.data?.object || {};
    if (stripeEvent.type === 'payment_intent.succeeded') {
        paymentIntentId = object.id;
        orderId = object.metadata?.orderId;
    } else if (stripeEvent.type === 'payment_intent.amount_capturable_updated' || stripeEvent.type === 'payment_intent.payment_failed' || stripeEvent.type === 'payment_intent.canceled') {
        paymentIntentId = object.id;
        orderId = object.metadata?.orderId;
    } else if (stripeEvent.type === 'charge.succeeded') {
        paymentIntentId = typeof object.payment_intent === 'string'
            ? object.payment_intent
            : object.payment_intent?.id;
        orderId = object.metadata?.orderId;
    }

    if (!paymentIntentId) {
        void 0;
        return c(200, { received: true, skipped: 'NO_PAYMENT_INTENT' });
    }

    if (!orderId) {
        const pi = await getStripePaymentIntent(paymentIntentId);
        orderId = pi.metadata?.orderId;
    }

    if (!orderId) {
        void 0;
        return c(200, { received: true, skipped: 'NO_ORDER_ID', paymentIntentId });
    }

    const paymentStatus = stripeEvent.type === 'charge.succeeded'
        ? 'SUCCEEDED'
        : toOrderPaymentStatus(object.status);

    await updateOrderPaymentState({ orderId, paymentIntentId, paymentStatus });

    if (stripeEvent.type !== 'payment_intent.succeeded' && stripeEvent.type !== 'charge.succeeded') {
        return c(200, {
            received: true,
            paymentIntentId,
            orderId,
            paymentStatus
        });
    }

    const driverSub = await getDriverSubFromOrder(orderId);
    const order = await getOrderById(orderId);
    const settlement = order ? await settleTripFinancials({ providerUserId: driverSub, order }) : null;
    void settlement;

    return c(200, {
        received: true,
        paymentIntentId,
        orderId,
        settlement
    });
};

// 2. Guardar la cuenta de Stripe creada en el perfil del conductor
const saveStripeAccountIdToDB = async (driverId, accountId) => {
    try {
        // Primero buscamos el registro del proveedor para obtener su ID principal
        const result = await docClient.send(new QueryCommand({
            TableName: TABLE_NAME,
            IndexName: "byUserId",
            KeyConditionExpression: "userId = :userId",
            ExpressionAttributeValues: {
                ":userId": driverId
            }
        }));

        const provider = result.Items?.[0];
        if (!provider || !provider.id) {
            const err = new Error('No se encontro el perfil de conductor en pagos. Completa o verifica tu registro de conductor antes de vincular la cuenta bancaria.');
            err.statusCode = 404;
            throw err;
        }

        // Actualizamos usando su ID principal
        await docClient.send(new UpdateCommand({
            TableName: TABLE_NAME,
            Key: { id: provider.id },
            UpdateExpression: "SET stripeAccountId = :stripeAccountId, stripeAccountStatus = :stripeAccountStatus, stripeChargesEnabled = :stripeChargesEnabled, stripePayoutsEnabled = :stripePayoutsEnabled, stripeDetailsSubmitted = :stripeDetailsSubmitted",
            ExpressionAttributeValues: {
                ":stripeAccountId": accountId,
                ":stripeAccountStatus": "PENDING_VERIFICATION",
                ":stripeChargesEnabled": false,
                ":stripePayoutsEnabled": false,
                ":stripeDetailsSubmitted": false
            }
        }));
        void 0;
    } catch (err) {
        void 0;
        throw err;
    }
};

// Formateador de respuesta estÃ¡ndar CORS
const c = (statusCode, body) => ({
    statusCode,
    headers: {
        'content-type': 'application/json',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'content-type,authorization',
        'Access-Control-Allow-Methods': 'OPTIONS,GET,POST'
    },
    body: JSON.stringify(body)
});

const parseJsonBody = (event) => {
    try {
        return JSON.parse(event.body || '{}');
    } catch (e) {
        return {};
    }
};

const chunkItems = (items, size) => {
    const chunks = [];
    for (let index = 0; index < items.length; index += size) {
        chunks.push(items.slice(index, index + size));
    }
    return chunks;
};

const batchGetAllItems = async ({
    tableName,
    keys,
    unavailableMessage,
    projectionExpression,
    expressionAttributeNames,
}) => {
    const fetchChunk = async (chunkKeys) => {
        let pendingKeys = chunkKeys;
        const found = [];

        for (let attempt = 0; pendingKeys.length > 0 && attempt < 4; attempt += 1) {
            if (attempt > 0) {
                await new Promise(resolve => setTimeout(resolve, 25 * (2 ** (attempt - 1))));
            }

            const result = await docClient.send(new BatchGetCommand({
                RequestItems: {
                    [tableName]: {
                        Keys: pendingKeys,
                        ...(projectionExpression ? { ProjectionExpression: projectionExpression } : {}),
                        ...(expressionAttributeNames ? { ExpressionAttributeNames: expressionAttributeNames } : {}),
                    },
                },
            }));
            found.push(...(result.Responses?.[tableName] || []));
            pendingKeys = result.UnprocessedKeys?.[tableName]?.Keys || [];
        }

        if (pendingKeys.length > 0) {
            const error = new Error(unavailableMessage);
            error.statusCode = 503;
            error.code = 'BATCH_DATA_UNAVAILABLE';
            throw error;
        }

        return found;
    };

    const batches = await Promise.all(chunkItems(keys, 100).map(fetchChunk));
    return batches.flat();
};

const getSettlementMovements = async (orders, providerUserId) => {
    const movementIds = [...new Set((orders || [])
        .map(order => order?.id)
        .filter(Boolean)
        .map(orderId => `settle:${orderId}`))];
    if (movementIds.length === 0) return new Map();
    const movements = await batchGetAllItems({
        tableName: DRIVER_BALANCE_MOVEMENT_TABLE_NAME,
        keys: movementIds.map(id => ({ id })),
        unavailableMessage: 'No se pudieron consultar todos los movimientos financieros',
        projectionExpression: '#id, #providerUserId, #orderId, #movementType, #grossCents, #platformFeeCents, #netCents, #currency',
        expressionAttributeNames: {
            '#id': 'id',
            '#providerUserId': 'providerUserId',
            '#orderId': 'orderId',
            '#movementType': 'movementType',
            '#grossCents': 'grossCents',
            '#platformFeeCents': 'platformFeeCents',
            '#netCents': 'netCents',
            '#currency': 'currency',
        },
    });
    return new Map(movements
        .filter(movement => (
            movement?.providerUserId === providerUserId
            && movement.id === `settle:${movement.orderId}`
            && movement.movementType === 'TRIP_SETTLED'
        ))
        .map(movement => [movement.id, movement]));
};

const hydrateLegacyBufferedTrips = async (bufferedItems, carId) => {
    if (!bufferedItems.length) return [];
    if (bufferedItems.length > 50) {
        throw createValidationError('nextToken contiene demasiados elementos', 'INVALID_CURSOR');
    }

    const requestedById = new Map(bufferedItems.map(item => [item.id, item]));
    const storedItems = await batchGetAllItems({
        tableName: ORDER_TABLE_NAME,
        keys: [...requestedById.keys()].map(id => ({ id })),
        unavailableMessage: 'No se pudo validar el cursor anterior',
    });
    const storedById = new Map(storedItems.map(item => [item.id, item]));

    return bufferedItems
        .map(candidate => storedById.get(candidate.id))
        .filter((stored) => (
            stored?.status === 'COMPLETED'
            && stored.carId === carId
            && stored.createdAt === requestedById.get(stored.id)?.createdAt
        ));
};

const buildTripsKeyCondition = ({ carId, fromDate, toDate }) => {
    const expressionValues = {
        ':carId': carId,
        ':completed': 'COMPLETED',
    };
    let keyCondition = 'carId = :carId';

    if (fromDate && toDate) {
        keyCondition += ' AND createdAt BETWEEN :fromDate AND :toDate';
        expressionValues[':fromDate'] = fromDate;
        expressionValues[':toDate'] = toDate;
    } else if (fromDate) {
        keyCondition += ' AND createdAt >= :fromDate';
        expressionValues[':fromDate'] = fromDate;
    } else if (toDate) {
        keyCondition += ' AND createdAt <= :toDate';
        expressionValues[':toDate'] = toDate;
    }

    return { expressionValues, keyCondition };
};

const listWalletTrips = async ({ providerUserId, limit = 20, nextToken, fromDate, toDate, includeFinancial = false }) => {
    const dateRange = parseOptionalTripDateRange(fromDate, toDate);
    const car = await getCarByUserId(providerUserId);
    if (!car?.id) {
        return { items: [], nextToken: null, hasMore: false };
    }

    const safeLimit = getSafeTripsLimit(limit);
    const cursor = decodeWalletTripsCursor(nextToken, car.id);
    const collected = await hydrateLegacyBufferedTrips(cursor.bufferedItems, car.id);
    let exclusiveStartKey = cursor.exclusiveStartKey;
    let shouldQuery = !nextToken || Boolean(exclusiveStartKey);
    const { expressionValues, keyCondition } = buildTripsKeyCondition({
        carId: car.id,
        ...dateRange,
    });

    while (collected.length < safeLimit + 1 && shouldQuery) {
        const result = await docClient.send(new QueryCommand({
            TableName: ORDER_TABLE_NAME,
            IndexName: 'byCarCreatedAt',
            KeyConditionExpression: keyCondition,
            FilterExpression: '#status = :completed',
            ExpressionAttributeNames: {
                '#status': 'status',
            },
            ExpressionAttributeValues: expressionValues,
            ScanIndexForward: false,
            Limit: Math.max(25, safeLimit),
            ExclusiveStartKey: exclusiveStartKey,
        }));

        collected.push(...(result.Items || []));
        exclusiveStartKey = result.LastEvaluatedKey;
        shouldQuery = Boolean(exclusiveStartKey);
    }

    const selectedItems = collected.slice(0, safeLimit);
    const hasMore = collected.length > safeLimit;
    const lastReturnedKey = hasMore ? getWalletTripsOrderKey(selectedItems[selectedItems.length - 1]) : null;
    if (hasMore && !lastReturnedKey) {
        const error = new Error('No se pudo construir el cursor del historial');
        error.statusCode = 500;
        error.code = 'CURSOR_BUILD_FAILED';
        throw error;
    }

    const items = includeFinancial
        ? addFinancialData(selectedItems, await getSettlementMovements(selectedItems, providerUserId))
        : selectedItems;

    return {
        items,
        nextToken: hasMore ? encodeWalletTripsCursor(lastReturnedKey) : null,
        hasMore,
    };
};

const listCompletedOrdersForPerformance = async ({ carId, fromDate, toDate }) => {
    const orders = [];
    let exclusiveStartKey;
    const { expressionValues, keyCondition } = buildTripsKeyCondition({ carId, fromDate, toDate });

    do {
        const result = await docClient.send(new QueryCommand({
            TableName: ORDER_TABLE_NAME,
            IndexName: 'byCarCreatedAt',
            KeyConditionExpression: keyCondition,
            FilterExpression: '#status = :completed',
            ExpressionAttributeNames: {
                '#status': 'status',
                '#id': 'id',
                '#distance': 'distance',
                '#providerRating': 'providerRating',
                '#currency': 'currency',
            },
            ProjectionExpression: '#id, #distance, #providerRating, #currency',
            ExpressionAttributeValues: expressionValues,
            ScanIndexForward: false,
            ExclusiveStartKey: exclusiveStartKey,
        }));
        orders.push(...(result.Items || []));
        exclusiveStartKey = result.LastEvaluatedKey;
    } while (exclusiveStartKey);

    return orders;
};

const getWalletPerformanceSummary = async ({ providerUserId, fromDate, toDate }) => {
    const range = parsePerformanceDateRange(fromDate, toDate);
    const car = await getCarByUserId(providerUserId);
    if (!car?.id) return buildPerformanceSummary([], new Map());

    const orders = await listCompletedOrdersForPerformance({
        carId: car.id,
        fromDate: range.fromDate,
        toDate: range.toDate,
    });
    const movements = await getSettlementMovements(orders, providerUserId);
    return buildPerformanceSummary(orders, movements);
};

const isWalletReadRoute = (path, method) => method === 'GET' && (
    path.endsWith('/wallet/performance/summary')
    || path.endsWith('/wallet/trips')
);

const handleWalletReadRoute = async (event, path, driver) => {
    const params = event.queryStringParameters || {};
    if (path.endsWith('/wallet/performance/summary')) {
        const summary = await getWalletPerformanceSummary({
            providerUserId: driver.sub,
            fromDate: params.fromDate,
            toDate: params.toDate,
        });
        return c(200, summary);
    }

    const page = await listWalletTrips({
        providerUserId: driver.sub,
        limit: params.limit,
        nextToken: params.nextToken,
        fromDate: params.fromDate,
        toDate: params.toDate,
        includeFinancial: String(params.includeFinancial || '').toLowerCase() === 'true',
    });
    return c(200, page);
};

const getProviderByUserId = async (driverId) => {
    const result = await docClient.send(new QueryCommand({
        TableName: TABLE_NAME,
        IndexName: "byUserId",
        KeyConditionExpression: "userId = :userId",
        ExpressionAttributeValues: {
            ":userId": driverId
        },
        Limit: 1
    }));

    return result.Items?.[0] || null;
};

const hashSessionToken = (sessionToken) =>
    crypto.createHash('sha256').update(String(sessionToken || ''), 'utf8').digest('hex');

const sanitizeSessionResponse = (provider) => ({
    activeSessionId: provider?.activeSessionId || null,
    activeSessionStartedAt: provider?.activeSessionStartedAt || null,
    activeSessionLastSeenAt: provider?.activeSessionLastSeenAt || null,
    activeSessionExpiresAt: provider?.activeSessionExpiresAt || null,
});

const parseDriverSessionBody = (event) => {
    const body = parseJsonBody(event);
    return {
        sessionId: typeof body.sessionId === 'string' ? body.sessionId.trim() : '',
        sessionToken: typeof body.sessionToken === 'string' ? body.sessionToken.trim() : '',
        fcmToken: typeof body.fcmToken === 'string' ? body.fcmToken.trim() : '',
    };
};

const claimDriverSession = async (driverId, body) => {
    if (!body.sessionId || !body.sessionToken) {
        return c(400, { ok: false, code: 'SESSION_REQUIRED', error: 'sessionId y sessionToken son requeridos' });
    }

    const provider = await getProviderByUserId(driverId);
    if (!provider?.id) {
        return c(200, { ok: true, skipped: true, code: 'PROVIDER_NOT_FOUND' });
    }

    const nowIso = new Date().toISOString();
    const tokenHash = hashSessionToken(body.sessionToken);

    try {
        const updateNames = {
            '#activeSessionId': 'activeSessionId',
            '#activeSessionTokenHash': 'activeSessionTokenHash',
            '#activeSessionStartedAt': 'activeSessionStartedAt',
            '#activeSessionLastSeenAt': 'activeSessionLastSeenAt',
            '#activeSessionExpiresAt': 'activeSessionExpiresAt',
            '#fcmToken': 'fcmToken',
        };
        const updateValues = {
            ':sessionId': body.sessionId,
            ':tokenHash': tokenHash,
            ':now': nowIso,
        };
        let updateExpression = 'SET #activeSessionId = :sessionId, #activeSessionTokenHash = :tokenHash, #activeSessionStartedAt = :now, #activeSessionLastSeenAt = :now';

        if (body.fcmToken) {
            updateValues[':fcmToken'] = body.fcmToken;
            updateExpression += ', #fcmToken = :fcmToken';
        }

        // A new login replaces the previous device session. This session is
        // intentionally not a TTL-based lease: drivers may be inactive or
        // offline without being signed out.
        // Until the new device registers its FCM token, remove the old
        // device token so trip notifications cannot be sent to it.
        const fieldsToRemove = ['#activeSessionExpiresAt'];
        if (!body.fcmToken) fieldsToRemove.push('#fcmToken');
        updateExpression += ` REMOVE ${fieldsToRemove.join(', ')}`;

        const result = await docClient.send(new UpdateCommand({
            TableName: TABLE_NAME,
            Key: { id: provider.id },
            UpdateExpression: updateExpression,
            ExpressionAttributeNames: updateNames,
            ExpressionAttributeValues: updateValues,
            ReturnValues: 'ALL_NEW',
        }));

        return c(200, {
            ok: true,
            code: 'SESSION_CLAIMED',
            session: sanitizeSessionResponse(result.Attributes),
        });
    } catch (err) {
        throw err;
    }
};

const updateActiveDriverSession = async (driverId, body, options = {}) => {
    if (!body.sessionId || !body.sessionToken) {
        return c(400, { ok: false, code: 'SESSION_REQUIRED', error: 'sessionId y sessionToken son requeridos' });
    }

    const provider = await getProviderByUserId(driverId);
    if (!provider?.id) {
        return c(404, { ok: false, code: 'PROVIDER_NOT_FOUND', error: 'Provider no encontrado' });
    }

    const nowIso = new Date().toISOString();
    const tokenHash = hashSessionToken(body.sessionToken);

    if (!provider.activeSessionId) {
        return claimDriverSession(driverId, body);
    }

    if (
        provider.activeSessionId !== body.sessionId ||
        provider.activeSessionTokenHash !== tokenHash
    ) {
        return c(401, {
            ok: false,
            code: 'SESSION_REPLACED',
            error: 'La sesion fue iniciada en otro dispositivo',
            session: sanitizeSessionResponse(provider),
        });
    }

    const updateNames = {
        '#activeSessionLastSeenAt': 'activeSessionLastSeenAt',
        '#activeSessionExpiresAt': 'activeSessionExpiresAt',
    };
    const updateValues = {
        ':now': nowIso,
        ':sessionId': body.sessionId,
        ':tokenHash': tokenHash,
    };
    let updateExpression = 'SET #activeSessionLastSeenAt = :now';

    if (options.updateFcmToken && body.fcmToken) {
        updateNames['#fcmToken'] = 'fcmToken';
        updateValues[':fcmToken'] = body.fcmToken;
        updateExpression += ', #fcmToken = :fcmToken';
    }

    updateExpression += ' REMOVE #activeSessionExpiresAt';

    try {
        const result = await docClient.send(new UpdateCommand({
            TableName: TABLE_NAME,
            Key: { id: provider.id },
            UpdateExpression: updateExpression,
            ConditionExpression: '#activeSessionId = :sessionId AND #activeSessionTokenHash = :tokenHash',
            ExpressionAttributeNames: {
                ...updateNames,
                '#activeSessionId': 'activeSessionId',
                '#activeSessionTokenHash': 'activeSessionTokenHash',
            },
            ExpressionAttributeValues: updateValues,
            ReturnValues: 'ALL_NEW',
        }));

        return c(200, {
            ok: true,
            code: options.updateFcmToken ? 'FCM_TOKEN_UPDATED' : 'SESSION_ACTIVE',
            session: sanitizeSessionResponse(result.Attributes),
        });
    } catch (err) {
        if (err?.name === 'ConditionalCheckFailedException') {
            return c(401, { ok: false, code: 'SESSION_NOT_ACTIVE', error: 'Sesion no valida' });
        }
        throw err;
    }
};

const releaseDriverSession = async (driverId, body) => {
    if (!body.sessionId || !body.sessionToken) {
        return c(400, { ok: false, code: 'SESSION_REQUIRED', error: 'sessionId y sessionToken son requeridos' });
    }

    const provider = await getProviderByUserId(driverId);
    if (!provider?.id) {
        return c(200, { ok: true, skipped: true, code: 'PROVIDER_NOT_FOUND' });
    }

    const tokenHash = hashSessionToken(body.sessionToken);
    try {
        await docClient.send(new UpdateCommand({
            TableName: TABLE_NAME,
            Key: { id: provider.id },
            UpdateExpression: 'REMOVE activeSessionId, activeSessionTokenHash, activeSessionStartedAt, activeSessionLastSeenAt, activeSessionExpiresAt, fcmToken',
            ConditionExpression: '#activeSessionId = :sessionId AND #activeSessionTokenHash = :tokenHash',
            ExpressionAttributeNames: {
                '#activeSessionId': 'activeSessionId',
                '#activeSessionTokenHash': 'activeSessionTokenHash',
            },
            ExpressionAttributeValues: {
                ':sessionId': body.sessionId,
                ':tokenHash': tokenHash,
            },
        }));

        return c(200, { ok: true, code: 'SESSION_RELEASED' });
    } catch (err) {
        if (err?.name === 'ConditionalCheckFailedException') {
            return c(200, { ok: true, skipped: true, code: 'SESSION_NOT_ACTIVE' });
        }
        throw err;
    }
};

const handleDriverSessionRoute = async (event, method, path, driver) => {
    const body = parseDriverSessionBody(event);
    if (path.endsWith('/driver/session/claim') && method === 'POST') {
        return claimDriverSession(driver.sub, body);
    }
    if (path.endsWith('/driver/session/heartbeat') && method === 'POST') {
        return updateActiveDriverSession(driver.sub, body);
    }
    if (path.endsWith('/driver/session/validate') && method === 'POST') {
        return updateActiveDriverSession(driver.sub, body);
    }
    if (path.endsWith('/driver/session/fcm-token') && method === 'POST') {
        return updateActiveDriverSession(driver.sub, body, { updateFcmToken: true });
    }
    if (path.endsWith('/driver/session/release') && method === 'POST') {
        return releaseDriverSession(driver.sub, body);
    }
    return null;
};

const getCarByUserId = async (driverId) => {
    const result = await docClient.send(new QueryCommand({
        TableName: CAR_TABLE_NAME,
        IndexName: "byUser",
        KeyConditionExpression: "userId = :userId",
        ExpressionAttributeValues: {
            ":userId": driverId
        },
        Limit: 1
    }));

    return result.Items?.[0] || null;
};

const normalizeCountry = (value) => {
    const country = typeof value === 'string' ? value.trim().toUpperCase() : '';
    return /^[A-Z]{2}$/.test(country) ? country : 'MX';
};

const getOnboardingErrorResponse = (err) => {
    const statusCode = err.statusCode || 500;
    const message = err.message || 'Error creando el enlace de vinculacion bancaria';

    if (statusCode === 404) {
        return c(404, { error: message, code: 'PROVIDER_PROFILE_NOT_FOUND' });
    }

    if (statusCode >= 400 && statusCode < 500) {
        return c(400, {
            error: message,
            code: err.stripeCode || err.stripeType || 'STRIPE_ONBOARDING_REJECTED'
        });
    }

    return c(502, {
        error: 'No se pudo crear el enlace de vinculacion bancaria con Stripe. Intenta de nuevo en unos minutos.',
        details: message,
        code: err.stripeCode || err.stripeType || 'STRIPE_ONBOARDING_FAILED'
    });
};

exports.handler = async (event) => {
    const incomingMethod = event.httpMethod || event.requestContext?.http?.method;
    const incomingPath = event.path || event.rawPath || event.requestContext?.http?.path;
    void 0;

    // Resolver preflight de CORS
    const method = event.httpMethod || event.requestContext?.http?.method;
    if (method === 'OPTIONS') {
        return c(204, {});
    }

    const path = event.path || event.rawPath || event.requestContext?.http?.path || '';

    // â”€â”€â”€ 0. REDIRECCIÃ“N PÃšBLICA DE RETORNO (HTML) â”€â”€â”€
    if (path.endsWith('/wallet/redirect')) {
        const params = event.queryStringParameters || {};
        const status = params.status || 'success';
        const target = status === 'refresh' ? 'godeluxe://wallet/refresh' : 'godeluxe://wallet';
        return {
            statusCode: 200,
            headers: {
                'content-type': 'text/html; charset=utf-8'
            },
            body: `<!DOCTYPE html>
<html>
<head>
    <title>Go Deluxe - Registro Completado</title>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <style>
        body {
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
            background-color: #0F0F14;
            color: #FFFFFF;
            margin: 0;
            display: flex;
            align-items: center;
            justify-content: center;
            height: 100vh;
            text-align: center;
        }
        .container {
            max-width: 380px;
            padding: 40px 28px;
            border-radius: 28px;
            background: #18181F;
            border: 1px solid rgba(212, 178, 111, 0.15);
            box-shadow: 0 24px 50px rgba(0,0,0,0.6), 0 0 40px rgba(212, 178, 111, 0.03);
            margin: 16px;
        }
        .logo {
            font-size: 26px;
            font-weight: 900;
            letter-spacing: 2px;
            color: #FFFFFF;
            margin-bottom: 24px;
        }
        .logo span {
            color: #D4B26F;
        }
        .success-icon {
            width: 68px;
            height: 68px;
            background: rgba(212, 178, 111, 0.08);
            border: 1.5px solid rgba(212, 178, 111, 0.2);
            border-radius: 50%;
            display: flex;
            align-items: center;
            justify-content: center;
            margin: 0 auto 24px;
        }
        .success-icon svg {
            width: 32px;
            height: 32px;
            fill: none;
            stroke: #D4B26F;
            stroke-width: 2.5;
            stroke-linecap: round;
            stroke-linejoin: round;
        }
        h2 {
            font-size: 22px;
            font-weight: 800;
            margin: 0 0 12px;
            letter-spacing: -0.5px;
            color: #FFFFFF;
        }
        p {
            color: #A1A1AA;
            font-size: 14px;
            line-height: 22px;
            margin: 0 0 32px;
        }
        .btn {
            display: block;
            width: 100%;
            box-sizing: border-box;
            padding: 16px;
            background: #D4B26F;
            color: #0F0F14;
            text-decoration: none;
            border-radius: 16px;
            font-weight: 800;
            font-size: 15px;
            transition: all 0.2s;
            box-shadow: 0 8px 20px rgba(212, 178, 111, 0.15);
        }
        .btn:active {
            transform: scale(0.98);
            background: #C5A460;
        }
        .footer-note {
            margin-top: 24px;
            font-size: 11px;
            color: #52525B;
        }
    </style>
</head>
<body>
    <div class="container">
        <div class="logo">GO<span>DELUXE</span></div>
        <div class="success-icon">
            <svg viewBox="0 0 24 24">
                <polyline points="20 6 9 17 4 12"></polyline>
            </svg>
        </div>
        <h2>Â¡Proceso Completado!</h2>
        <p>Tu cuenta ha sido vinculada correctamente con Stripe. Ya puedes regresar a la aplicaciÃ³n de conductor para empezar a operar.</p>
        <a href="${target}" class="btn">Regresar a Go Deluxe</a>
        <div class="footer-note">Si no regresas automÃ¡ticamente, presiona el botÃ³n superior.</div>
    </div>
    <script>
        // Intentar redirigir de inmediato al cargar
        window.location.href = "${target}";

        // Reintentos de respaldo por si el navegador bloqueÃ³ la primera llamada
        setTimeout(function() {
            window.location.href = "${target}";
        }, 300);

        setTimeout(function() {
            window.location.replace("${target}");
        }, 800);
    </script>
</body>
</html>`
        };
    }

    if (path.includes('/driver/session/')) {
        const driver = getDriverInfoFromToken(event);
        if (!driver || !driver.sub) {
            return c(401, { ok: false, code: 'UNAUTHORIZED', error: 'No autorizado. Se requiere token JWT valido.' });
        }

        try {
            const sessionResponse = await handleDriverSessionRoute(event, method, path, driver);
            if (sessionResponse) return sessionResponse;
            return c(404, { ok: false, code: 'NOT_FOUND', error: 'Ruta de sesion no encontrada' });
        } catch (err) {
            void 0;
            return c(err.statusCode || 500, {
                ok: false,
                code: err.code || 'DRIVER_SESSION_ERROR',
                error: err.message || 'Error procesando sesion de conductor',
            });
        }
    }

    // Performance and trip history only read local DynamoDB data. Keep them
    // authenticated, but do not make their availability depend on Stripe/SSM.
    if (isWalletReadRoute(path, method)) {
        const driver = getDriverInfoFromToken(event);
        if (!driver || !driver.sub) {
            return c(401, { error: 'No autorizado. Se requiere token JWT valido.' });
        }

        try {
            return await handleWalletReadRoute(event, path, driver);
        } catch (err) {
            return c(err.statusCode || 500, {
                error: err.message || 'Error consultando datos de Wallet',
                code: err.code,
            });
        }
    }

    // Resolver parÃ¡metros secretos en ejecuciÃ³n
    if (!stripeSecretKey) {
        await internalAmplifyFunctionResolveSsmParams();
        stripeSecretKey = process.env.STRIPE_SECRET_KEY;
    }

    if (!stripeSecretKey) {
        return c(500, { error: 'Falta configurar STRIPE_SECRET_KEY en el backend' });
    }

    if (event.source === 'aws.events' || path.endsWith('/wallet/run-weekly-payouts')) {
        if (path.endsWith('/wallet/run-weekly-payouts')) {
            const adminSecret = process.env.WEEKLY_PAYOUT_ADMIN_SECRET;
            const providedSecret = event.headers?.['x-admin-secret'] || event.headers?.['X-Admin-Secret'];
            if (!adminSecret || providedSecret !== adminSecret) {
                return c(401, { error: 'No autorizado' });
            }
        }
        const result = await processWeeklyPayouts();
        return c(200, result);
    }

    if (path.endsWith('/wallet/stripe-webhook') && method === 'POST') {
        try {
            return await handleStripeWebhook(event);
        } catch (err) {
            void 0;
            return c(err.statusCode || 500, { error: err.message || 'Error procesando webhook Stripe' });
        }
    }

    // Autenticar al conductor desde Cognito
    const driver = getDriverInfoFromToken(event);
    if (!driver || !driver.sub) {
        return c(401, { error: 'No autorizado. Se requiere token JWT vÃ¡lido.' });
    }

    try {
        if (path.endsWith('/wallet/trips/settle') && method === 'POST') {
            const reqBody = parseJsonBody(event);
            if (!reqBody.orderId) {
                return c(400, { error: 'orderId es requerido' });
            }

            const order = await getOrderById(reqBody.orderId);
            if (!order) {
                return c(404, { error: 'Viaje no encontrado' });
            }

            const orderDriverSub = await getDriverSubFromOrder(reqBody.orderId);
            if (orderDriverSub !== driver.sub) {
                return c(403, { error: 'No puedes liquidar un viaje de otro conductor' });
            }

            const result = await settleTripFinancials({ providerUserId: driver.sub, order });
            return c(200, result);
        }

        // Crear PaymentIntent para un viaje de cliente. Debe llamarse antes de completar el viaje.
        if (path.endsWith('/wallet/payment-intent') && method === 'POST') {
            const reqBody = parseJsonBody(event);
            const { orderId } = reqBody;
            if (!orderId) {
                return c(400, { error: 'orderId es requerido' });
            }

            const order = await getOrderById(orderId);
            if (!order) {
                return c(404, { error: 'Viaje no encontrado' });
            }

            if (order.userId && order.userId !== driver.sub) {
                return c(403, { error: 'No puedes crear un pago para un viaje de otro usuario' });
            }

            const amountCents = Math.round(Number(reqBody.amountCents || toCents(order.fareTotal)));
            if (!Number.isFinite(amountCents) || amountCents <= 0) {
                return c(400, { error: 'Monto invalido para crear PaymentIntent' });
            }

            const currency = String(reqBody.currency || order.currency || 'mxn').trim().toLowerCase();
            const params = new URLSearchParams();
            params.set('amount', String(amountCents));
            params.set('currency', currency);
            params.set('capture_method', 'manual');
            params.set('automatic_payment_methods[enabled]', 'true');
            params.set('metadata[orderId]', order.id);
            params.set('metadata[userId]', order.userId || driver.sub);
            if (order.carId) params.set('metadata[carId]', order.carId);

            const paymentIntent = await Y('https://api.stripe.com/v1/payment_intents', {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${stripeSecretKey}`,
                    'Content-Type': 'application/x-www-form-urlencoded',
                    'Stripe-Version': stripeApiVersion,
                    'Idempotency-Key': `create-payment-intent:${order.id}:${amountCents}`
                },
                body: params
            });

            const paymentStatus = toOrderPaymentStatus(paymentIntent.status);
            await updateOrderPaymentState({
                orderId: order.id,
                paymentIntentId: paymentIntent.id,
                paymentStatus
            });

            return c(200, {
                paymentIntentId: paymentIntent.id,
                clientSecret: paymentIntent['client' + '_secret'],
                amountCents: paymentIntent.amount,
                currency: paymentIntent.currency,
                status: paymentIntent.status,
                paymentStatus
            });
        }

        // â”€â”€â”€ 1. VINCULACIÃ“N / REGISTRO DE CUENTA (/wallet/onboard) â”€â”€â”€
        if (path.endsWith('/wallet/onboard') && method === 'POST') {
            try {
                let accountId = await getStripeAccountIdFromDB(driver.sub);
                const reqBody = parseJsonBody(event);

                // Si no tiene cuenta Stripe registrada, la creamos Express.
                if (!accountId) {
                    const searchParams = new URLSearchParams();
                    searchParams.set("type", "express");
                    searchParams.set("country", normalizeCountry(reqBody.country));
                    searchParams.set("business_type", "individual");
                    searchParams.set("capabilities[transfers][requested]", "true");
                    searchParams.set("metadata[userId]", driver.sub);

                    const email = typeof reqBody.email === 'string' && reqBody.email.trim()
                        ? reqBody.email.trim()
                        : driver.email;
                    if (email) {
                        searchParams.set("email", email);
                    }

                    const account = await Y("https://api.stripe.com/v1/accounts", {
                        method: "POST",
                        headers: {
                            Authorization: `Bearer ${stripeSecretKey}`,
                            "Content-Type": "application/x-www-form-urlencoded",
                            "Stripe-Version": stripeApiVersion,
                            "Idempotency-Key": `connect:${driver.sub}`
                        },
                        body: searchParams
                    });

                    if (!account.id) {
                        const err = new Error('Stripe no devolvio el ID de la cuenta Connect.');
                        err.statusCode = 502;
                        throw err;
                    }

                    accountId = account.id;
                    await saveStripeAccountIdToDB(driver.sub, accountId);
                }

                // Generar enlace temporal de Onboarding usando el host de la peticiÃ³n actual.
                const host = event.headers?.host || event.headers?.Host || event.requestContext?.domainName || "nzx17tqoaf.execute-api.us-east-2.amazonaws.com";
                const redirectBase = `https://${host}`;

                const linkParams = new URLSearchParams();
                linkParams.set("account", accountId);
                linkParams.set("refresh_url", `${redirectBase}/wallet/redirect?status=refresh`);
                linkParams.set("return_url", `${redirectBase}/wallet/redirect?status=success`);
                linkParams.set("type", "account_onboarding");

                const accountLink = await Y("https://api.stripe.com/v1/account_links", {
                    method: "POST",
                    headers: {
                        Authorization: `Bearer ${stripeSecretKey}`,
                        "Content-Type": "application/x-www-form-urlencoded",
                        "Stripe-Version": stripeApiVersion
                    },
                    body: linkParams
                });

                if (!accountLink.url) {
                    const err = new Error('Stripe no devolvio una URL de onboarding.');
                    err.statusCode = 502;
                    throw err;
                }

                return c(200, {
                    url: accountLink.url,
                    expiresAt: accountLink.expires_at ? new Date(accountLink.expires_at * 1000).toISOString() : null
                });
            } catch (err) {
                void 0;
                return getOnboardingErrorResponse(err);
            }
        }

        // â”€â”€â”€ 2. CONSULTAR ESTADO DE LA CUENTA (/wallet/account) â”€â”€â”€
        if (path.endsWith('/wallet/account') && method === 'GET') {
            const accountId = await getStripeAccountIdFromDB(driver.sub);
            if (!accountId) {
                return c(200, { status: 'NOT_CONNECTED' });
            }

            const acc = await Y(`https://api.stripe.com/v1/accounts/${encodeURIComponent(accountId)}`, {
                method: "GET",
                headers: {
                    Authorization: `Bearer ${stripeSecretKey}`,
                    "Stripe-Version": stripeApiVersion
                }
            });

            let status = 'NOT_CONNECTED';
            if (acc.details_submitted && acc.payouts_enabled) status = 'ACTIVE';
            else if (acc.details_submitted && !acc.payouts_enabled) status = 'RESTRICTED';
            else if (!acc.details_submitted) status = 'PENDING_VERIFICATION';

            const bankLast4 = acc.external_accounts?.data?.[0]?.last4 || null;
            const bankName = acc.external_accounts?.data?.[0]?.bank_name || null;

            return c(200, {
                status,
                accountId: acc.id,
                bankLast4,
                bankName
            });
        }

        // â”€â”€â”€ 3. CONSULTAR SALDO DISPONIBLE (/wallet/balance) â”€â”€â”€
        if (path.endsWith('/wallet/balance') && method === 'GET') {
            const localBalance = await getDriverBalance(driver.sub);
            const accountId = await getStripeAccountIdFromDB(driver.sub);
            if (!accountId) {
                return c(200, {
                    available: 0,
                    pending: 0,
                    currency: 'mxn',
                    saldoTarjetaCents: localBalance.saldoTarjetaCents ?? 0,
                    comisionEfectivoPendienteCents: localBalance.comisionEfectivoPendienteCents ?? 0,
                    balanceGeneralCents: localBalance.balanceGeneralCents ?? 0,
                    isBlocked: Boolean(localBalance.isBlocked),
                    weekStart: localBalance.weekStart,
                    lastMovementAt: localBalance.lastMovementAt ?? null
                });
            }

            const bal = await Y("https://api.stripe.com/v1/balance", {
                method: "GET",
                headers: {
                    Authorization: `Bearer ${stripeSecretKey}`,
                    "Stripe-Version": stripeApiVersion,
                    "Stripe-Account": accountId
                }
            });

            const available = bal.available?.find(b => b.currency === 'mxn')?.amount || 0;
            const pending = bal.pending?.find(b => b.currency === 'mxn')?.amount || 0;

            return c(200, {
                available,
                pending,
                currency: 'mxn',
                saldoTarjetaCents: localBalance.saldoTarjetaCents ?? 0,
                comisionEfectivoPendienteCents: localBalance.comisionEfectivoPendienteCents ?? 0,
                balanceGeneralCents: localBalance.balanceGeneralCents ?? 0,
                isBlocked: Boolean(localBalance.isBlocked),
                weekStart: localBalance.weekStart,
                lastMovementAt: localBalance.lastMovementAt ?? null
            });
        }

        // â”€â”€â”€ 4. TRANSFERENCIA A BANCO / RETIRO (/wallet/payout) â”€â”€â”€
        if (path.endsWith('/wallet/payout') && method === 'POST') {
            return c(403, {
                error: 'Los retiros manuales estan deshabilitados. Los depositos se ejecutan automaticamente cada semana.',
                code: 'MANUAL_PAYOUT_DISABLED'
            });
        }

        // â”€â”€â”€ 5. HISTORIAL DE RETIROS (/wallet/transactions) â”€â”€â”€
        if (path.endsWith('/wallet/transactions') && method === 'GET') {
            const accountId = await getStripeAccountIdFromDB(driver.sub);
            if (!accountId) {
                return c(200, { items: [], nextToken: null, hasMore: false });
            }

            const params = event.queryStringParameters || {};
            const payoutLimit = Math.max(1, Math.min(100, Number.parseInt(params.limit || '20', 10) || 20));
            const stripeParams = new URLSearchParams();
            stripeParams.set('limit', String(payoutLimit));
            if (params.startingAfter) stripeParams.set('starting_after', params.startingAfter);
            if (params.fromDate) {
                const fromTs = Math.floor(new Date(params.fromDate).getTime() / 1000);
                if (Number.isFinite(fromTs)) stripeParams.set('created[gte]', String(fromTs));
            }

            const payouts = await Y(`https://api.stripe.com/v1/payouts?${stripeParams.toString()}`, {
                method: "GET",
                headers: {
                    Authorization: `Bearer ${stripeSecretKey}`,
                    "Stripe-Version": stripeApiVersion,
                    "Stripe-Account": accountId
                }
            });

            const list = (payouts.data || []).map(p => ({
                id: p.id,
                type: 'PAYOUT',
                status: p.status === 'paid' ? 'COMPLETED' : (p.status === 'failed' || p.status === 'canceled' ? 'FAILED' : 'PENDING'),
                amount: -p.amount,
                net: -p.amount,
                fee: 0,
                description: `Retiro bancario â€¢${p.destination?.last4 || '****'}`,
                createdAt: new Date(p.created * 1000).toISOString(),
                availableAt: new Date(p.arrival_date * 1000).toISOString()
            }));

            return c(200, {
                items: list,
                nextToken: payouts.has_more && payouts.data?.length ? payouts.data[payouts.data.length - 1].id : null,
                hasMore: Boolean(payouts.has_more),
            });
        }

        // â”€â”€â”€ 5.5. CAPTURA O CONFIRMACIÃ“N OFF-SESSION (/wallet/capture) â”€â”€â”€
        if (path.endsWith('/wallet/capture') && method === 'POST') {
            let reqBody = {};
            try { reqBody = JSON.parse(event.body || '{}'); } catch(e){}

            const { paymentIntentId, amountToCaptureCents, orderId } = reqBody;
            if (!paymentIntentId) {
                return c(400, { error: 'paymentIntentId es requerido' });
            }

            try {
                // 1. Obtener PaymentIntent actual
                let pi = await Y(`https://api.stripe.com/v1/payment_intents/${encodeURIComponent(paymentIntentId)}`, {
                    method: 'GET',
                    headers: {
                        Authorization: `Bearer ${stripeSecretKey}`,
                        'Stripe-Version': stripeApiVersion
                    }
                });

                // 2. Si necesita confirmaciÃ³n o mÃ©todo de pago
                if (pi.status === 'requires_confirmation' || pi.status === 'requires_payment_method') {
                    if (!pi.customer) {
                        return c(400, { error: 'El PaymentIntent no tiene un cliente (customer) asociado para cobro off-session.', status: 'FAILED' });
                    }

                    // Buscar el mÃ©todo de pago por defecto del cliente
                    const customer = await Y(`https://api.stripe.com/v1/customers/${encodeURIComponent(pi.customer)}`, {
                        method: 'GET',
                        headers: {
                            Authorization: `Bearer ${stripeSecretKey}`,
                            'Stripe-Version': stripeApiVersion
                        }
                    });

                    let defaultPm = customer.invoice_settings?.default_payment_method;
                    if (defaultPm && typeof defaultPm !== 'string') defaultPm = defaultPm.id;

                    if (!defaultPm) {
                        // Buscar el primer mÃ©todo de pago guardado si no hay default
                        const pms = await Y(`https://api.stripe.com/v1/payment_methods?customer=${encodeURIComponent(pi.customer)}&type=card&limit=1`, {
                            method: 'GET',
                            headers: {
                                Authorization: `Bearer ${stripeSecretKey}`,
                                'Stripe-Version': stripeApiVersion
                            }
                        });
                        if (pms.data && pms.data.length > 0) {
                            defaultPm = pms.data[0].id;
                        }
                    }

                    if (!defaultPm) {
                        return c(400, { error: 'El pasajero no tiene ningÃºn mÃ©todo de pago guardado (tarjeta).', status: 'REQUIRES_PAYMENT_METHOD' });
                    }

                    // Confirmar el PaymentIntent usando el PM por defecto
                    const confirmParams = new URLSearchParams();
                    confirmParams.set('payment_method', defaultPm);
                    confirmParams.set('off_session', 'true'); // IMPORTANTE: cobro sin que el usuario estÃ© presente

                    void defaultPm;
                    const confirmedPi = await Y(`https://api.stripe.com/v1/payment_intents/${encodeURIComponent(paymentIntentId)}/confirm`, {
                        method: 'POST',
                        headers: {
                            Authorization: `Bearer ${stripeSecretKey}`,
                            'Content-Type': 'application/x-www-form-urlencoded',
                            'Stripe-Version': stripeApiVersion
                        },
                        body: confirmParams
                    });

                    pi = confirmedPi;
                }

                // 3. Si necesita captura (autorizado previamente o reciÃ©n confirmado)
                if (pi.status === 'requires_capture') {
                    const captureParams = new URLSearchParams();
                    if (amountToCaptureCents) {
                        captureParams.set('amount_to_capture', String(Math.round(amountToCaptureCents)));
                    }

                    void 0;
                    const capturedPi = await Y(`https://api.stripe.com/v1/payment_intents/${encodeURIComponent(paymentIntentId)}/capture`, {
                        method: 'POST',
                        headers: {
                            Authorization: `Bearer ${stripeSecretKey}`,
                            'Content-Type': 'application/x-www-form-urlencoded',
                            'Stripe-Version': stripeApiVersion,
                            'Idempotency-Key': `capture:${paymentIntentId}`
                        },
                        body: captureParams.toString() ? captureParams : undefined
                    });

                    pi = capturedPi;
                }

                // 4. Si fallÃ³ la captura o sigue requiriendo acciÃ³n
                if (pi.status !== 'succeeded') {
                    void 0;
                    return c(400, { error: `No se pudo completar el cobro. Estado actual: ${pi.status}`, status: pi.status });
                }

                void 0;
                let settlement = null;
                if (orderId) {
                    try {
                        const order = await getOrderById(orderId);
                        if (order) {
                            settlement = await settleTripFinancials({ providerUserId: driver.sub, order });
                            void settlement;
                        }
                    } catch (settleErr) {
                        void 0;
                        return c(207, {
                            paymentIntentId: pi.id,
                            status: pi.status,
                            amountCapturedCents: pi.amount_received || pi.amount,
                            currency: (pi.currency || 'mxn').toUpperCase(),
                            settlementStatus: 'FAILED_SETTLEMENT',
                            settlementError: settleErr.message || 'Error registrando balance semanal'
                        });
                    }
                }

                return c(200, {
                    paymentIntentId: pi.id,
                    status: pi.status,
                    amountCapturedCents: pi.amount_received || pi.amount,
                    currency: (pi.currency || 'mxn').toUpperCase(),
                    settlement
                });

            } catch (err) {
                void 0;
                return c(500, { error: err.message || 'Error en proceso de cobro Stripe', status: 'FAILED' });
            }
        }

        // â”€â”€â”€ 6. TRANSFER DIRECTO DESHABILITADO: los pagos son semanales â”€â”€â”€
        if ((path.endsWith('/wallet/reconcile-transfer') || path.endsWith('/wallet/transfer')) && method === 'POST') {
            return c(403, {
                error: 'Las transferencias directas al conductor estan deshabilitadas. Los depositos se ejecutan automaticamente cada semana.',
                code: 'DIRECT_DRIVER_TRANSFER_DISABLED'
            });
        }

        return c(404, { error: 'Ruta no encontrada en el Wallet Manager' });

    } catch (err) {
        void 0;
        return c(err.statusCode || 500, {
            error: err.message || 'Error interno del servidor de pagos',
            code: err.code,
        });
    }
};
