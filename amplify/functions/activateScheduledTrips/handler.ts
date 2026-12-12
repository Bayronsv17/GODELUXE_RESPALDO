import type { ScheduledHandler } from 'aws-lambda';
import { ScheduledRideProcessor } from '../_shared/scheduledRideProcessor';

const GRAPHQL_ENDPOINT = process.env.GRAPHQL_ENDPOINT;
const GRAPHQL_API_KEY = process.env.GRAPHQL_API_KEY;
const EVENT_BUS_NAME = process.env.EVENT_BUS_NAME || 'default';

export const handler: ScheduledHandler = async () => {
  if (!GRAPHQL_ENDPOINT || !GRAPHQL_API_KEY) {
    console.error('[activateScheduledTrips] Missing GRAPHQL_ENDPOINT or GRAPHQL_API_KEY');
    return;
  }

  const processor = new ScheduledRideProcessor({
    graphqlEndpoint: GRAPHQL_ENDPOINT,
    graphqlApiKey: GRAPHQL_API_KEY,
    eventBusName: EVENT_BUS_NAME,
  });

  const result = await processor.processDueOrders();

  console.info('[activateScheduledTrips] completed', result);
};
