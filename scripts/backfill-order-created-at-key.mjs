/**
 * Script de backfill: popula `createdAtKey` en todos los Order existentes
 * que no lo tengan, usando el valor de `createdAt`.
 *
 * Por qué: el GSI `byUserIdAndCreatedAt` (sort key = `createdAtKey`) ignora
 * los items cuyo sort key es null, y los registros creados antes del
 * deploy del GSI no tienen el campo.
 *
 * Uso:
 *   node scripts/backfill-order-created-at-key.mjs [--dry-run] [--limit N]
 *
 * Requisitos:
 *   - El backend Amplify debe estar desplegado con el GSI
 *     `byUserIdAndCreatedAt` y el campo `createdAtKey` en el schema.
 *   - AMPLIFY_DATA_URL y AMPLIFY_DATA_API_KEY en .env (la API key debe
 *     ser la actual — puede rotar, fijate en los CloudFormation Exports).
 *
 * Notas:
 *   - DynamoDB replica los items al GSI de forma asíncrona. Después de
 *     correr este script, esperá unos minutos antes de que los items
 *     actualizados aparezcan en queries al GSI.
 *   - El script pagina con `listOrders` (sin filtro de userId) usando la
 *     API key, que tiene acceso público a la tabla.
 */

import { readFileSync } from 'fs';

const DRY_RUN = process.argv.includes('--dry-run');
const FORCE = process.argv.includes('--force');
const limitArg = process.argv.find((arg) => arg.startsWith('--limit='));
const LIMIT = limitArg ? Number(limitArg.split('=')[1]) : Infinity;

// ── Cargar .env ─────────────────────────────────────────────────────────────
const envPath = new URL('../.env', import.meta.url).pathname;
const env = Object.fromEntries(
  readFileSync(envPath, 'utf8')
    .split('\n')
    .filter((line) => line.includes('=') && !line.startsWith('#'))
    .map((line) => {
      const idx = line.indexOf('=');
      return [line.slice(0, idx).trim(), line.slice(idx + 1).trim().replace(/^['"]|['"]$/g, '')];
    }),
);

const endpoint = process.env.AMPLIFY_DATA_URL || env.AMPLIFY_DATA_URL;
const apiKey = process.env.AMPLIFY_DATA_API_KEY || env.AMPLIFY_DATA_API_KEY;

if (!endpoint || !apiKey) {
  console.error('Faltan AMPLIFY_DATA_URL o AMPLIFY_DATA_API_KEY en .env');
  process.exit(1);
}

console.log(`▶ Endpoint: ${endpoint}`);
console.log(`  Key:      ${apiKey.slice(0, 12)}…`);
console.log();

// ── GraphQL helpers ─────────────────────────────────────────────────────────
const ORDER_FIELDS_BACKFILL = `id createdAt createdAtKey userId`;

const listOrdersQuery = `query ListOrders($limit: Int, $nextToken: String) {
  listOrders(limit: $limit, nextToken: $nextToken) {
    items { ${ORDER_FIELDS_BACKFILL} }
    nextToken
  }
}`;

const updateOrderMutation = `mutation UpdateOrder($input: UpdateOrderInput!) {
  updateOrder(input: $input) {
    id createdAtKey
  }
}`;

const rawGraphQLRequest = async (query, variables) => {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
    },
    body: JSON.stringify({ query, variables }),
  });
  const payload = await response.json();
  if (payload.errors?.length) {
    throw new Error(payload.errors.map((e) => e.message).join(' | '));
  }
  return payload.data;
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── Main ───────────────────────────────────────────────────────────────────
const main = async () => {
  console.log(`▶ Backfill de createdAtKey (${DRY_RUN ? 'DRY RUN' : 'WRITE'}${FORCE ? ', FORCE' : ''})`);
  console.log(`  limit: ${LIMIT === Infinity ? 'sin límite' : LIMIT}`);
  console.log();

  let nextToken = null;
  let scanned = 0;
  let updated = 0;
  let skipped = 0;
  let failed = 0;
  const startedAt = Date.now();

  while (true) {
    let data;
    try {
      data = await rawGraphQLRequest(listOrdersQuery, { limit: 100, nextToken });
    } catch (err) {
      console.error(`  ✗ Error al listar: ${err.message}`);
      break;
    }
    const page = data?.listOrders;
    if (!page) break;

    for (const order of page.items) {
      scanned += 1;
      if (scanned > LIMIT) break;

      if (order.createdAtKey && !FORCE) {
        skipped += 1;
        continue;
      }

      if (!order.createdAt) {
        console.warn(`  ⚠ Order ${order.id} sin createdAt — saltando`);
        skipped += 1;
        continue;
      }

      if (DRY_RUN) {
        console.log(`  · ${order.id} → createdAtKey = ${order.createdAt}`);
        updated += 1;
        continue;
      }

      try {
        await rawGraphQLRequest(updateOrderMutation, {
          input: { id: order.id, createdAtKey: order.createdAt },
        });
        updated += 1;
        if (updated % 25 === 0) {
          console.log(`  ✓ ${updated} actualizados (de ${scanned} escaneados)`);
        }
      } catch (err) {
        failed += 1;
        console.error(`  ✗ ${order.id}: ${err.message}`);
      }

      if (updated % 10 === 0) await sleep(150);
    }

    if (scanned > LIMIT) break;
    nextToken = page.nextToken;
    if (!nextToken) break;
  }

  const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log();
  console.log('──────────────────── Resumen ────────────────────');
  console.log(`  Escaneados: ${scanned}`);
  console.log(`  Saltados (ya con createdAtKey o sin createdAt): ${skipped}`);
  console.log(`  Actualizados: ${updated}`);
  console.log(`  Fallidos: ${failed}`);
  console.log(`  Tiempo: ${elapsedSec}s`);
  console.log();
  if (!DRY_RUN && updated > 0) {
    console.log('ℹ  DynamoDB replica al GSI de forma asíncrona. Esperá unos minutos');
    console.log('   antes de que los items actualizados aparezcan en queries al GSI.');
  }
};

main().catch((err) => {
  console.error('Error fatal:', err);
  process.exit(1);
});
