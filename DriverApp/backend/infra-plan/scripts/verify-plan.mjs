import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { verifyAppSyncAuthPlan } from '../src/plan-verifier.mjs';

try {
  const fileIndex = process.argv.indexOf('--file');
  if (process.argv.includes('--help')) {
    console.log('Usage: node scripts/verify-plan.mjs --file <plan.json>');
  } else if (process.argv.length !== 4 || fileIndex < 0 || !process.argv[fileIndex + 1]) {
    throw new Error('USAGE_ERROR');
  } else {
    const plan = JSON.parse(readFileSync(resolve(process.argv[fileIndex + 1]), 'utf8'));
    const result = verifyAppSyncAuthPlan(plan);
    console.log(JSON.stringify({ ...result, mode: plan.mode, applySupported: plan.applySupported }, null, 2));
  }
} catch (error) {
  console.error(`APPSYNC_AUTH_PLAN_INVALID:${error.message}`);
  process.exitCode = 1;
}
