import { defineFunction, secret } from '@aws-amplify/backend';

export const createPaymentIntent = defineFunction({
  name: 'createPaymentIntent',
  entry: './handler.ts',
  timeoutSeconds: 30,
  resourceGroupName: 'data',
  environment: {
    STRIPE_SECRET_KEY: secret('STRIPE_SECRET_KEY'),
  },
});