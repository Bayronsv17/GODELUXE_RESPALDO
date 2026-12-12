import { defineFunction, secret } from '@aws-amplify/backend';

export const processWeeklyPayouts = defineFunction({
  name: 'processWeeklyPayouts',
  entry: './handler.ts',
  timeoutSeconds: 300,
  resourceGroupName: 'data',
  environment: {
    STRIPE_SECRET_KEY: secret('STRIPE_SECRET_KEY'),
  },
});
