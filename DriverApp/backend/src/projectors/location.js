import { publishCarProjection } from '../adapters/appsync-publisher.js';
import { loadConfig } from '../config.js';

let unmarshallPromise;
const loadUnmarshall = () => unmarshallPromise ??= import('@aws-sdk/util-dynamodb').then(module => module.unmarshall);

const recordIdentifier = record => String(
  record?.dynamodb?.SequenceNumber ?? record?.eventID ?? 'unknown-location-outbox-record',
);

export function createLocationProjectionHandler({ projectCar, unmarshall: injectedUnmarshall }) {
  return async event => {
    const batchItemFailures = [];
    for (const record of event?.Records ?? []) {
      if (!['INSERT', 'MODIFY'].includes(record.eventName) || !record.dynamodb?.NewImage) continue;
      const identifier = recordIdentifier(record);
      try {
        const unmarshall = injectedUnmarshall ?? await loadUnmarshall();
        const item = unmarshall(record.dynamodb.NewImage);
        if (!item.carId || typeof item.isAvailable !== 'boolean' || !Number.isFinite(Date.parse(item.occurredAt ?? ''))) {
          throw new Error('LOCATION_OUTBOX_PAYLOAD_INVALID');
        }
        // DynamoDB Car is already canonical. This conditional AppSync write
        // exists only to publish the committed location to subscriptions.
        await projectCar(item);
      } catch (error) {
        console.error(JSON.stringify({ code: error?.message ?? 'LOCATION_PROJECTION_FAILED', itemIdentifier: identifier }));
        batchItemFailures.push({ itemIdentifier: identifier });
      }
    }
    return { batchItemFailures };
  };
}

export async function handler(event) {
  const config = loadConfig(process.env);
  return createLocationProjectionHandler({
    projectCar: item => publishCarProjection(config, item),
  })(event);
}
