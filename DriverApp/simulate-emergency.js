const CryptoJS = require('crypto-js');

const APPSYNC_URL = "https://ov7qznh255elpp4icgtkbqzmvi.appsync-api.us-east-1.amazonaws.com/graphql";
const APPSYNC_JWT = process.env.APPSYNC_JWT;

const APP_SALT = 'GODELUX_SECURE_CHAT_v1';

function deriveKey(orderId) {
    return CryptoJS.SHA256(APP_SALT + orderId).toString();
}

function encryptMessage(plainText, key) {
    const iv = CryptoJS.lib.WordArray.random(16);
    const encrypted = CryptoJS.AES.encrypt(plainText, CryptoJS.enc.Hex.parse(key), {
        iv,
        mode: CryptoJS.mode.CBC,
        padding: CryptoJS.pad.Pkcs7,
    });
    return {
        ciphertext: encrypted.ciphertext.toString(CryptoJS.enc.Base64),
        iv: iv.toString(CryptoJS.enc.Base64),
    };
}

async function runGraphQL(query, variables) {
    if (!APPSYNC_JWT) {
        throw new Error("Configura APPSYNC_JWT con un token Cognito valido antes de ejecutar esta simulacion.");
    }

    const response = await fetch(APPSYNC_URL, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: APPSYNC_JWT,
        },
        body: JSON.stringify({ query, variables })
    });
    const result = await response.json();
    if (result.errors) {
        console.error("GraphQL Errors:", JSON.stringify(result.errors, null, 2));
        throw new Error("GraphQL Error");
    }
    return result.data;
}

async function simulate() {
    const driverUserId = "test-driver-999";
    const channelId = `support-${driverUserId}`;
    console.log(`=== Simulando Alerta de Emergencia y Chat ===`);
    console.log(`Driver User ID: ${driverUserId}`);
    console.log(`Canal de Soporte: ${channelId}`);

    // 1. Crear AdminNotification (Alerta SOS)
    const createNotificationMutation = `
        mutation CreateAdminNotification($input: CreateAdminNotificationInput!) {
            createAdminNotification(input: $input) {
                id
                type
                title
                message
                status
                userId
                driverUserId
                orderId
                driverName
                lat
                lng
                createdAt
            }
        }
    `;

    console.log("\n1. Enviando Alerta SOS al panel Admin...");
    const notifResult = await runGraphQL(createNotificationMutation, {
        input: {
            type: 'SOS_ALERT',
            title: '🚨 ¡SOS ACTIVO! 🚨',
            message: 'El conductor ha activado el botón de pánico.',
            status: 'PENDING',
            userId: driverUserId,
            driverUserId: driverUserId,
            orderId: "order-123",
            driverName: "Conductor de Prueba",
            lat: 19.432607,
            lng: -99.133209,
        }
    });
    console.log("Notificación creada con éxito:", notifResult.createAdminNotification);

    // 2. Cifrar y enviar mensaje inicial del chat
    const plainText = "¡Alerta SOS! He activado el botón de pánico, necesito ayuda.";
    const key = deriveKey(channelId);
    const { ciphertext, iv } = encryptMessage(plainText, key);

    const createMessageMutation = `
        mutation CreateMessage($input: CreateMessageInput!) {
            createMessage(input: $input) {
                id
                orderId
                senderId
                senderRole
                content
                iv
                createdAt
            }
        }
    `;

    console.log("\n2. Enviando mensaje cifrado en el canal de soporte...");
    const msgResult = await runGraphQL(createMessageMutation, {
        input: {
            orderId: channelId,
            senderId: driverUserId,
            senderRole: 'DRIVER',
            content: ciphertext,
            iv: iv
        }
    });
    console.log("Mensaje enviado con éxito:", msgResult.createMessage);
    console.log(`Texto plano cifrado: "${plainText}"`);
    console.log(`Ciphertext: ${ciphertext}`);
    console.log(`IV: ${iv}`);
    console.log(`\n=== Simulación Completa con Éxito ===`);
}

simulate().catch(err => {
    console.error("Fallo la simulación:", err);
});
