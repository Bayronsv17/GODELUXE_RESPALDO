const crypto = require('crypto');
const https = require('https');
const { DynamoDBClient } = require("@aws-sdk/client-dynamodb");
const { DynamoDBDocumentClient, QueryCommand, UpdateCommand } = require("@aws-sdk/lib-dynamodb");

const dbClient = new DynamoDBClient({ region: "us-east-1" });
const docClient = DynamoDBDocumentClient.from(dbClient);
const TABLE_NAME = process.env.API_GODELUXE_PROVIDERTABLE_NAME || "Provider-ighbnatywjdc3jucff2n4suz7u-dev";


// Resolver de SSM de AWS Amplify (para extraer secretos en producción)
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

// Variable para la llave de Stripe (inicializada vacía, se llena por SSM o variables de entorno)
let stripeSecretKey = process.env.STRIPE_SECRET_KEY;
const stripeApiVersion = "2024-06-20";

// Helper para hacer fetch HTTP directo a Stripe (evita la pesada librería 'stripe')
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

        // Decodificación rápida sin verificación criptográfica (para desarrollo o si API Gateway ya lo validó)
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

// ─── CONEXIÓN REAL A DYNAMODB (AWS SDK v3) ───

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
            throw new Error(`No se encontró registro del proveedor para el userId ${driverId}`);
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
        console.log(`[DB] stripeAccountId guardado con éxito para el proveedor ${provider.id}`);
    } catch (err) {
        console.error("Error guardando la cuenta de Stripe en DynamoDB:", err);
        throw err;
    }
};

// Formateador de respuesta estándar CORS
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
    console.log('Evento de Billetera Recibido:', event.httpMethod || event.requestContext?.http?.method, event.path);

    // Resolver preflight de CORS
    const method = event.httpMethod || event.requestContext?.http?.method;
    if (method === 'OPTIONS') {
        return c(204, {});
    }

    const path = event.path || event.rawPath || event.requestContext?.http?.path || '';

    // ─── 0. REDIRECCIÓN PÚBLICA DE RETORNO (HTML) ───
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
        <h2>¡Proceso Completado!</h2>
        <p>Tu cuenta ha sido vinculada correctamente con Stripe. Ya puedes regresar a la aplicación de conductor para empezar a operar.</p>
        <a href="${target}" class="btn">Regresar a Go Deluxe</a>
        <div class="footer-note">Si no regresas automáticamente, presiona el botón superior.</div>
    </div>
    <script>
        // Intentar redirigir de inmediato al cargar
        window.location.href = "${target}";
        
        // Reintentos de respaldo por si el navegador bloqueó la primera llamada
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

    // Resolver parámetros secretos en ejecución
    if (!stripeSecretKey) {
        await internalAmplifyFunctionResolveSsmParams();
        stripeSecretKey = process.env.STRIPE_SECRET_KEY;
    }

    if (!stripeSecretKey) {
        return c(500, { error: 'Falta configurar STRIPE_SECRET_KEY en el backend' });
    }

    // Autenticar al conductor desde Cognito
    const driver = getDriverInfoFromToken(event);
    if (!driver || !driver.sub) {
        return c(401, { error: 'No autorizado. Se requiere token JWT válido.' });
    }

    try {
        // ─── 1. VINCULACIÓN / REGISTRO DE CUENTA (/wallet/onboard) ───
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

            // Generar enlace temporal de Onboarding usando el host de la petición actual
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

        // ─── 2. CONSULTAR ESTADO DE LA CUENTA (/wallet/account) ───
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

        // ─── 3. CONSULTAR SALDO DISPONIBLE (/wallet/balance) ───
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

        // ─── 4. TRANSFERENCIA A BANCO / RETIRO (/wallet/payout) ───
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

        // ─── 5. HISTORIAL DE RETIROS (/wallet/transactions) ───
        if (path.endsWith('/wallet/transactions') && method === 'GET') {
            const accountId = await getStripeAccountIdFromDB(driver.sub);
            if (!accountId) {
                return c(200, []); // Array vacío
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
                description: `Retiro bancario •${p.destination?.last4 || '****'}`,
                createdAt: new Date(p.created * 1000).toISOString(),
                availableAt: new Date(p.arrival_date * 1000).toISOString()
            }));

            return c(200, list);
        }

        return c(404, { error: 'Ruta no encontrada en el Wallet Manager' });

    } catch (err) {
        console.error('Error procesando petición en Wallet:', err);
        return c(500, { error: err.message || 'Error interno del servidor de pagos' });
    }
};
