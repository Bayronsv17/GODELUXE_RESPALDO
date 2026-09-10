import { mkdirSync, renameSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { buildAppSyncAuthPlan } from '../src/appsync-auth-plan.mjs';

function parseArgs(argv) {
  if (argv.includes('--help')) return { help: true };
  const inputIndex = argv.indexOf('--input');
  const outputIndex = argv.indexOf('--output');
  if (argv.length !== 4 || inputIndex < 0 || outputIndex < 0 || !argv[inputIndex + 1] || !argv[outputIndex + 1]) {
    throw new Error('USAGE_ERROR');
  }
  return { input: resolve(argv[inputIndex + 1]), output: resolve(argv[outputIndex + 1]) };
}

try {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log('Usage: node scripts/generate-appsync-auth-plan.mjs --input <input.json> --output <plan.json>');
  } else {
    const input = JSON.parse(readFileSync(args.input, 'utf8'));
    const plan = buildAppSyncAuthPlan(input);
    mkdirSync(dirname(args.output), { recursive: true });
    const temporaryPath = `${args.output}.tmp`;
    writeFileSync(temporaryPath, `${JSON.stringify(plan, null, 2)}\n`, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
    renameSync(temporaryPath, args.output);
    console.log(JSON.stringify({
      mode: plan.mode,
      applySupported: plan.applySupported,
      decision: plan.decision,
      planSha256: plan.planSha256,
      output: args.output,
    }, null, 2));
  }
} catch (error) {
  console.error(`APPSYNC_AUTH_PLAN_FAILED:${error.code ?? error.message}`);
  process.exitCode = 1;
}
