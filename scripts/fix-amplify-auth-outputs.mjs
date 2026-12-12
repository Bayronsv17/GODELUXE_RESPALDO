#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';

const OUTPUTS_PATH = path.resolve(process.cwd(), 'amplify_outputs.json');
const STABLE_USER_POOL_ID = process.env.STABLE_USER_POOL_ID;
const STABLE_USER_POOL_CLIENT_ID = process.env.STABLE_USER_POOL_CLIENT_ID;
const STABLE_IDENTITY_POOL_ID = process.env.STABLE_IDENTITY_POOL_ID;
const STABLE_DATA_URL = process.env.STABLE_DATA_URL;
const STABLE_DATA_API_KEY = process.env.STABLE_DATA_API_KEY;

if (!fs.existsSync(OUTPUTS_PATH)) {
  console.error('[fix-amplify-auth-outputs] amplify_outputs.json not found');
  process.exit(1);
}

const raw = fs.readFileSync(OUTPUTS_PATH, 'utf8');
const outputs = JSON.parse(raw);

if (!outputs.auth) {
  console.error('[fix-amplify-auth-outputs] auth section missing in amplify_outputs.json');
  process.exit(1);
}

if (!outputs.data) {
  console.error('[fix-amplify-auth-outputs] data section missing in amplify_outputs.json');
  process.exit(1);
}

const shouldPatchAuth =
  Boolean(STABLE_USER_POOL_ID) ||
  Boolean(STABLE_USER_POOL_CLIENT_ID) ||
  Boolean(STABLE_IDENTITY_POOL_ID);
const shouldPatchData = Boolean(STABLE_DATA_URL) || Boolean(STABLE_DATA_API_KEY);

if (!shouldPatchAuth && !shouldPatchData) {
  console.log(
    '[fix-amplify-auth-outputs] no overrides provided. Keeping amplify_outputs.json values as generated.',
  );
  process.exit(0);
}

const changed =
  (STABLE_USER_POOL_ID && outputs.auth.user_pool_id !== STABLE_USER_POOL_ID) ||
  (STABLE_USER_POOL_CLIENT_ID &&
    outputs.auth.user_pool_client_id !== STABLE_USER_POOL_CLIENT_ID) ||
  (STABLE_IDENTITY_POOL_ID && outputs.auth.identity_pool_id !== STABLE_IDENTITY_POOL_ID) ||
  (STABLE_DATA_URL && outputs.data.url !== STABLE_DATA_URL) ||
  (STABLE_DATA_API_KEY && outputs.data.api_key !== STABLE_DATA_API_KEY);

if (STABLE_USER_POOL_ID) outputs.auth.user_pool_id = STABLE_USER_POOL_ID;
if (STABLE_USER_POOL_CLIENT_ID) outputs.auth.user_pool_client_id = STABLE_USER_POOL_CLIENT_ID;
if (STABLE_IDENTITY_POOL_ID) outputs.auth.identity_pool_id = STABLE_IDENTITY_POOL_ID;
if (STABLE_DATA_URL) outputs.data.url = STABLE_DATA_URL;
if (STABLE_DATA_API_KEY) outputs.data.api_key = STABLE_DATA_API_KEY;

if (changed) {
  fs.writeFileSync(OUTPUTS_PATH, `${JSON.stringify(outputs, null, 2)}\n`, 'utf8');
  console.log(
    `[fix-amplify-auth-outputs] patched amplify_outputs.json with explicit overrides${shouldPatchAuth ? ' (auth)' : ''}${shouldPatchData ? ' (data)' : ''}`,
  );
} else {
  console.log('[fix-amplify-auth-outputs] overrides match current values, no changes');
}
