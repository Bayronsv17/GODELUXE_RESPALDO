const crypto = require('crypto');
const https = require('https');
const { DynamoDBClient } = require("@aws-sdk/client-dynamodb");
const { DynamoDBDocumentClient, GetCommand, QueryCommand, UpdateCommand } = require("@aws-sdk/lib-dynamodb");

const dbClient = new DynamoDBClient({ region: "us-east-1" });
const docClient = DynamoDBDocumentClient.from(dbClient);
const TABLE_NAME = process.env.API_GODELUXE_PROVIDERTABLE_NAME || "Provider-ighbnatywjdc3jucff2n4suz7u-dev";
const ORDER_TABLE_NAME = process.env.API_GODELUXE_ORDERTABLE_NAME || "Order-ighbnatywjdc3jucff2n4suz7u-dev";
const CAR_TABLE_NAME = process.env.API_GODELUXE_CARTABLE_NAME || "Car-ighbnatywjdc3jucff2n4suz7u-dev";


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
        console.warn('SSM Parameter Store resolution failed or bypassed:', error.message);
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
                    reject(new Error(data || `Stripe request failed with status: ${res.statusCode}`));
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
        console.error('Error parseando token JWT:', e);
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
        console.error("Error consultando la cuenta Stripe en DynamoDB:", err);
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

const getStripePaymentIntent = async (paymentIntentId) => {
    return Y(`https://api.stripe.com/v1/payment_intents/${encodeURIComponent(paymentIntentId)}`, {
        method: 'GET',
        headers: {
            Authorization: `Bearer ${stripeSecretKey}`,
            'Stripe-Version': stripeApiVersion
        }
    });
};

const getStripeTransfer = async (transferId) => {
    return Y(`https://api.stripe.com/v1/transfers/${encodeURIComponent(transferId)}`, {
        method: 'GET',
        headers: {
            Authorization: `Bearer ${stripeSecretKey}`,
            'Stripe-Version': stripeApiVersion
        }
    });
};

const markPaymentIntentWithTransfer = async (paymentIntentId, transfer, orderId) => {
    const params = new URLSearchParams();
    params.set('metadata[driverTransferId]', transfer.id);
    params.set('metadata[driverTransferAmountCents]', String(transfer.amount));
    params.set('metadata[driverTransferCurrency]', transfer.currency || 'mxn');
    if (orderId) params.set('metadata[orderId]', String(orderId));

    return Y(`https://api.stripe.com/v1/payment_intents/${encodeURIComponent(paymentIntentId)}`, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${stripeSecretKey}`,
            'Content-Type': 'application/x-www-form-urlencoded',
            'Stripe-Version': stripeApiVersion
        },
        body: params
    });
};

const ensureDriverTransfer = async ({ driverSub, paymentIntentId, orderId }) => {
    if (!paymentIntentId) {
        throw new Error('paymentIntentId es requerido');
    }

    const accountId = await getStripeAccountIdFromDB(driverSub);
    if (!accountId) {
        const err = new Error('El conductor no tiene cuenta Stripe vinculada. Completa el onboarding primero.');
        err.statusCode = 400;
        throw err;
    }

    const pi = await getStripePaymentIntent(paymentIntentId);

    if (pi.status !== 'succeeded') {
        const err = new Error(`El PaymentIntent tiene status "${pi.status}". Solo se puede transferir si fue capturado (succeeded).`);
        err.statusCode = 400;
        throw err;
    }

    const existingTransferId = pi.metadata?.driverTransferId;
    if (existingTransferId) {
        const existingTransfer = await getStripeTransfer(existingTransferId);
        console.info(`[Transfer] Ya existia transfer para PI ${paymentIntentId}. transferId=${existingTransfer.id}`);
        return {
            transferId: existingTransfer.id,
            amountCents: existingTransfer.amount,
            currency: (existingTransfer.currency || 'mxn').toUpperCase(),
            destination: existingTransfer.destination,
            status: 'ALREADY_TRANSFERRED'
        };
    }

    const chargeId = pi.latest_charge;
    if (!chargeId) {
        const err = new Error('El PaymentIntent no tiene charge asociado.');
        err.statusCode = 400;
        throw err;
    }

    const grossCents = pi.amount_received || pi.amount;
    const driverCents = Math.round(grossCents * 0.80);

    console.info(`[Transfer] gross=${grossCents} | driver(80%)=${driverCents} | dest=${accountId} | chargeId=${chargeId}`);

    const transferParams = new URLSearchParams();
    transferParams.set('amount', String(driverCents));
    transferParams.set('currency', pi.currency || 'mxn');
    transferParams.set('destination', accountId);
    transferParams.set('source_transaction', chargeId);
    transferParams.set('transfer_group', orderId ? `order_${orderId}` : `pi_${paymentIntentId}`);
    transferParams.set('metadata[paymentIntentId]', paymentIntentId);
    transferParams.set('metadata[driverSub]', driverSub);
    if (orderId) transferParams.set('metadata[orderId]', String(orderId));

    const transfer = await Y('https://api.stripe.com/v1/transfers', {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${stripeSecretKey}`,
            'Content-Type': 'application/x-www-form-urlencoded',
            'Stripe-Version': stripeApiVersion,
            'Idempotency-Key': `transfer:${paymentIntentId}:${driverSub}`
        },
        body: transferParams
    });

    await markPaymentIntentWithTransfer(paymentIntentId, transfer, orderId);

    console.info(`[Transfer] Completado. transferId=${transfer.id} | amount=${transfer.amount} ${transfer.currency}`);

    return {
        transferId: transfer.id,
        amountCents: transfer.amount,
        currency: (transfer.currency || 'mxn').toUpperCase(),
        destination: transfer.destination,
        status: 'TRANSFERRED'
    };
};

const ensureDriverTransferForOrder = async ({ paymentIntentId, orderId }) => {
    if (!orderId) {
        const err = new Error('orderId es requerido para reconciliar sin token de conductor');
        err.statusCode = 400;
        throw err;
    }

    const driverSub = await getDriverSubFromOrder(orderId);
    return ensureDriverTransfer({ driverSub, paymentIntentId, orderId });
};

const getRawBody = (event) => {
    if (event.isBase64Encoded) {
        return Buffer.from(event.body || '', 'base64').toString('utf8');
    }
    return event.body || '';
};

const verifyStripeWebhookSignature = (rawBody, signatureHeader, webhookSecret) => {
    if (!webhookSecret) {
        console.warn('[Stripe Webhook] STRIPE_WEBHOOK_SECRET no configurado; firma no verificada.');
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

    console.info(`[Stripe Webhook] Evento recibido: ${stripeEvent.type}`);

    if (stripeEvent.type !== 'payment_intent.succeeded' && stripeEvent.type !== 'charge.succeeded') {
        return c(200, { received: true, ignored: stripeEvent.type });
    }

    let paymentIntentId = null;
    let orderId = null;

    const object = stripeEvent.data?.object || {};
    if (stripeEvent.type === 'payment_intent.succeeded') {
        paymentIntentId = object.id;
        orderId = object.metadata?.orderId;
    } else if (stripeEvent.type === 'charge.succeeded') {
        paymentIntentId = typeof object.payment_intent === 'string'
            ? object.payment_intent
            : object.payment_intent?.id;
        orderId = object.metadata?.orderId;
    }

    if (!paymentIntentId) {
        console.warn('[Stripe Webhook] Evento sin paymentIntentId.');
        return c(200, { received: true, skipped: 'NO_PAYMENT_INTENT' });
    }

    if (!orderId) {
        const pi = await getStripePaymentIntent(paymentIntentId);
        orderId = pi.metadata?.orderId;
    }

    if (!orderId) {
        console.warn(`[Stripe Webhook] PI ${paymentIntentId} sin orderId en metadata.`);
        return c(200, { received: true, skipped: 'NO_ORDER_ID', paymentIntentId });
    }

    const transferResult = await ensureDriverTransferForOrder({ paymentIntentId, orderId });
    console.info(`[Stripe Webhook] Transfer asegurado para orden ${orderId}: ${transferResult.transferId}`);

    return c(200, {
        received: true,
        paymentIntentId,
        orderId,
        transfer: transferResult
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
            throw new Error(`No se encontrÃ³ registro del proveedor para el userId ${driverId}`);
        }

        // Actualizamos usando su ID principal
        await docClient.send(new UpdateCommand({
            TableName: TABLE_NAME,
            Key: { id: provider.id },
            UpdateExpression: "SET stripeAccountId = :stripeAccountId",
            ExpressionAttributeValues: {
                ":stripeAccountId": accountId
            }
        }));
        console.info(`[DB] stripeAccountId guardado con Ã©xito para el proveedor ${provider.id}`);
    } catch (err) {
        console.error("Error guardando la cuenta de Stripe en DynamoDB:", err);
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

exports.handler = async (event) => {
    const incomingMethod = event.httpMethod || event.requestContext?.http?.method;
    const incomingPath = event.path || event.rawPath || event.requestContext?.http?.path;
    console.info('Evento de Billetera Recibido:', incomingMethod, incomingPath);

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

    // Resolver parÃ¡metros secretos en ejecuciÃ³n
    if (!stripeSecretKey) {
        await internalAmplifyFunctionResolveSsmParams();
        stripeSecretKey = process.env.STRIPE_SECRET_KEY;
    }

    if (!stripeSecretKey) {
        return c(500, { error: 'Falta configurar STRIPE_SECRET_KEY en el backend' });
    }

    if (path.endsWith('/wallet/stripe-webhook') && method === 'POST') {
        try {
            return await handleStripeWebhook(event);
        } catch (err) {
            console.error('[Stripe Webhook] Error procesando evento:', err);
            return c(err.statusCode || 500, { error: err.message || 'Error procesando webhook Stripe' });
        }
    }

    // Autenticar al conductor desde Cognito
    const driver = getDriverInfoFromToken(event);
    if (!driver || !driver.sub) {
        return c(401, { error: 'No autorizado. Se requiere token JWT vÃ¡lido.' });
    }

    try {
        // â”€â”€â”€ 1. VINCULACIÃ“N / REGISTRO DE CUENTA (/wallet/onboard) â”€â”€â”€
        if (path.endsWith('/wallet/onboard') && method === 'POST') {
            let accountId = await getStripeAccountIdFromDB(driver.sub);

            let reqBody = {};
            try { reqBody = JSON.parse(event.body || '{}'); } catch(e){}

            // Si no tiene cuenta Stripe registrada, la creamos Express
            if (!accountId) {
                const searchParams = new URLSearchParams();
                searchParams.set("type", "express");
                searchParams.set("country", "MX");
                searchParams.set("business_type", "individual");
                searchParams.set("capabilities[transfers][requested]", "true");
                if (driver.email) {
                    searchParams.set("email", driver.email);
                }

                const account = await Y("https://api.stripe.com/v1/accounts", {
                    method: "POST",
                    headers: {
                        Authorization: `Bearer ${stripeSecretKey}`,
                        "Content-Type": "application/x-www-form-urlencoded"
                    },
                    body: searchParams
                });

                accountId = account.id;
                await saveStripeAccountIdToDB(driver.sub, accountId);
            }

            // Generar enlace temporal de Onboarding usando el host de la peticiÃ³n actual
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
                    "Content-Type": "application/x-www-form-urlencoded"
                },
                body: linkParams
            });

            return c(200, { url: accountLink.url });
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
            const accountId = await getStripeAccountIdFromDB(driver.sub);
            if (!accountId) {
                return c(400, { error: 'Cuenta Stripe no vinculada' });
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
                currency: 'mxn'
            });
        }

        // â”€â”€â”€ 4. TRANSFERENCIA A BANCO / RETIRO (/wallet/payout) â”€â”€â”€
        if (path.endsWith('/wallet/payout') && method === 'POST') {
            const accountId = await getStripeAccountIdFromDB(driver.sub);
            if (!accountId) {
                return c(400, { error: 'Cuenta Stripe no vinculada' });
            }

            let reqBody = {};
            try { reqBody = JSON.parse(event.body || '{}'); } catch(e){}
            let amount = reqBody.amountCents;

            // Si el monto no viene o es 0, retirar todo lo disponible
            if (!amount) {
                const bal = await Y("https://api.stripe.com/v1/balance", {
                    method: "GET",
                    headers: {
                        Authorization: `Bearer ${stripeSecretKey}`,
                        "Stripe-Version": stripeApiVersion,
                        "Stripe-Account": accountId
                    }
                });
                amount = bal.available?.find(b => b.currency === 'mxn')?.amount || 0;
            }

            if (amount <= 0) {
                return c(400, { error: 'Saldo insuficiente para transferir' });
            }

            const payBody = new URLSearchParams();
            payBody.set("amount", String(amount));
            payBody.set("currency", "mxn");

            const pay = await Y("https://api.stripe.com/v1/payouts", {
                method: "POST",
                headers: {
                    Authorization: `Bearer ${stripeSecretKey}`,
                    "Content-Type": "application/x-www-form-urlencoded",
                    "Stripe-Account": accountId
                },
                body: payBody
            });

            return c(200, {
                id: pay.id,
                amount: pay.amount,
                status: pay.status,
                arrivalDate: new Date(pay.arrival_date * 1000).toISOString()
            });
        }

        // â”€â”€â”€ 5. HISTORIAL DE RETIROS (/wallet/transactions) â”€â”€â”€
        if (path.endsWith('/wallet/transactions') && method === 'GET') {
            const accountId = await getStripeAccountIdFromDB(driver.sub);
            if (!accountId) {
                return c(200, []); // Array vacÃ­o
            }

            const payouts = await Y("https://api.stripe.com/v1/payouts?limit=20", {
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

            return c(200, list);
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

                    console.info(`[Wallet Capture] Confirmando PI ${paymentIntentId} con PM ${defaultPm} (off_session)...`);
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

                    console.info(`[Wallet Capture] Capturando PI ${paymentIntentId}...`);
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
                    console.warn(`[Wallet Capture] PI no completado. Estado final: ${pi.status}`);
                    return c(400, { error: `No se pudo completar el cobro. Estado actual: ${pi.status}`, status: pi.status });
                }

                console.info(`[Wallet Capture] âœ… PI ${paymentIntentId} capturado con Ã©xito.`);
                let transferResult = null;
                try {
                    transferResult = await ensureDriverTransfer({
                        driverSub: driver.sub,
                        paymentIntentId,
                        orderId
                    });
                    console.info(`[Wallet Capture] Transfer asegurado para PI ${paymentIntentId}: ${transferResult.transferId}`);
                } catch (transferErr) {
                    console.error('[Wallet Capture] Pago capturado, pero fallo el transfer al conductor:', transferErr);
                    return c(207, {
                        paymentIntentId: pi.id,
                        status: pi.status,
                        amountCapturedCents: pi.amount_received || pi.amount,
                        currency: (pi.currency || 'mxn').toUpperCase(),
                        transferStatus: 'FAILED_TRANSFER',
                        transferError: transferErr.message || 'Error creando transfer al conductor'
                    });
                }

                return c(200, {
                    paymentIntentId: pi.id,
                    status: pi.status,
                    amountCapturedCents: pi.amount_received || pi.amount,
                    currency: (pi.currency || 'mxn').toUpperCase(),
                    transfer: transferResult
                });

            } catch (err) {
                console.error('[Wallet Capture] Error al confirmar/capturar:', err);
                return c(500, { error: err.message || 'Error en proceso de cobro Stripe', status: 'FAILED' });
            }
        }

        // â”€â”€â”€ 6. TRANSFER AL CONDUCTOR TRAS CAPTURA (/wallet/transfer) â”€â”€â”€
        if (path.endsWith('/wallet/reconcile-transfer') && method === 'POST') {
            let reqBody = {};
            try { reqBody = JSON.parse(event.body || '{}'); } catch(e){}

            const { paymentIntentId, orderId } = reqBody;
            if (!paymentIntentId) {
                return c(400, { error: 'paymentIntentId es requerido' });
            }

            try {
                const transferResult = await ensureDriverTransfer({
                    driverSub: driver.sub,
                    paymentIntentId,
                    orderId
                });
                return c(200, transferResult);
            } catch (err) {
                return c(err.statusCode || 500, { error: err.message || 'Error creando transfer al conductor' });
            }
        }

        if (path.endsWith('/wallet/transfer') && method === 'POST') {
            let reqBody = {};
            try { reqBody = JSON.parse(event.body || '{}'); } catch(e){}

            const { paymentIntentId, orderId } = reqBody;
            if (!paymentIntentId) {
                return c(400, { error: 'paymentIntentId es requerido' });
            }

            try {
                const transferResult = await ensureDriverTransfer({
                    driverSub: driver.sub,
                    paymentIntentId,
                    orderId
                });
                return c(200, transferResult);
            } catch (err) {
                return c(err.statusCode || 500, { error: err.message || 'Error creando transfer al conductor' });
            }

            // 1. Obtener cuenta Stripe Connect del conductor autenticado
            const accountId = await getStripeAccountIdFromDB(driver.sub);
            if (!accountId) {
                return c(400, { error: 'El conductor no tiene cuenta Stripe vinculada. Completa el onboarding primero.' });
            }

            // 2. Obtener el PaymentIntent para encontrar el charge y el monto real capturado
            const pi = await Y(`https://api.stripe.com/v1/payment_intents/${encodeURIComponent(paymentIntentId)}`, {
                method: 'GET',
                headers: {
                    Authorization: `Bearer ${stripeSecretKey}`,
                    'Stripe-Version': stripeApiVersion
                }
            });

            if (pi.status !== 'succeeded') {
                return c(400, { error: `El PaymentIntent tiene status "${pi.status}". Solo se puede transferir si fue capturado (succeeded).` });
            }

            const chargeId = pi.latest_charge;
            if (!chargeId) {
                return c(400, { error: 'El PaymentIntent no tiene charge asociado.' });
            }

            // 3. Calcular monto neto del conductor (80% del monto capturado, 20% plataforma)
            const grossCents = pi.amount_received || pi.amount;
            const driverCents = Math.round(grossCents * 0.80);

            console.info(`[Transfer] gross=${grossCents} | driver(80%)=${driverCents} | dest=${accountId} | chargeId=${chargeId}`);

            // 4. Crear el Stripe Transfer hacia la cuenta Connect del conductor
            const transferParams = new URLSearchParams();
            transferParams.set('amount', String(driverCents));
            transferParams.set('currency', pi.currency || 'mxn');
            transferParams.set('destination', accountId);
            transferParams.set('source_transaction', chargeId);
            if (orderId) transferParams.set('metadata[orderId]', String(orderId));
            transferParams.set('metadata[driverSub]', driver.sub);

            const transfer = await Y('https://api.stripe.com/v1/transfers', {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${stripeSecretKey}`,
                    'Content-Type': 'application/x-www-form-urlencoded',
                    'Stripe-Version': stripeApiVersion,
                    'Idempotency-Key': `transfer:${paymentIntentId}:${driver.sub}`
                },
                body: transferParams
            });

            console.info(`[Transfer] âœ… Completado. transferId=${transfer.id} | amount=${transfer.amount} ${transfer.currency}`);

            return c(200, {
                transferId: transfer.id,
                amountCents: transfer.amount,
                currency: (transfer.currency || 'mxn').toUpperCase(),
                destination: transfer.destination,
                status: 'TRANSFERRED'
            });
        }

        return c(404, { error: 'Ruta no encontrada en el Wallet Manager' });

    } catch (err) {
        console.error('Error procesando peticiÃ³n en Wallet:', err);
        return c(500, { error: err.message || 'Error interno del servidor de pagos' });
    }
};
