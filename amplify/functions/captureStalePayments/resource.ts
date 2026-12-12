import { defineFunction, secret } from '@aws-amplify/backend';

export const captureStalePayments = defineFunction({
  name: 'captureStalePayments',
  entry: './handler.ts',
  timeoutSeconds: 120,
  resourceGroupName: 'data',
  environment: {
    STRIPE_SECRET_KEY: secret('STRIPE_SECRET_KEY'),
  },
});
