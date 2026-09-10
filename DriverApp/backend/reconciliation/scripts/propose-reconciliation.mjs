import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildProposal } from '../src/planner.mjs';

function parseArgs(argv) {
  if (argv.includes('--help')) return { help: true };
  const inputIndex = argv.indexOf('--input');
  const outputIndex = argv.indexOf('--output');
  if (argv.length !== 4 || inputIndex < 0 || outputIndex < 0 || !argv[inputIndex + 1] || !argv[outputIndex + 1]) throw new Error('USAGE_ERROR');
  return { input: resolve(argv[inputIndex + 1]), output: resolve(argv[outputIndex + 1]) };
}

try {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log('Usage: node scripts/propose-reconciliation.mjs --input <snapshot.json> --output <proposal.json>');
  } else {
    const snapshot = JSON.parse(readFileSync(args.input, 'utf8'));
    const proposal = buildProposal(snapshot);
    writeFileSync(args.output, `${JSON.stringify(proposal, null, 2)}\n`, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
    console.log(JSON.stringify({ mode: proposal.mode, applySupported: proposal.applySupported, decision: proposal.decision, manifestSha256: proposal.manifestSha256, actionCount: proposal.actions.length, blockerCount: proposal.blockers.length, output: args.output }, null, 2));
  }
} catch (error) {
  console.error(`RECONCILIATION_PROPOSAL_FAILED:${error.message}`);
  process.exitCode = 1;
}
