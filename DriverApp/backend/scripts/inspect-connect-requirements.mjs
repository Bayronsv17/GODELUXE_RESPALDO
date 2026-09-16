import { readFileSync } from 'node:fs';
import { SignatureV4 } from '@smithy/signature-v4';
import { HttpRequest } from '@smithy/protocol-http';
import { Sha256 } from '@aws-crypto/sha256-js';
import { SecretsManagerClient, GetSecretValueCommand } from '@aws-sdk/client-secrets-manager';
const local = JSON.parse(readFileSync(new URL('../../amplify/.config/local-aws-info.json', import.meta.url), 'utf8')).dev;
const aws = JSON.parse(readFileSync(local.awsConfigFilePath, 'utf8'));
const region = 'us-east-1';
const host = `lambda.${region}.amazonaws.com`;
const path = '/2015-03-31/functions/godeluxe-driver-sandbox-DriverApiFunction-eBs5Ai1mr08W/configuration';
const signer = new SignatureV4({ credentials: aws.credentials, region, service: 'lambda', sha256: Sha256 });
const signed = await signer.sign(new HttpRequest({ method: 'GET', protocol: 'https:', hostname: host, path, headers: { host } }));
const response = await fetch(`https://${host}${path}`, { headers: signed.headers });
if (!response.ok) throw Error(`Lambda HTTP ${response.status}`);
const config = await response.json();
const arn = config.Environment.Variables.STRIPE_SECRET_ARN;
if (!arn) throw Error('No Stripe secret ARN');
const secrets = new SecretsManagerClient({ region, credentials: aws.credentials });
const secretValue = (await secrets.send(new GetSecretValueCommand({ SecretId: arn }))).SecretString;
let key;
try { const value = JSON.parse(secretValue); key = value.STRIPE_SECRET_KEY ?? value.secretKey; } catch { key = secretValue; }
if (!key?.startsWith('sk_test_')) throw Error('Sandbox only');
async function stripe(path) {
  const result = await fetch(`https://api.stripe.com/v1/${path}`, { headers: { Authorization: `Bearer ${key}` } });
  if (!result.ok) throw Error(`Stripe HTTP ${result.status}`);
  return result.json();
}
const country = await stripe('country_specs/MX');
console.log(JSON.stringify({ country: country.id, verificationFields: country.verification_fields.individual }));
let after;
do {
  const page = await stripe(`accounts?limit=100${after ? `&starting_after=${after}` : ''}`);
  for (const account of page.data) {
    if (account.email !== 'benkin088+8@gmail.com') continue;
    console.log(JSON.stringify({ accountId: account.id, type: account.type, controller: account.controller, requirements: account.requirements, payoutsEnabled: account.payouts_enabled, chargesEnabled: account.charges_enabled, businessType: account.business_type }));
  }
  after = page.has_more ? page.data.at(-1).id : undefined;
} while (after);
