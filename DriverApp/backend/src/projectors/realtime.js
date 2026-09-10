import { unmarshall } from '@aws-sdk/util-dynamodb';
import { publishTripProjection } from '../adapters/appsync-publisher.js';
import { loadConfig } from '../config.js';

export async function handler(event) {
  const config = loadConfig();
  for (const record of event?.Records ?? []) {
    if (!['INSERT', 'MODIFY'].includes(record.eventName) || !record.dynamodb?.NewImage) continue;
    const item = unmarshall(record.dynamodb.NewImage);
    if (item.eventType !== 'TRIP_UPDATED') continue;
    if (!item.payload?.orderId || !item.payload?.status) throw new Error('TRIP_OUTBOX_PAYLOAD_INVALID');
    await publishTripProjection(config, item.payload);
  }
  return { projected: true };
}
