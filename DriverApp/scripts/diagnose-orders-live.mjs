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

const LIST_ORDERS = /* GraphQL */ `
  query ListOrders {
    listOrders {
      items {
        id
        type
        status
        originLatitude
        originLongitude
        destLatitude
        destLongitude
        carId
        userId
        createdAt
        updatedAt
      }
    }
  }
`;

const LIST_CARS = /* GraphQL */ `
  query ListCars {
    listCars {
      items {
        id
        type
        latitude
        longitude
        isActive
        userId
        orderID
        updatedAt
      }
    }
  }
`;

async function main() {
  console.log('=== APP SYNC DIAGNOSTICS ===');
  console.log('Endpoint:', endpoint);

  const [ordersRes, carsRes] = await Promise.all([
    graphql(LIST_ORDERS),
    graphql(LIST_CARS),
  ]);

  console.log('\n--- CARS IN SANDBOX ---');
  console.log(JSON.stringify(carsRes?.data?.listCars?.items || carsRes, null, 2));

  console.log('\n--- ORDERS IN SANDBOX ---');
  console.log(JSON.stringify(ordersRes?.data?.listOrders?.items || ordersRes, null, 2));
}

main().catch(console.error);
