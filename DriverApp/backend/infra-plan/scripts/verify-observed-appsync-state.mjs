import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { verifyObservedAppSyncState } from '../src/drift.mjs';

function argument(name) {
  const index = process.argv.indexOf(name);
  return index < 0 ? null : process.argv[index + 1] ?? null;
}

try {
  if (process.argv.includes('--help')) {
    console.log('Usage: node scripts/verify-observed-appsync-state.mjs --plan <plan.json> --observed <read-only-snapshot.json>');
  } else if (process.argv.length !== 6 || !argument('--plan') || !argument('--observed')) {
    throw new Error('USAGE_ERROR');
  } else {
    const plan = JSON.parse(readFileSync(resolve(argument('--plan')), 'utf8'));
    const observed = JSON.parse(readFileSync(resolve(argument('--observed')), 'utf8'));
    const result = verifyObservedAppSyncState(plan, observed);
    console.log(JSON.stringify(result, null, 2));
    if (!result.verified) process.exitCode = 1;
  }
} catch (error) {
  console.error(`APPSYNC_OBSERVED_STATE_INVALID:${error.message}`);
  process.exitCode = 1;
}
