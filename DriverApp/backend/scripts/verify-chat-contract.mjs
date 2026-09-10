import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { SignatureV4 } from '@smithy/signature-v4';
import { HttpRequest } from '@smithy/protocol-http';
import { Sha256 } from '@aws-crypto/sha256-js';

// Read-only AWS inspection. Credentials and presigned download URLs never leave memory.
const local = JSON.parse(readFileSync(new URL('../../amplify/.config/local-aws-info.json', import.meta.url), 'utf8')).dev;
const aws = JSON.parse(readFileSync(local.awsConfigFilePath, 'utf8'));
const region = aws.region || 'us-east-1';
async function get(service, path, query) {
  const hostname = `${service}.${region}.amazonaws.com`;
  const signer = new SignatureV4({ credentials: aws.credentials, region, service, sha256: Sha256 });
  const signed = await signer.sign(new HttpRequest({ method: 'GET', protocol: 'https:', hostname, path, query, headers: { host: hostname } }));
  const url = new URL(`https://${hostname}${path}`);
  for (const [key, value] of Object.entries(query ?? {})) url.searchParams.set(key, value);
  const response = await fetch(url, { headers: signed.headers, signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error(`${service} HTTP ${response.status}: ${(await response.json()).message ?? 'request rejected'}`);
  return response;
}
const functionName = 'godeluxe-driver-sandbox-DriverApiFunction-eBs5Ai1mr08W';
const deployed = await (await get('lambda', `/2015-03-31/functions/${functionName}`)).json();
const endpoint = deployed.Configuration.Environment.Variables.APPSYNC_GRAPHQL_URL;
const apis = await (await get('appsync', '/v1/apis')).json();
const apiId = apis.graphqlApis.find(api => api.uris?.GRAPHQL === endpoint)?.apiId;
if (!apiId) throw new Error('Deployed AppSync endpoint not found in API inventory');
const schema = await (await get('appsync', `/v1/apis/${apiId}/schema`, { format: 'SDL', includeDirectives: 'true' })).text();
const definition = schema.match(/input CreateMessageInput\s*\{[^}]+\}/)?.[0];
if (!definition) throw new Error('CreateMessageInput missing from deployed schema');
const zip = Buffer.from(await (await fetch(deployed.Code.Location, { signal: AbortSignal.timeout(30000) })).arrayBuffer());
const actualHash = createHash('sha256').update(zip).digest('base64');
if (actualHash !== deployed.Configuration.CodeSha256) throw new Error('Downloaded Lambda hash mismatch');
const directory = new URL('../.verification/chat-contract/', import.meta.url);
mkdirSync(directory, { recursive: true });
writeFileSync(new URL('deployed.zip', directory), zip);
const evidence = { checkedAt: new Date().toISOString(), functionName, lastModified: deployed.Configuration.LastModified, codeSha256Base64: actualHash, codeSha256: createHash('sha256').update(zip).digest('hex'), createMessageInput: definition };
writeFileSync(new URL('evidence.json', directory), JSON.stringify(evidence, null, 2));
console.log(JSON.stringify(evidence, null, 2));
