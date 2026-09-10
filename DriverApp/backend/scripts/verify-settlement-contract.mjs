import { readFileSync, writeFileSync } from 'node:fs';
import { SignatureV4 } from '@smithy/signature-v4';
import { HttpRequest } from '@smithy/protocol-http';
import { Sha256 } from '@aws-crypto/sha256-js';
const local = JSON.parse(readFileSync(new URL('../../amplify/.config/local-aws-info.json', import.meta.url), 'utf8')).dev;
const aws = JSON.parse(readFileSync(local.awsConfigFilePath, 'utf8'));
const region = aws.region || 'us-east-1';
async function get(service, path, query = {}) {
  const hostname = `${service}.${region}.amazonaws.com`;
  const signer = new SignatureV4({ credentials: aws.credentials, region, service, sha256: Sha256 });
  const signed = await signer.sign(new HttpRequest({ method: 'GET', protocol: 'https:', hostname, path, query, headers: { host: hostname } }));
  const url = new URL(`https://${hostname}${path}`);
  Object.entries(query).forEach(([key, value]) => url.searchParams.set(key, value));
  const response = await fetch(url, { headers: signed.headers, signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error(`${service} contract inspection HTTP ${response.status}`);
  return response;
}
const evidence = JSON.parse(readFileSync(new URL('../.verification/future-trip-settlement/evidence.json', import.meta.url)));
const driver = await (await get('lambda', '/2015-03-31/functions/godeluxe-driver-sandbox-DriverApiFunction-eBs5Ai1mr08W/configuration')).json();
const endpoint = driver.Environment.Variables.APPSYNC_GRAPHQL_URL;
const functions = [];
for (const expected of evidence.functions) {
  const config = await (await get('lambda', `/2015-03-31/functions/${expected.functionName}/configuration`)).json();
  functions.push({ name: expected.name, sameGraphqlAsDriver: config.Environment.Variables.GRAPHQL_ENDPOINT === endpoint,
    unchangedSource: config.CodeSha256 === expected.sha256, runtime: config.Runtime, state: config.State });
}
const apis = await (await get('appsync', '/v1/apis')).json();
const api = apis.graphqlApis.find(item => item.uris?.GRAPHQL === endpoint);
if (!api) throw new Error('Driver GraphQL API not found');
const schema = await (await get('appsync', `/v1/apis/${api.apiId}/schema`, { format: 'SDL', includeDirectives: 'true' })).text();
const fields = ['paymentCapturedAt', 'amountCapturedCents', 'platformFeeAmountCents', 'providerEarningsAmountCents'];
const update = schema.match(/input UpdateOrderInput\s*\{[^}]+\}/)?.[0] ?? '';
const condition = schema.match(/input ModelOrderConditionInput\s*\{[^}]+\}/)?.[0] ?? '';
const result = { checkedAt: new Date().toISOString(), functions,
  financialFieldsSupported: fields.every(field => new RegExp(`\\b${field}:`).test(update)),
  concurrencySupported: ['updatedAt', 'status', 'paymentIntentId', 'paymentProvider'].every(field => new RegExp(`\\b${field}:`).test(condition)),
};
writeFileSync(new URL('../.verification/future-trip-settlement/contract.json', import.meta.url), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
