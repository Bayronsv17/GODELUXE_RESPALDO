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

const LIST_PENDING_ORDERS = /* GraphQL */ `
  query ListPendingOrders($filter: ModelOrderFilterInput) {
    listOrders(filter: $filter) {
      items {
        id
        status
        createdAt
      }
    }
  }
`;

const CANCEL_ORDER = /* GraphQL */ `
  mutation CancelOrder($input: UpdateOrderInput!) {
    updateOrder(input: $input) {
      id
      status
    }
  }
`;

async function main() {
  const res = await graphql(LIST_PENDING_ORDERS, {
    filter: { status: { eq: 'PENDING' } },
  });

  const orders = res?.data?.listOrders?.items || [];
  console.log(`Found ${orders.length} PENDING orders in sandbox.`);

  const now = Date.now();
  const maxAgeMs = 15 * 60 * 1000; // 15 mins

  for (const order of orders) {
    const ageMs = now - Date.parse(order.createdAt);
    if (ageMs > maxAgeMs) {
      console.log(`Cancelling stale order ${order.id} (created at ${order.createdAt}, age: ${(ageMs / 60000).toFixed(1)} mins)...`);
      await graphql(CANCEL_ORDER, {
        input: {
          id: order.id,
          status: 'CANCELLED',
        },
      });
    } else {
      console.log(`Keeping active recent order ${order.id} (created at ${order.createdAt}, age: ${(ageMs / 60000).toFixed(1)} mins).`);
    }
  }
}

main().catch(console.error);
