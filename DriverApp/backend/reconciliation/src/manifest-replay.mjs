import { buildProposal } from './planner.mjs';
import { verifyProposalManifest } from './manifest.mjs';
import { canonicalJson } from './snapshot.mjs';

export function verifyProposalAgainstSnapshot(proposal, snapshot) {
  verifyProposalManifest(proposal);
  const rebuilt = buildProposal(snapshot, { generatedAt: proposal.generatedAt });
  verifyProposalManifest(rebuilt);
  if (canonicalJson(proposal) !== canonicalJson(rebuilt)) {
    throw new Error('MANIFEST_NOT_DERIVED_FROM_SNAPSHOT');
  }
  return proposal;
}
