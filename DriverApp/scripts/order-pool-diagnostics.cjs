'use strict';

const SENSITIVE_KEYS = new Set([
  'apikey',
  'authorization',
  'credential',
  'fcmtoken',
  'providerfcmtoken',
  'cachedtoken',
  'token',
  'accesstoken',
  'refreshtoken',
  'idtoken',
  'jwt',
  'secret',
]);
const PREVIEWABLE_TOKEN_KEYS = new Set([
  'fcmtoken',
  'providerfcmtoken',
  'cachedtoken',
]);
const API_KEY_PATTERN = /\bda2-[a-z0-9]+\b/gi;
const BEARER_PATTERN = /(bearer\s+)[^\s,}]+/gi;
const FCM_TOKEN_PATTERN = /\b[a-z0-9_-]{12,}:[a-z0-9_-]{40,}\b/gi;

function maskSecret(value) {
  if (!value || value.length <= 12) return '[redacted]';
  return `${value.slice(0, 8)}...${value.slice(-4)}`;
}

function redact(value, key = '') {
  if (value == null) return value;
  const normalizedKey = key.replace(/[^a-z0-9]/gi, '').toLowerCase();
  if (SENSITIVE_KEYS.has(normalizedKey)) {
    return typeof value === 'string' &&
      PREVIEWABLE_TOKEN_KEYS.has(normalizedKey)
      ? maskSecret(value)
      : '[redacted]';
  }
  if (typeof value === 'string') {
    return value
      .replace(API_KEY_PATTERN, '[redacted-api-key]')
      .replace(BEARER_PATTERN, '$1[redacted]')
      .replace(FCM_TOKEN_PATTERN, token => maskSecret(token));
  }
  if (Array.isArray(value)) return value.map(item => redact(item));
  if (typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([childKey, childValue]) => [
        childKey,
        redact(childValue, childKey),
      ]),
    );
  }
  return value;
}

function parseEnvFile(contents) {
  const result = {};
  for (const line of String(contents).split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const separator = trimmed.indexOf('=');
    if (separator <= 0) continue;
    const key = trimmed.slice(0, separator).trim();
    let value = trimmed.slice(separator + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
}

async function paginateOrders(fetchPage, { maxPages = 1000 } = {}) {
  const items = [];
  const seenTokens = new Set();
  let nextToken = null;
  let pagesScanned = 0;

  do {
    const page = await fetchPage(nextToken);
    pagesScanned += 1;
    items.push(
      ...(Array.isArray(page?.items) ? page.items.filter(Boolean) : []),
    );
    nextToken = page?.nextToken || null;

    if (nextToken) {
      if (seenTokens.has(nextToken))
        throw new Error('AppSync returned a repeated nextToken');
      seenTokens.add(nextToken);
    }
  } while (nextToken && pagesScanned < maxPages);

  return {
    items,
    pagesScanned,
    truncated: Boolean(nextToken),
  };
}

function countBy(items, key) {
  return Object.entries(
    items.reduce((counts, item) => {
      const value = String(item?.[key] || '<empty>');
      counts[value] = (counts[value] || 0) + 1;
      return counts;
    }, {}),
  )
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

function summarizeOrders(
  items,
  { recentHours = 24, orderId, now = Date.now() } = {},
) {
  const safeItems = Array.isArray(items) ? items.filter(Boolean) : [];
  const recentCutoff = now - recentHours * 60 * 60 * 1000;
  const byNewest = [...safeItems].sort(
    (a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || ''),
  );
  const compact = order => ({
    id: order.id,
    status: order.status ?? null,
    type: order.type ?? null,
    carId: order.carId ?? null,
    createdAt: order.createdAt ?? null,
    updatedAt: order.updatedAt ?? null,
  });

  return {
    totalOrders: safeItems.length,
    pendingCount: safeItems.filter(
      order => order.status === 'PENDING' && !order.carId,
    ).length,
    createdRecently: safeItems.filter(
      order =>
        Number.isFinite(Date.parse(order.createdAt || '')) &&
        Date.parse(order.createdAt) >= recentCutoff,
    ).length,
    recentHours,
    byStatus: countBy(safeItems, 'status'),
    byType: countBy(safeItems, 'type'),
    newest: byNewest.slice(0, 10).map(compact),
    watchedOrder: orderId
      ? safeItems.find(order => order.id === orderId)
        ? compact(safeItems.find(order => order.id === orderId))
        : null
      : undefined,
  };
}

module.exports = {
  maskSecret,
  paginateOrders,
  parseEnvFile,
  redact,
  summarizeOrders,
};
