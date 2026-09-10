import { util, runtime } from '@aws-appsync/utils';

// APPSYNC_JS 1.0.0 unit resolver for Car.user; DynamoDB User data source.
// This resolver reads only the driver's display name, never email or secrets.
export function request(ctx) {
  if (!ctx.source || !ctx.source.userId) {
    runtime.earlyReturn(null);
  }
  return {
    operation: 'GetItem',
    key: util.dynamodb.toMapValues({ id: ctx.source.userId }),
    consistentRead: true,
    projection: {
      expression: '#username',
      expressionNames: { '#username': 'username' },
    },
  };
}

export function response(ctx) {
  if (ctx.error) {
    util.error('Unable to read driver display name', ctx.error.type);
  }
  if (!ctx.result || !ctx.result.username) return null;
  return { username: ctx.result.username };
}
