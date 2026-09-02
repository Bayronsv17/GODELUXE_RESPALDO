import fs from 'node:fs';
import path from 'node:path';

const projectRoot = process.cwd();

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

const env = readEnvFile(path.join(projectRoot, '.env'));
const endpoint = env.AMPLIFY_APPSYNC_GRAPHQL_ENDPOINT;
const apiKey = env.AMPLIFY_APPSYNC_API_KEY;

const graphql = async (query, variables = {}) => {
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': apiKey,
    },
    body: JSON.stringify({ query, variables }),
  });
  return res.json();
};

const LIST_PROVIDERS = /* GraphQL */ `
  query ListProviders {
    listProviders {
      items {
        id
        email
        username
        status
        statusIndex
        userId
      }
    }
  }
`;

const UPDATE_PROVIDER = /* GraphQL */ `
  mutation UpdateProvider($input: UpdateProviderInput!) {
    updateProvider(input: $input) {
      id
      email
      username
      status
      statusIndex
      userId
      reviewedAt
    }
  }
`;

async function main() {
  console.log('Fetching providers from AppSync...');
  const listRes = await graphql(LIST_PROVIDERS);
  console.log('List result:', JSON.stringify(listRes, null, 2));

  const items = listRes?.data?.listProviders?.items?.filter(Boolean) || [];
  const target = items.find(p => p.email?.toLowerCase().includes('benkin088') || p.username?.toLowerCase().includes('antonio')) || items[0];

  if (!target) {
    console.error('No provider found to approve!');
    return;
  }

  console.log(`Approving provider: ${target.username} (${target.email}) with ID: ${target.id}...`);
  const updateRes = await graphql(UPDATE_PROVIDER, {
    input: {
      id: target.id,
      status: 'APPROVED',
      statusIndex: 'APPROVED',
      reviewedAt: new Date().toISOString(),
    },
  });

  console.log('Approval result:', JSON.stringify(updateRes, null, 2));
}

main().catch(console.error);
