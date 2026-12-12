import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { QueryCommand, PutItemCommand } from '@aws-sdk/client-dynamodb';

const dynamodb = new DynamoDBClient({});

interface RateLimiterConfig {
  windowMs: number;
  maxRequests: number;
}

const ACTION_LIMITS: Record<string, RateLimiterConfig> = {
  create: { windowMs: 60_000, maxRequests: 10 },
  capture: { windowMs: 60_000, maxRequests: 20 },
  capturePenalty: { windowMs: 60_000, maxRequests: 10 },
  cancel: { windowMs: 60_000, maxRequests: 10 },
  setup: { windowMs: 60_000, maxRequests: 10 },
  listPaymentMethods: { windowMs: 60_000, maxRequests: 30 },
};

const DEFAULT_LIMIT: RateLimiterConfig = { windowMs: 60_000, maxRequests: 30 };

const S = (v: string) => ({ S: v });
const N = (v: number) => ({ N: String(Math.floor(v)) });

export async function checkRateLimit(
  tableName: string,
  userId: string,
  action: string,
): Promise<void> {
  const config = ACTION_LIMITS[action] ?? DEFAULT_LIMIT;
  const now = Date.now();
  const windowStart = now - config.windowMs;

  const pk = `rl#${userId}#${action}`;

  const result = await dynamodb.send(
    new QueryCommand({
      TableName: tableName,
      KeyConditionExpression: 'pk = :pk AND sk > :windowStart',
      ExpressionAttributeValues: {
        ':pk': S(pk),
        ':windowStart': N(windowStart),
      },
      Select: 'COUNT',
    }),
  );

  if ((result.Count ?? 0) >= config.maxRequests) {
    throw new Error(
      `Rate limit exceeded for action: ${action}. Max ${config.maxRequests} per ${config.windowMs / 1000}s`,
    );
  }

  const ttl = Math.floor((now + config.windowMs) / 1000);

  await dynamodb.send(
    new PutItemCommand({
      TableName: tableName,
      Item: {
        pk: S(pk),
        sk: N(now),
        userId: S(userId),
        action: S(action),
        ttl: N(ttl),
      },
    }),
  );
}
