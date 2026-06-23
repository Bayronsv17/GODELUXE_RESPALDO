const { SSM } = require('@aws-sdk/client-ssm');
const https = require('https');

const ssmClient = new SSM({ region: "us-east-1" });

async function getStripeKey() {
    const response = await ssmClient.getParameters({
        Names: ['/amplify/shared/godeluxe/STRIPE_SECRET_KEY'],
        WithDecryption: true,
    });
    return response.Parameters[0].Value;
}

function fetchStripe(path, method, key, bodyParams) {
    return new Promise((resolve, reject) => {
        const req = https.request(`https://api.stripe.com/v1${path}`, {
            method,
            headers: {
                Authorization: `Bearer ${key}`,
                'Content-Type': 'application/x-www-form-urlencoded',
            }
        }, (res) => {
            let data = '';
            res.on('data', d => data += d);
            res.on('end', () => {
                const parsed = JSON.parse(data);
                if (res.statusCode >= 400) reject(parsed);
                else resolve(parsed);
            });
        });
        if (bodyParams) {
            req.write(bodyParams.toString());
        }
        req.end();
    });
}

async function run() {
    try {
        const key = await getStripeKey();
        console.log("Got key!");
        
        // 1. Get PaymentIntent
        const piId = 'pi_3TkowGEzGjlNGMlK1UvA4JvV'; // From user screenshot
        const pi = await fetchStripe(`/payment_intents/${piId}`, 'GET', key);
        console.log("PI status:", pi.status);
        console.log("Charge ID:", pi.latest_charge);
        
        // 2. We need the accountId. The driver is Juan Lerez?
        // Wait, I need the Connected Account ID. I'll get it from DynamoDB.
        const { DynamoDBClient } = require("@aws-sdk/client-dynamodb");
        const { DynamoDBDocumentClient, ScanCommand } = require("@aws-sdk/lib-dynamodb");
        const docClient = DynamoDBDocumentClient.from(new DynamoDBClient({ region: "us-east-1" }));
        
        const providers = await docClient.send(new ScanCommand({
            TableName: "Provider-ighbnatywjdc3jucff2n4suz7u-dev" // Table name from index.js
        }));
        
        const provider = providers.Items.find(p => p.stripeAccountId);
        if (!provider) throw new Error("No provider with stripeAccountId found");
        
        console.log("Found Stripe Account ID:", provider.stripeAccountId);
        
        // 3. Do transfer
        const driverCents = Math.round(pi.amount * 0.80);
        const params = new URLSearchParams();
        params.set('amount', driverCents);
        params.set('currency', pi.currency);
        params.set('destination', provider.stripeAccountId);
        params.set('source_transaction', pi.latest_charge);
        
        const transfer = await fetchStripe('/transfers', 'POST', key, params);
        console.log("Transfer successful:", transfer.id);
        
    } catch (e) {
        console.error("Error:", e);
    }
}

run();
