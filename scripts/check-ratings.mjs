import { readFileSync } from 'fs';

// Load .env manually
const envPath = new URL('../.env', import.meta.url).pathname;
const env = Object.fromEntries(
  readFileSync(envPath, 'utf8')
    .split('\n')
    .filter(line => line.includes('=') && !line.startsWith('#'))
    .map(line => {
      const idx = line.indexOf('=');
      return [line.slice(0, idx).trim(), line.slice(idx + 1).trim().replace(/^['"]|['"]$/g, '')];
    })
);

const url = env.AMPLIFY_DATA_URL;
const key = env.AMPLIFY_DATA_API_KEY;
const userId = env.TEST_USER_ID || process.argv[2] || '';

if (!userId) {
  console.error('Falta TEST_USER_ID en .env o como argumento: node check-ratings.mjs <userId>');
  process.exit(1);
}

const res = await fetch(url, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'x-api-key': key },
  body: JSON.stringify({
    query: `query Q($uid: ID!) {
      ordersByUserId(userId: $uid, limit: 10) {
        items { id status passengerRating providerRating passengerReviewedAt providerReviewedAt }
      }
    }`,
    variables: { uid: userId },
  }),
});

const data = await res.json();
const items = data.data?.ordersByUserId?.items ?? [];

if (!items.length) {
  console.log('Sin viajes. Errors:', JSON.stringify(data.errors));
  process.exit(0);
}

console.log('id (last 8) | status      | passengerRating | providerRating');
console.log('-----------|-------------|-----------------|---------------');
items.forEach(o => {
  console.log(`...${o.id.slice(-8)} | ${o.status.padEnd(11)} | ${String(o.passengerRating ?? 'null').padEnd(15)} | ${String(o.providerRating ?? 'null')}`);
});
