import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const dependencyRoot = fileURLToPath(new URL('../../../.main-security/node_modules/', root));
const { LambdaClient, GetFunctionConfigurationCommand, UpdateFunctionCodeCommand, UpdateFunctionConfigurationCommand, waitUntilFunctionUpdated } = require(`${dependencyRoot}/@aws-sdk/client-lambda`);

// Deliberately scoped deployment: three payment functions only, no secrets are
// read, printed, or changed. The baseline hash guard prevents overwriting a
// function changed by somebody else after the review.
const root = new URL('./', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('dist/release.json', root), 'utf8'));
const expectedNames = ['capture', 'webhook', 'stale'];
const packageByName = Object.fromEntries(manifest.packages.map(item => [item.name, item]));
if (JSON.stringify(Object.keys(packageByName).sort()) !== JSON.stringify(expectedNames.sort())) throw new Error('Invalid settlement release manifest');
const local = JSON.parse(readFileSync(new URL('../../amplify/.config/local-aws-info.json', root), 'utf8')).dev;
const aws = JSON.parse(readFileSync(local.awsConfigFilePath, 'utf8'));
const client = new LambdaClient({ region: aws.region || 'us-east-1', credentials: aws.credentials });
const cutoverAt = process.env.TRIP_SETTLEMENT_CUTOVER_AT;
if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(cutoverAt ?? '') || Date.parse(cutoverAt) <= Date.now() + 120000) throw new Error('TRIP_SETTLEMENT_CUTOVER_AT must be more than two minutes in the future');
const configs = {};
for (const name of expectedNames) {
  const release = packageByName[name];
  const config = await client.send(new GetFunctionConfigurationCommand({ FunctionName: release.functionName }));
  if (config.State !== 'Active' || config.Runtime !== 'nodejs22.x') throw new Error(`${name} target is not the reviewed active Node 22 function`);
  if (config.CodeSha256 !== release.expectedBaselineCodeSha256) throw new Error(`${name} baseline changed; deployment stopped before any write`);
  if (!config.Environment?.Variables?.GRAPHQL_ENDPOINT) throw new Error(`${name} has no GraphQL endpoint; deployment stopped`);
  configs[name] = config;
}
for (const name of expectedNames) {
  const release = packageByName[name];
  const zip = readFileSync(new URL(`dist/${name}.zip`, root));
  await client.send(new UpdateFunctionCodeCommand({ FunctionName: release.functionName, ZipFile: zip, Publish: true }));
  await waitUntilFunctionUpdated({ client, maxWaitTime: 120 }, { FunctionName: release.functionName });
  const variables = { ...configs[name].Environment.Variables, TRIP_SETTLEMENT_CUTOVER_AT: cutoverAt };
  await client.send(new UpdateFunctionConfigurationCommand({ FunctionName: release.functionName, Environment: { Variables: variables } }));
  await waitUntilFunctionUpdated({ client, maxWaitTime: 120 }, { FunctionName: release.functionName });
  console.log(`deployed ${name}`);
}
console.log(`settlement cutover ${cutoverAt}`);
