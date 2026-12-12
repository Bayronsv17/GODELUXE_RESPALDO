import { defineFunction } from '@aws-amplify/backend';

export const activateScheduledTrips = defineFunction({
  name: 'activateScheduledTrips',
  entry: './handler.ts',
  timeoutSeconds: 30,
  resourceGroupName: 'data',
});
