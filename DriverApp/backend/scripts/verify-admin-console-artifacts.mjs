import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import yaml from 'js-yaml';

// Validation-only tooling; js-yaml comes from the development workspace.
const tags = ['Ref', 'GetAtt', 'Sub', 'If', 'Not', 'Equals', 'Select', 'Split', 'Join'];
const schema = yaml.DEFAULT_SCHEMA.extend(tags.flatMap(tag => ['scalar', 'sequence', 'mapping'].map(kind =>
  new yaml.Type(`!${tag}`, { kind, construct: value => ({ [tag]: value }) }))));
const [beforePath, afterPath, reportPath] = process.argv.slice(2);
assert.ok(beforePath && afterPath && reportPath, 'Pass before.yaml after.yaml report.json');
const before = yaml.load(await readFile(beforePath, 'utf8'), { schema });
const after = yaml.load(await readFile(afterPath, 'utf8'), { schema });
const managedPolicyIds = ['DriverApiCoreDataPolicy', 'DriverApiOperationalDataPolicy', 'DriverApiSupportPolicy'];
const addedResources = Object.keys(after.Resources).filter(id => !Object.hasOwn(before.Resources, id));
assert.deepEqual(addedResources.sort(), managedPolicyIds);
for (const id of managedPolicyIds) assert.equal(after.Resources[id].Type, 'AWS::IAM::ManagedPolicy');
assert.ok(Object.keys(before.Resources).every(id => Object.hasOwn(after.Resources, id)), 'Existing resource IDs must stay unchanged');
const changedResources = Object.keys(before.Resources).filter(id => !isDeepStrictEqual(before.Resources[id], after.Resources[id]));
assert.deepEqual(changedResources.sort(), ['DriverApi', 'DriverApiFunction']);
assert.deepEqual(after.Globals, before.Globals, 'All shared Lambda globals and old CodeUri must stay unchanged');
assert.deepEqual(after.Outputs, before.Outputs);
assert.deepEqual(after.Rules, before.Rules);
for (const [key, value] of Object.entries(before.Parameters)) assert.deepEqual(after.Parameters[key], value, `Existing parameter changed: ${key}`);
const api = after.Resources.DriverApi.Properties;
assert.deepEqual(api.Auth.Authorizers.DriverJwtAuthorizer, before.Resources.DriverApi.Properties.Auth.Authorizers.DriverJwtAuthorizer);
const fn = after.Resources.DriverApiFunction.Properties;
assert.match(fn.CodeUri, /^s3:\/\/godeluxe-cfn-artifacts-699167785952\/godeluxe-driver-backend\/releases\/godeluxe-driver-backend-[a-f0-9]{16}\.zip$/);
const routes = Object.entries(fn.Events).filter(([name]) => name.startsWith('Admin')).map(([, event]) => event.Properties);
assert.equal(routes.length, 8);
for (const route of routes) {
  assert.equal(route.Auth.Authorizer, 'AdminJwtAuthorizer');
  assert.deepEqual(route.ApiId, { Ref: 'DriverApi' });
}
for (const [name, event] of Object.entries(before.Resources.DriverApiFunction.Properties.Events)) assert.deepEqual(fn.Events[name], event, `Existing route changed: ${name}`);
const report = {
  comparedAgainst: beforePath,
  evidence: 'Previous local console artifact whose CodeUri matches the current value supplied by the stack owner; not a live AWS diff.',
  changedResources,
  addedResources, removedResources: [], changedDataResources: [],
  sharedCodeUriPreserved: after.Globals.Function.CodeUri,
  driverApiCodeUri: fn.CodeUri,
  addedParameters: Object.keys(after.Parameters).filter(key => !Object.hasOwn(before.Parameters, key)),
  addedRoutes: routes.map(route => `${route.Method} ${route.Path}`),
};
await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
console.log(JSON.stringify(report, null, 2));
