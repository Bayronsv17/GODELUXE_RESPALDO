import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { compactJson, expandSamPolicy, loadTemplate, permissionPairs, resolvePolicy } from '../scripts/iam-policy-utils.mjs';

const template = loadTemplate(await readFile(new URL('../template.yaml', import.meta.url), 'utf8'));
const original = JSON.parse(await readFile(new URL('fixtures/admin-iam-before.json', import.meta.url), 'utf8'));
const names = ['DriverApiCoreDataPolicy', 'DriverApiOperationalDataPolicy', 'DriverApiSupportPolicy'];
const managed = names.map(name => template.Resources[name]);

test('DriverApiFunction attaches managed policies without replacing its SAM role or adding inline policies', () => {
  const fn = template.Resources.DriverApiFunction.Properties;
  assert.deepEqual(fn.Policies, names.map(Ref => ({ Ref })));
  assert.equal(fn.Role, undefined);
  for (const policy of managed) {
    assert.equal(policy.Type, 'AWS::IAM::ManagedPolicy');
    assert.equal(policy.Properties.Roles, undefined, 'SAM role must reference policies without a dependency cycle');
    assert.equal(policy.Properties.ManagedPolicyName, undefined);
  }
});

for (const stripeEnabled of [true, false]) {
  test(`managed policies add only Payout UpdateItem for transfer reconciliation (Stripe ${stripeEnabled})`, () => {
    const before = original.policies.flatMap(expandSamPolicy);
    const after = managed.flatMap(policy => policy.Properties.PolicyDocument.Statement);
    const beforePairs = permissionPairs(resolvePolicy(before, template, { stripeEnabled }));
    const afterPairs = permissionPairs(resolvePolicy(after, template, { stripeEnabled }));
    const payoutArn = resolvePolicy({ 'Fn::Sub': 'arn:${AWS::Partition}:dynamodb:${AWS::Region}:${AWS::AccountId}:table/${PayoutTableName}' }, template);
    assert.deepEqual(afterPairs, [...beforePairs, `dynamodb:UpdateItem|${payoutArn}`].sort());
  });
}

test('each managed policy stays below 6144 characters, including long generated names and parameterized table names', () => {
  for (const maxNames of [false, true]) {
    for (let index = 0; index < managed.length; index++) {
      const document = resolvePolicy(managed[index].Properties.PolicyDocument, template, { maxNames });
      const size = compactJson(document).length;
      assert.ok(size <= 6144, `${names[index]} has ${size} characters (long names: ${maxNames})`);
      assert.ok(document.Statement.every(statement => ![].concat(statement.Action).includes('*') && ![].concat(statement.Resource).includes('*')));
    }
  }
});

test('messages remain read-only, payout reconciliation permits only UpdateItem, and documents remain read-only', () => {
  const statements = resolvePolicy(managed.flatMap(policy => policy.Properties.PolicyDocument.Statement), template);
  const pairs = permissionPairs(statements);
  const readonly = pairs.filter(pair => pair.includes(':table/Message-'));
  assert.ok(readonly.length > 0);
  assert.ok(readonly.every(pair => /^dynamodb:(GetItem|Scan|Query|BatchGetItem|DescribeTable)\|/.test(pair)));
  const payoutWrites = pairs.filter(pair => pair.includes(':table/Payout-')
    && !/^dynamodb:(GetItem|Scan|Query|BatchGetItem|DescribeTable)\|/.test(pair));
  assert.equal(payoutWrites.length, 1);
  assert.match(payoutWrites[0], /^dynamodb:UpdateItem\|/);
  assert.ok(!payoutWrites[0].includes('/index/'));
  const s3 = pairs.filter(pair => pair.startsWith('s3:'));
  assert.equal(s3.length, 4);
  assert.ok(s3.every(pair => /^s3:GetObject(Version)?\|/.test(pair)));
});
