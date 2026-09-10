import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import yaml from 'js-yaml';
import { expandSamPolicy, loadTemplate, mergeStatements } from './iam-policy-utils.mjs';

const file = new URL('../template.yaml', import.meta.url);
const source = await readFile(file, 'utf8');
const template = loadTemplate(source);
const policies = template.Resources.DriverApiFunction.Properties.Policies;
assert.ok(policies.some(policy => policy.DynamoDBCrudPolicy), 'Only migrate the original inline policies once');
const core = new Set(['OrderTableName', 'CarTableName', 'UserTableName', 'ProviderTableName', 'DriverBalanceTable', 'DriverBalanceMovementTable']);
const grouped = { DriverApiCoreDataPolicy: [], DriverApiOperationalDataPolicy: [], DriverApiSupportPolicy: [] };
for (const policy of policies) {
  const target = policy.DynamoDBCrudPolicy
    ? core.has(policy.DynamoDBCrudPolicy.TableName.Ref) ? 'DriverApiCoreDataPolicy' : 'DriverApiOperationalDataPolicy'
    : 'DriverApiSupportPolicy';
  grouped[target].push(...expandSamPolicy(policy));
}
const resources = Object.fromEntries(Object.entries(grouped).map(([id, statements]) => [id, {
  Type: 'AWS::IAM::ManagedPolicy',
  Properties: { Description: `Scoped permissions for DriverApiFunction: ${id}`,
    PolicyDocument: { Version: '2012-10-17', Statement: mergeStatements(statements) } },
}]));
const functionStart = source.indexOf('  DriverApiFunction:');
const start = source.indexOf('      Policies:', functionStart);
const end = source.indexOf('      Events:', start);
assert.ok(start > 0 && end > start);
const references = `      Policies:\n${Object.keys(resources).map(id => `        - !Ref ${id}`).join('\n')}\n`;
const resourcesYaml = yaml.dump(resources, { noRefs: true, lineWidth: 140, quotingType: "'" }).trimEnd().split('\n').map(line => `  ${line}`).join('\n');
const updated = source.slice(0, functionStart) + resourcesYaml + '\n\n' + source.slice(functionStart, start) + references + source.slice(end);
const parsed = loadTemplate(updated);
assert.equal(Object.keys(parsed.Resources).length, Object.keys(template.Resources).length + 3);
await writeFile(file, updated, 'utf8');
console.log('Replaced DriverApiFunction inline policy templates with three scoped managed policies; existing role remains SAM-owned.');
