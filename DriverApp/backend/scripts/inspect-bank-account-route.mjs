import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { SignatureV4 } from '@smithy/signature-v4';
import { HttpRequest } from '@smithy/protocol-http';
import { Sha256 } from '@aws-crypto/sha256-js';

// Read-only inspection. Never print credentials, environment variables or signed URLs.
const local = JSON.parse(readFileSync(new URL('../../amplify/.config/local-aws-info.json', import.meta.url), 'utf8')).dev;
const aws = JSON.parse(readFileSync(local.awsConfigFilePath, 'utf8'));
const region = aws.region || 'us-east-1';
const directory = new URL('../.verification/bank-account-route/', import.meta.url);
mkdirSync(directory, { recursive: true });
async function get(service, path, query = {}) {
  const hostname = `${service}.${region}.amazonaws.com`;
  const signer = new SignatureV4({ credentials: aws.credentials, region, service, sha256: Sha256 });
  const signed = await signer.sign(new HttpRequest({ method: 'GET', protocol: 'https:', hostname, path, query, headers: { host: hostname } }));
  const url = new URL(`https://${hostname}${path}`);
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
  const response = await fetch(url, { headers: signed.headers, signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error(`${service}: HTTP ${response.status}`);
  return response;
}
const apiId = 'jx27evwp34';
const routes = [];
let nextToken;
do {
  const page = await (await get('apigateway', `/v2/apis/${apiId}/routes`, nextToken ? { nextToken } : {})).json();
  routes.push(...page.items);
  nextToken = page.nextToken;
} while (nextToken);
const wallet = routes.find(route => route.routeKey === 'GET /driver/wallet');
if (!wallet?.target) throw new Error('Wallet integration missing');
const integration = await (await get('apigateway', `/v2/apis/${apiId}/${wallet.target}`)).json();
const functionName = integration.integrationUri.match(/function:([^/]+)/)?.[1];
if (!functionName) throw new Error('Cannot identify wallet Lambda');
const bankRoute = routes.find(route => route.routeKey === 'POST /driver/wallet/bank-account');
let bankVerification = null;
if (bankRoute) {
  const bankIntegration = await (await get('apigateway', `/v2/apis/${apiId}/${bankRoute.target}`)).json();
  const policy = await (await get('lambda', `/2015-03-31/functions/${functionName}/policy`)).json();
  const permission = JSON.parse(policy.Policy).Statement.find(statement =>
    statement.Principal?.Service === 'apigateway.amazonaws.com' &&
    statement.Action === 'lambda:InvokeFunction' &&
    statement.Condition?.ArnLike?.['AWS:SourceArn']?.endsWith(`${apiId}/*/POST/driver/wallet/bank-account`));
  if (bankRoute.authorizationType !== 'JWT' || bankRoute.authorizerId !== wallet.authorizerId || bankIntegration.integrationUri !== integration.integrationUri || !permission) throw new Error('Bank route authentication, integration or permission mismatch');
  bankVerification = { integrationId: bankIntegration.integrationId, sameWalletLambda: true, jwtAuthorizerMatches: true, scopedInvokePermission: true };
}
const deployed = await (await get('lambda', `/2015-03-31/functions/${functionName}`)).json();
const download = await fetch(deployed.Code.Location, { signal: AbortSignal.timeout(30000) });
if (!download.ok) throw new Error(`Lambda download: HTTP ${download.status}`);
const zip = Buffer.from(await download.arrayBuffer());
const hash = createHash('sha256').update(zip).digest('base64');
if (hash !== deployed.Configuration.CodeSha256) throw new Error('Lambda checksum mismatch');
writeFileSync(new URL('deployed.zip', directory), zip);
const template = await (await get('cloudformation', '/', { Action: 'GetTemplate', Version: '2010-05-15', StackName: 'godeluxe-driver-sandbox', TemplateStage: 'Original' })).text();
writeFileSync(new URL('template-response.xml', directory), template);
const evidence = { checkedAt: new Date().toISOString(), apiId, functionName,
  bankVerification,
  codeSha256: hash, revisionId: deployed.Configuration.RevisionId,
  walletRoutes: routes.filter(route => route.routeKey.includes('/driver/wallet')),
  integration: { integrationId: integration.integrationId, integrationUri: integration.integrationUri },
  stages: await (await get('apigateway', `/v2/apis/${apiId}/stages`)).json() };
writeFileSync(new URL('evidence.json', directory), JSON.stringify(evidence, null, 2));
console.log(JSON.stringify(evidence, null, 2));
