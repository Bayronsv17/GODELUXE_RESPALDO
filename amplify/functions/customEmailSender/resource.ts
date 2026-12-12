import { defineFunction } from '@aws-amplify/backend';

export const customEmailSender = defineFunction({
  name: 'customEmailSender',
  entry: './handler.ts',
  environment: {
    FROM_EMAIL: process.env.SES_FROM_EMAIL ?? '',
    REPLY_TO: process.env.SES_REPLY_TO ?? '',
    COGNITO_KMS_KEY_ARN: process.env.COGNITO_KMS_KEY_ARN ?? '',
  },
  timeoutSeconds: 10,
});
