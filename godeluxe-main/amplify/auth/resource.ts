import { defineAuth } from '@aws-amplify/backend';
import { postConfirmation } from '../functions/postConfirmation/resource';

/**
 * goDeluxe — Auth resource (Gen2, Cognito)
 *
 * Login por username (no solo email) con email como atributo requerido.
 * Trigger: postConfirmation → inserta el usuario en DynamoDB.
 */
export const auth = defineAuth({
  loginWith: {
    email: true,
  },
  userAttributes: {
    preferredUsername: {
      required: false,
      mutable: true,
    },
  },
  triggers: {
    postConfirmation,
  },
});
