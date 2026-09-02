import fs from 'node:fs';
import path from 'node:path';
import { CognitoIdentityClient, DescribeIdentityPoolCommand, UpdateIdentityPoolCommand } from '@aws-sdk/client-cognito-identity';
import { AppSyncClient, GetGraphqlApiCommand, ListGraphqlApisCommand, UpdateGraphqlApiCommand } from '@aws-sdk/client-appsync';

const projectRoot = process.cwd();

const readJson = (filePath) => JSON.parse(fs.readFileSync(filePath, 'utf8'));

const readEnvFile = (filePath) => Object.fromEntries(
  fs.readFileSync(filePath, 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
    .map((line) => {
      const separator = line.indexOf('=');
      return separator === -1
        ? [line, '']
        : [line.slice(0, separator).trim(), line.slice(separator + 1).trim()];
    }),
);

const required = (env, name) => {
  const value = env[name];
  if (!value) throw new Error(`Missing ${name} in DriverApp/.env.`);
  return value;
};

const getLocalAmplifyCredentials = () => {
  const localEnvInfoPath = path.join(projectRoot, 'amplify', '.config', 'local-env-info.json');
  const localAwsInfoPath = path.join(projectRoot, 'amplify', '.config', 'local-aws-info.json');

  if (!fs.existsSync(localEnvInfoPath) || !fs.existsSync(localAwsInfoPath)) return undefined;

  const environment = readJson(localEnvInfoPath).envName;
  const awsConfigPath = readJson(localAwsInfoPath)[environment]?.awsConfigFilePath;
  if (!awsConfigPath || !fs.existsSync(awsConfigPath)) return undefined;

  return readJson(awsConfigPath).credentials;
};

const getGraphqlApiByEndpoint = async (client, endpoint) => {
  let nextToken;
  do {
    const page = await client.send(new ListGraphqlApisCommand({ maxResults: 25, nextToken }));
    const api = page.graphqlApis?.find((candidate) => candidate.uris?.GRAPHQL === endpoint);
    if (api) return api;
    nextToken = page.nextToken;
  } while (nextToken);

  throw new Error(`No AppSync API matches ${endpoint}.`);
};

const addDriverClientToIdentityPool = async (client, identityPoolId, provider) => {
  const pool = await client.send(new DescribeIdentityPoolCommand({ IdentityPoolId: identityPoolId }));
  const providers = pool.CognitoIdentityProviders ?? [];
  const alreadyConfigured = providers.some((item) =>
    item.ProviderName === provider.ProviderName && item.ClientId === provider.ClientId,
  );

  if (alreadyConfigured) return false;

  await client.send(new UpdateIdentityPoolCommand({
    IdentityPoolId: pool.IdentityPoolId,
    IdentityPoolName: pool.IdentityPoolName,
    AllowUnauthenticatedIdentities: pool.AllowUnauthenticatedIdentities,
    CognitoIdentityProviders: [...providers, provider],
    ...(pool.AllowClassicFlow === undefined ? {} : { AllowClassicFlow: pool.AllowClassicFlow }),
    ...(pool.DeveloperProviderName ? { DeveloperProviderName: pool.DeveloperProviderName } : {}),
    ...(pool.OpenIdConnectProviderARNs ? { OpenIdConnectProviderARNs: pool.OpenIdConnectProviderARNs } : {}),
    ...(pool.SamlProviderARNs ? { SamlProviderARNs: pool.SamlProviderARNs } : {}),
    ...(pool.SupportedLoginProviders ? { SupportedLoginProviders: pool.SupportedLoginProviders } : {}),
    ...(pool.IdentityPoolTags ? { IdentityPoolTags: pool.IdentityPoolTags } : {}),
  }));

  return true;
};

const addUserPoolToAppSync = async (client, endpoint, provider) => {
  const apiSummary = await getGraphqlApiByEndpoint(client, endpoint);
  const response = await client.send(new GetGraphqlApiCommand({ apiId: apiSummary.apiId }));
  const api = response.graphqlApi;
  if (!api) throw new Error(`AppSync API ${apiSummary.apiId} could not be read.`);

  const providers = api.additionalAuthenticationProviders ?? [];
  const alreadyConfigured = providers.some((item) =>
    item.authenticationType === 'AMAZON_COGNITO_USER_POOLS'
    && item.userPoolConfig?.userPoolId === provider.userPoolConfig.userPoolId,
  );

  if (alreadyConfigured) return false;

  await client.send(new UpdateGraphqlApiCommand({
    apiId: api.apiId,
    name: api.name,
    authenticationType: api.authenticationType,
    additionalAuthenticationProviders: [...providers, provider],
  }));

  return true;
};

const run = async () => {
  const env = readEnvFile(path.join(projectRoot, '.env'));
  const region = required(env, 'AMPLIFY_PROJECT_REGION');
  const credentials = getLocalAmplifyCredentials();
  const identityPoolId = required(env, 'AMPLIFY_COGNITO_IDENTITY_POOL_ID');
  const userPoolId = required(env, 'AMPLIFY_USER_POOL_ID');
  const driverClientId = required(env, 'AMPLIFY_USER_POOL_WEB_CLIENT_ID');
  const graphqlEndpoint = required(env, 'AMPLIFY_APPSYNC_GRAPHQL_ENDPOINT').replace(/\/$/, '');

  const identityProvider = {
    ProviderName: `cognito-idp.${region}.amazonaws.com/${userPoolId}`,
    ClientId: driverClientId,
    ServerSideTokenCheck: false,
  };
  const appSyncProvider = {
    authenticationType: 'AMAZON_COGNITO_USER_POOLS',
    userPoolConfig: { awsRegion: region, userPoolId },
  };

  const identityClient = new CognitoIdentityClient({ region, credentials });
  const appSyncClient = new AppSyncClient({ region, credentials });

  let identityPoolUpdated = false;
  try {
    identityPoolUpdated = await addDriverClientToIdentityPool(identityClient, identityPoolId, identityProvider);
    console.log('Identity Pool:', identityPoolUpdated ? 'driver client added' : 'driver client already configured');
  } catch (err) {
    console.error('Identity Pool error:', err.message);
  }

  let appSyncUpdated = false;
  try {
    appSyncUpdated = await addUserPoolToAppSync(appSyncClient, graphqlEndpoint, appSyncProvider);
    console.log('AppSync:', appSyncUpdated ? 'user pool added' : 'user pool already configured');
  } catch (err) {
    console.error('AppSync error:', err.message);
  }
};

run().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
