import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { SignatureV4 } from '@smithy/signature-v4';
import { HttpRequest } from '@smithy/protocol-http';
import { Sha256 } from '@aws-crypto/sha256-js';

// Read-only source inspection. No Stripe credentials are read or used, no
// payment is queried, and Lambda configuration is neither printed nor saved.
const local = JSON.parse(readFileSync(new URL('../../amplify/.config/local-aws-info.json', import.meta.url), 'utf8')).dev;
const aws = JSON.parse(readFileSync(local.awsConfigFilePath, 'utf8'));
const region = aws.region || 'us-east-1';
const hostname = `lambda.${region}.amazonaws.com`;
const signer = new SignatureV4({ credentials: aws.credentials, region, service: 'lambda', sha256: Sha256 });
const functions = {
  capture: 'amplify-goDeluxe-christia-createPaymentIntentlambd-EAAteUSHZKIT',
  webhook: 'amplify-goDeluxe-christia-stripeWebhooklambda35857-F8AACyxNCJ8Q',
  stale: 'amplify-goDeluxe-christia-captureStalePaymentslamb-bUTaa5SRfOzx',
};
const directory = new URL('../.verification/future-trip-settlement/', import.meta.url);
mkdirSync(directory, { recursive: true });
const evidence = [];
for (const [name, functionName] of Object.entries(functions)) {
  const path = `/2015-03-31/functions/${functionName}`;
  const signed = await signer.sign(new HttpRequest({ method: 'GET', protocol: 'https:', hostname, path, headers: { host: hostname } }));
  const response = await fetch(`https://${hostname}${path}`, { headers: signed.headers, signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error(`Lambda source inspection HTTP ${response.status}`);
  const deployed = await response.json();
  const code = await fetch(deployed.Code.Location, { signal: AbortSignal.timeout(20000) });
  if (!code.ok) throw new Error(`Source download HTTP ${code.status}`);
  const zip = Buffer.from(await code.arrayBuffer());
  const sha256 = createHash('sha256').update(zip).digest('base64');
  if (sha256 !== deployed.Configuration.CodeSha256) throw new Error('Source checksum mismatch');
  writeFileSync(new URL(`${name}.zip`, directory), zip);
  evidence.push({ name, functionName, modified: deployed.Configuration.LastModified, sha256 });
}
writeFileSync(new URL('evidence.json', directory), JSON.stringify({ checkedAt: new Date().toISOString(), functions: evidence }, null, 2));
console.log(JSON.stringify(evidence, null, 2));
