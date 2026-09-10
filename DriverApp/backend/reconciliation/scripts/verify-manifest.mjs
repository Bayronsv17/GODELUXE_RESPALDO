import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { verifyProposalAgainstSnapshot } from '../src/manifest-replay.mjs';

try {
  const fileIndex = process.argv.indexOf('--file');
  const snapshotIndex = process.argv.indexOf('--snapshot');
  if (process.argv.includes('--help')) {
    console.log('Usage: node scripts/verify-manifest.mjs --file <proposal.json> --snapshot <snapshot.json>');
  } else if (
    process.argv.length !== 6 ||
    fileIndex < 0 ||
    snapshotIndex < 0 ||
    !process.argv[fileIndex + 1] ||
    !process.argv[snapshotIndex + 1]
  ) {
    throw new Error('USAGE_ERROR');
  } else {
    const file = resolve(process.argv[fileIndex + 1]);
    const snapshotFile = resolve(process.argv[snapshotIndex + 1]);
    const proposal = JSON.parse(readFileSync(file, 'utf8'));
    const snapshot = JSON.parse(readFileSync(snapshotFile, 'utf8'));
    verifyProposalAgainstSnapshot(proposal, snapshot);
    console.log(JSON.stringify({ verified: true, mode: proposal.mode, applySupported: proposal.applySupported, decision: proposal.decision, manifestSha256: proposal.manifestSha256 }, null, 2));
  }
} catch (error) {
  console.error(`RECONCILIATION_MANIFEST_INVALID:${error.message}`);
  process.exitCode = 1;
}
