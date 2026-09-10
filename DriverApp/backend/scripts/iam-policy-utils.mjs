import yaml from 'js-yaml';

const tags = ['Ref', 'GetAtt', 'Sub', 'If', 'Not', 'Equals', 'Select', 'Split', 'Join'];
export const schema = yaml.DEFAULT_SCHEMA.extend(tags.flatMap(tag => ['scalar', 'sequence', 'mapping'].map(kind =>
  new yaml.Type(`!${tag}`, { kind, construct: value => ({ [tag === 'Ref' ? tag : `Fn::${tag}`]: value }) }))));
export const loadTemplate = text => yaml.load(text, { schema });
export const compactJson = value => JSON.stringify(value);
export const samActions = Object.freeze({
  // Exact AWS SAM templates, including index resources. No wildcard actions.
  // https://github.com/aws/serverless-application-model/blob/develop/samtranslator/policy_templates_data/policy_templates.json
  DynamoDBCrudPolicy: ['GetItem', 'DeleteItem', 'PutItem', 'Scan', 'Query', 'UpdateItem', 'BatchWriteItem', 'BatchGetItem', 'DescribeTable', 'ConditionCheckItem'],
  DynamoDBReadPolicy: ['GetItem', 'Scan', 'Query', 'BatchGetItem', 'DescribeTable'],
  DynamoDBWritePolicy: ['PutItem', 'UpdateItem', 'BatchWriteItem'],
});

export function expandSamPolicy(policy) {
  if (policy['Fn::If']) {
    const [condition, yes, no] = policy['Fn::If'];
    const expanded = expandSamPolicy(yes);
    if (expanded.length !== 1 || no.Ref !== 'AWS::NoValue') throw Error('Unsupported conditional policy');
    return [{ 'Fn::If': [condition, expanded[0], no] }];
  }
  if (policy.Statement) return structuredClone(Array.isArray(policy.Statement) ? policy.Statement : [policy.Statement]);
  const name = Object.keys(policy)[0];
  if (!samActions[name]) throw Error(`Unsupported policy template ${name}`);
  const tableName = policy[name].TableName.Ref;
  if (!tableName) throw Error('Expected a table reference');
  return [{ Effect: 'Allow', Action: samActions[name].map(action => `dynamodb:${action}`), Resource: [
    { 'Fn::Sub': `arn:\${AWS::Partition}:dynamodb:\${AWS::Region}:\${AWS::AccountId}:table/\${${tableName}}` },
    { 'Fn::Sub': `arn:\${AWS::Partition}:dynamodb:\${AWS::Region}:\${AWS::AccountId}:table/\${${tableName}}/index/*` },
  ] }];
}

export function mergeStatements(statements) {
  const grouped = new Map(); const conditional = [];
  for (const statement of statements) {
    if (statement['Fn::If']) { conditional.push(statement); continue; }
    const { Resource, ...rest } = statement;
    const key = compactJson(rest);
    if (!grouped.has(key)) grouped.set(key, { ...rest, Resource: [] });
    grouped.get(key).Resource.push(...(Array.isArray(Resource) ? Resource : [Resource]));
  }
  return [...grouped.values(), ...conditional];
}

export function resolvePolicy(value, template, { stripeEnabled = true, maxNames = false } = {}) {
  const references = {
    'AWS::Partition': 'aws', 'AWS::Region': 'us-east-1', 'AWS::AccountId': '699167785952',
    DriverDocumentsBucketName: maxNames ? 'b'.repeat(63) : 'godeluxe048f98d0a48e49a39fdb719ef4f9173f0bce8-dev',
    AppSyncApiArn: 'arn:aws:appsync:us-east-1:699167785952:apis/bwznmbq45bblhaljf6leiginbi',
    StripeSecretArn: `arn:aws:secretsmanager:us-east-1:699167785952:secret:${maxNames ? 's'.repeat(512) : 'stripe-secret-ABCDEF'}`,
  };
  const ref = name => {
    if (name === 'AWS::NoValue') return undefined;
    if (Object.hasOwn(references, name)) return references[name];
    if (template.Resources[name]?.Type === 'AWS::DynamoDB::Table') {
      return `${maxNames ? 'x'.repeat(128) : 'godeluxe-driver-sandbox'}-${name}-ABCDEFGHIJKLM`;
    }
    if (Object.hasOwn(template.Parameters, name) && name.endsWith('TableName')) {
      return maxNames ? name + 'x'.repeat(255 - name.length) : `${name.replace(/TableName$/, '')}-bwznmbq45bblhaljf6leiginbi-NONE`;
    }
    throw Error(`Unresolved reference: ${name}`);
  };
  const walk = node => {
    if (Array.isArray(node)) return node.map(walk).filter(item => item !== undefined);
    if (!node || typeof node !== 'object') return node;
    if (node.Ref) return ref(node.Ref);
    if (node['Fn::If']) {
      const [condition, yes, no] = node['Fn::If'];
      if (condition !== 'StripeConnectEnabled') throw Error(`Unexpected condition: ${condition}`);
      return walk(stripeEnabled ? yes : no);
    }
    if (node['Fn::Sub']) {
      const sub = node['Fn::Sub'];
      if (typeof sub !== 'string') throw Error('Unsupported substitution');
      return sub.replace(/\$\{([^}]+)\}/g, (_, name) => ref(name));
    }
    if (node['Fn::GetAtt']) {
      const attr = node['Fn::GetAtt'];
      const [name, property] = Array.isArray(attr) ? attr : attr.split('.');
      if (property !== 'Arn') throw Error('Unsupported attribute');
      return `arn:aws:dynamodb:us-east-1:699167785952:table/${ref(name)}`;
    }
    return Object.fromEntries(Object.entries(node).map(([key, item]) => [key, walk(item)]).filter(([, item]) => item !== undefined));
  };
  return walk(value);
}

export function permissionPairs(statements) {
  return [...new Set(statements.flatMap(statement => {
    if (statement.Effect !== 'Allow' || statement.Condition) throw Error('Unexpected statement');
    const actions = Array.isArray(statement.Action) ? statement.Action : [statement.Action];
    const resources = Array.isArray(statement.Resource) ? statement.Resource : [statement.Resource];
    return actions.flatMap(action => resources.map(resource => `${action}|${resource}`));
  }))].sort();
}
