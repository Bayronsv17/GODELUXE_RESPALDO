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

const GET_ORDERS = /* GraphQL */ `
  query ListPendingOrders {
    listOrders(filter: { status: { eq: PENDING } }) {
      items {
        id
        type
        status
        fareTotal
        baseFare
        multiplierApplied
        distance
        originAddress
        destAddress
        originLatitude
        originLongitude
        destLatitude
        destLongitude
        passengerUsername
        preferences
        userId
        carId
        paymentIntentId
        paymentStatus
        currency
        providerEarningsAmountCents
        platformFeeAmountCents
        createdAt
        updatedAt
      }
    }
  }
`;

async function main() {
  const res = await graphql(GET_ORDERS);
  console.log('Real orders from AppSync:', JSON.stringify(res, null, 2));
}

main().catch(console.error);
