#!/usr/bin/env node

/**
 * Smoke test for listPaymentMethods Lambda action.
 *
 * Verifies that the deployed Lambda returns `{ customerExists: false, methods: [] }`
 * (HTTP 200) when called with a fake/non-existent customerId, rather than throwing
 * a 4xx or 5xx error.
 *
 * Usage:
 *   node scripts/smoke-test-list-payment-methods.mjs
 *
 * Environment:
 *   CREATE_PAYMENT_INTENT_URL  — Lambda URL (from .env)
 *   COGNITO_ID_TOKEN            — valid Cognito ID token for auth
 *   STRIPE_PUBLISHABLE_KEY     — used to validate the pk/sk account match
 */

import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

// ── Helpers ──────────────────────────────────────────────────────────────────

const loadEnv = (key) => {
  const envPath = resolve(__dirname, '..', '.env');
  try {
    const content = readFileSync(envPath, 'utf-8');
    const match = content.match(new RegExp(`^${key}=(.+)$`, 'm'));
    return match ? match[1].trim() : null;
  } catch {
    return null;
  }
};

const extractAccountPrefix = (key) => {
  if (!key) return null;
  const match = key.match(/^(?:pk|sk)_(?:test|live)_([A-Za-z0-9]+)/);
  return match ? match[1] : null;
};

// ── Main ─────────────────────────────────────────────────────────────────────

const main = async () => {
  const endpoint = process.env.CREATE_PAYMENT_INTENT_URL || loadEnv('CREATE_PAYMENT_INTENT_URL');
  const idToken = process.env.COGNITO_ID_TOKEN;
  const publishableKey = process.env.STRIPE_PUBLISHABLE_KEY || loadEnv('STRIPE_PUBLISHABLE_KEY');

  if (!endpoint) {
    console.error('❌ CREATE_PAYMENT_INTENT_URL not found in env or .env');
    process.exit(1);
  }

  const TESTING_CUSTOMER_ID = 'cus_smoke_test_nonexistent';

  console.log(`\n🔍 Testing listPaymentMethods against: ${endpoint}`);
  console.log(`   Using fake customer: ${TESTING_CUSTOMER_ID}\n`);

  // ── Unauthenticated test: should fail with 401/403 ─────────────────────────
  console.log('▶  Test 1: Without auth token (expect 401/403)');
  try {
    const noAuthRes = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'listPaymentMethods',
        customerId: TESTING_CUSTOMER_ID,
      }),
    });

    const noAuthBody = await noAuthRes.text();
    console.log(`   Status: ${noAuthRes.status}`);
    if (!noAuthRes.ok) {
      console.log(`   ✓ Got non-OK response as expected: ${noAuthBody.substring(0, 200)}`);
    } else {
      console.log(`   ⚠  Unauthenticated request succeeded (unexpected): ${noAuthBody.substring(0, 200)}`);
    }
  } catch (err) {
    console.log(`   ✓ Network error as expected: ${err.message}`);
  }

  // ── Authenticated test — needs a valid token ──────────────────────────────
  if (!idToken) {
    console.log('\n⚠  Skipping authenticated tests: set COGNITO_ID_TOKEN in env');
    console.log('   For manual testing:');
    console.log('   curl -X POST <url> \\');
    console.log('     -H "Content-Type: application/json" \\');
    console.log('     -H "Authorization: Bearer <id_token>" \\');
    console.log(`     -d '{"action":"listPaymentMethods","customerId":"${TESTING_CUSTOMER_ID}"}'`);
    console.log('');
    process.exit(0);
  }

  console.log('\n▶  Test 2: With valid auth token, fake customerId');
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        action: 'listPaymentMethods',
        customerId: TESTING_CUSTOMER_ID,
      }),
    });

    const body = await res.text();
    let parsed;
    try {
      parsed = JSON.parse(body);
    } catch {
      console.error(`❌ Response is not JSON: ${body.substring(0, 500)}`);
      process.exit(1);
    }

    console.log(`   Status: ${res.status}`);
    console.log(`   Response: ${JSON.stringify(parsed, null, 2).substring(0, 400)}`);

    // Verify the contract
    if (!res.ok) {
      console.error(`\n❌ FAIL: Expected HTTP 200 but got ${res.status}`);
      process.exit(1);
    }

    if (!Array.isArray(parsed.methods)) {
      console.error(`\n❌ FAIL: Expected "methods" array but got: ${typeof parsed.methods}`);
      process.exit(1);
    }

    if (typeof parsed.customerExists !== 'boolean') {
      console.error(`\n❌ FAIL: Expected "customerExists" boolean but got: ${typeof parsed.customerExists}`);
      process.exit(1);
    }

    if (parsed.customerExists !== false) {
      console.error(`\n❌ FAIL: Expected customerExists=false for fake customer but got: ${parsed.customerExists}`);
      process.exit(1);
    }

    console.log('\n✅ PASS: listPaymentMethods returns correct contract for nonexistent customer');
  } catch (err) {
    console.error(`\n❌ FAIL: Network error: ${err.message}`);
    process.exit(1);
  }

  // ── Stripe account cross-check ─────────────────────────────────────────────
  if (parsed?.stripeAccountHint && publishableKey) {
    const skPrefix = parsed.stripeAccountHint;
    const pkPrefix = extractAccountPrefix(publishableKey);
    const mismatched = skPrefix && pkPrefix && skPrefix !== pkPrefix;

    if (mismatched) {
      console.warn(`\n⚠  WARNING: Stripe account mismatch detected!`);
      console.warn(`   Backend (sk) prefix: ${skPrefix}`);
      console.warn(`   Client (pk) prefix: ${pkPrefix}`);
      console.warn(`   Fix: both must point to the same account (same 51XXXX prefix)`);
    } else {
      console.log('\n✅ Stripe account keys are coherent (sk/pk match)');
    }
  }
};

// ── Run ──────────────────────────────────────────────────────────────────────

main().catch((err) => {
  console.error('Unhandled error:', err);
  process.exit(1);
});
