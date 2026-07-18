#!/usr/bin/env node

import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const {
  paginateOrders,
  parseEnvFile,
  redact,
  summarizeOrders,
} = require('./order-pool-diagnostics.cjs');
const appRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
);
const args = parseArgs(process.argv.slice(2));

if (args.help) {
  printHelp();
  process.exit(0);
}

const env = {
  ...parseEnvFile(await readFile(path.join(appRoot, '.env'), 'utf8')),
  ...process.env,
};
const endpoint = String(env.AMPLIFY_APPSYNC_GRAPHQL_ENDPOINT || '').trim();
const apiKey = String(env.AMPLIFY_APPSYNC_API_KEY || '').trim();

if (!endpoint || !apiKey) {
  console.error(
    'Faltan AMPLIFY_APPSYNC_GRAPHQL_ENDPOINT o AMPLIFY_APPSYNC_API_KEY en DriverApp/.env.',
  );
  process.exit(1);
}

const intervalMs = positiveNumber(args.interval, 5000);
const recentHours = positiveNumber(args.hours, 24);
const pageLimit = Math.min(1000, positiveNumber(args.pageLimit, 1000));

do {
  try {
    const result = await inspectPool();
    console.log(JSON.stringify(redact(result), null, 2));
  } catch (error) {
    console.error(
      JSON.stringify(
        redact({
          checkedAt: new Date().toISOString(),
          endpointHost: safeEndpointHost(endpoint),
          error: error instanceof Error ? error.message : String(error),
        }),
        null,
        2,
      ),
    );
    if (!args.watch) process.exitCode = 1;
  }

  if (args.watch) await delay(intervalMs);
} while (args.watch);

async function inspectPool() {
  const pages = await paginateOrders(nextToken => fetchOrdersPage(nextToken));
  return {
    checkedAt: new Date().toISOString(),
    endpointHost: safeEndpointHost(endpoint),
    pagesScanned: pages.pagesScanned,
    truncated: pages.truncated,
    ...summarizeOrders(pages.items, {
      recentHours,
      orderId: args.orderId,
    }),
  };
}

async function fetchOrdersPage(nextToken) {
  const query = /* GraphQL */ `
    query DiagnoseOrderPool($limit: Int, $nextToken: String) {
      listOrders(limit: $limit, nextToken: $nextToken) {
        items {
          id
          status
          type
          carId
          createdAt
          updatedAt
        }
        nextToken
      }
    }
  `;
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': apiKey,
    },
    body: JSON.stringify({ query, variables: { limit: pageLimit, nextToken } }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload.errors?.length) {
    throw new Error(
      `AppSync ${response.status}: ${JSON.stringify(
        redact(payload.errors || payload),
      )}`,
    );
  }
  return payload.data?.listOrders || { items: [], nextToken: null };
}

function parseArgs(raw) {
  const parsed = {};
  for (let index = 0; index < raw.length; index += 1) {
    const token = raw[index];
    if (!token.startsWith('--')) continue;
    const key = token
      .slice(2)
      .replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
    const next = raw[index + 1];
    if (!next || next.startsWith('--')) {
      parsed[key] = true;
    } else {
      parsed[key] = next;
      index += 1;
    }
  }
  return parsed;
}

function positiveNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function safeEndpointHost(value) {
  try {
    return new URL(value).host;
  } catch {
    return '<invalid-endpoint>';
  }
}

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function printHelp() {
  console.log(`Uso:
  npm run diagnose:order-pool -- [opciones]

Opciones:
  --watch                 Repite la consulta hasta interrumpir el proceso.
  --interval <ms>         Intervalo de watch. Default: 5000.
  --order-id <id>         Resalta una orden específica si existe en el pool.
  --hours <n>             Ventana para contar órdenes recientes. Default: 24.
  --page-limit <n>        Tamaño de página AppSync, máximo 1000.
  --help                  Muestra esta ayuda.

El comando es de solo lectura y nunca imprime API keys, JWT ni tokens FCM.`);
}
