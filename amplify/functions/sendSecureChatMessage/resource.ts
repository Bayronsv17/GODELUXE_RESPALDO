import { defineFunction } from '@aws-amplify/backend';

export const sendSecureChatMessage = defineFunction({
  name: 'sendSecureChatMessage',
  entry: './handler.ts',
  resourceGroupName: 'data',
});
