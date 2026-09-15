import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const envFileIndex = process.argv.indexOf('--env-file');
let env = { ...process.env };
if (envFileIndex >= 0) {
  const file = process.argv[envFileIndex + 1];
  if (!file) throw new Error('--env-file requires a path');
  const contents = await readFile(resolve(process.cwd(), file), 'utf8');
  for (const line of contents.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const separator = trimmed.indexOf('=');
    if (separator < 1) throw new Error(`Invalid env line: ${trimmed}`);
    env[trimmed.slice(0, separator).trim()] = trimmed.slice(separator + 1).trim().replace(/^['"]|['"]$/g, '');
  }
}
const config = loadConfig(env, { requirePassengerAuth: true });
for (const [name, value] of [['COGNITO_ISSUER', config.auth.issuer], ['COGNITO_PASSENGER_ISSUER', config.passengerAuth.issuer], ['APPSYNC_GRAPHQL_URL', config.appsyncGraphqlUrl]]) {
  const url = new URL(value);
  if (url.protocol !== 'https:') throw new Error(`${name} must use https`);
}
const tableNames = Object.values(config.tables);
if (new Set(tableNames).size !== tableNames.length) throw new Error('Each table environment variable must target a distinct table');
const template = await readFile(resolve(root, 'template.yaml'), 'utf8');
for (const marker of ['DriverApi', 'DriverJwtAuthorizer', 'DriverApiFunction', 'LocationProjectorFunction', 'RealtimeProjectorFunction']) {
  if (!template.includes(marker)) throw new Error(`template.yaml is missing ${marker}`);
}
console.log(JSON.stringify({
  valid: true, region: config.region, acceptedAppClients: config.auth.appClientIds.length,
  acceptedPassengerAppClients: config.passengerAuth.appClientIds.length,
  configuredTables: tableNames.length, nearbySource: 'DynamoDB Car',
  note: 'Validation only; no AWS calls, deployment, or data mutations were performed.',
}, null, 2));
