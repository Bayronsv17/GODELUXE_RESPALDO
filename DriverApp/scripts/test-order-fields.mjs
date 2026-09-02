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

const FULL_QUERY = /* GraphQL */ `
  query ListPendingOrders {
    listOrders(filter: { status: { eq: "PENDING" } }) {
      items {
        id type status
        originLatitude originLongitude destLatitude destLongitude
        userId carId createdAt fareTotal distance passengerUsername preferences
        baseFare multiplierApplied quoteAdjustment pricingVersion currency lockedAt
        providerRating providerComment providerReviewedAt originAddress destAddress
        passengerRating passengerComment passengerReviewedAt
        paymentIntentId paymentStatus
      }
    }
  }
`;

const VARIABLE_QUERY = /* GraphQL */ `
  query ListPendingOrders($filter: ModelOrderFilterInput) {
    listOrders(filter: $filter) {
      items {
        id
        type
        status
        originLatitude
        originLongitude
        destLatitude
        destLongitude
        userId
        carId
        createdAt
        updatedAt
      }
    }
  }
`;

async function main() {
  console.log('Testing VARIABLE_QUERY with variables filter...');
  const res = await graphql(VARIABLE_QUERY, {
    filter: {
      status: { eq: "PENDING" },
    },
  });
  console.log('VARIABLE_QUERY full response:', JSON.stringify(res, null, 2));
}

main().catch(console.error);
