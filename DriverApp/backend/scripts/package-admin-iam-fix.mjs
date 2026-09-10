import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { compactJson, loadTemplate, resolvePolicy } from './iam-policy-utils.mjs';

const dir = new URL('../dist/admin-driver-approval/', import.meta.url);
const previousPath = new URL('godeluxe-driver-backend-console-0fc3e885c0ac0697.yaml', dir);
const failed = loadTemplate(await readFile(previousPath, 'utf8'));
const source = await readFile(new URL('../template.yaml', import.meta.url), 'utf8');
const oldCode = failed.Globals.Function.CodeUri;
const apiCode = failed.Resources.DriverApiFunction.Properties.CodeUri;
assert.match(oldCode, /^s3:\/\//); assert.match(apiCode, /^s3:\/\//);
assert.equal((source.match(/^    CodeUri: \.$/gm) ?? []).length, 1);
assert.equal((source.match(/^      Handler: src\/handler.handler$/gm) ?? []).length, 1);
const packaged = source.replace('    CodeUri: .', `    CodeUri: ${oldCode}`)
  .replace('      Handler: src/handler.handler', `      Handler: src/handler.handler\n      CodeUri: ${apiCode}`);
const fixed = loadTemplate(packaged);
const names = ['DriverApiCoreDataPolicy', 'DriverApiOperationalDataPolicy', 'DriverApiSupportPolicy'];
for (const [id, resource] of Object.entries(failed.Resources)) {
  const actual = structuredClone(fixed.Resources[id]);
  if (id === 'DriverApiFunction') actual.Properties.Policies = resource.Properties.Policies;
  assert.deepEqual(actual, resource, `Unexpected change beyond DriverApiFunction policies: ${id}`);
}
const sizes = names.map(id => ({ id,
  representativeCharacters: compactJson(resolvePolicy(fixed.Resources[id].Properties.PolicyDocument, fixed)).length,
  longNameCharacters: compactJson(resolvePolicy(fixed.Resources[id].Properties.PolicyDocument, fixed, { maxNames: true })).length,
}));
assert.ok(sizes.every(row => row.longNameCharacters <= 6144));
const filename = 'godeluxe-driver-backend-console-0fc3e885c0ac0697-iam-fix.yaml';
await writeFile(new URL(filename, dir), packaged, 'utf8');
const report = {
  template: filename, templateSha256: createHash('sha256').update(packaged).digest('hex'),
  lambdaZipUnchanged: apiCode, otherLambdaZipUnchanged: oldCode,
  existingResourceLogicalIdsPreserved: true, dataResourcesChanged: [],
  managedPolicies: sizes, managedPolicyLimitCharacters: 6144,
  declaredDriverApiInlinePolicies: 0,
  assumptions: 'Size estimates use representative ARNs and bounded long generated/table names, not a read of the live IAM role. SAM transform is verified separately.',
};
await writeFile(new URL('IAM-FIX-MANIFEST.json', dir), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
console.log(JSON.stringify(report, null, 2));
