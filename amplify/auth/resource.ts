import { defineAuth } from '@aws-amplify/backend';
import { postConfirmation } from '../functions/postConfirmation/resource';

/**
 * goDeluxe — Auth resource (Gen2, Cognito)
 *
 * Login por email y teléfono con Cognito como fuente única de identidad.
 * Trigger: postConfirmation → inserta el usuario en DynamoDB.
 *
 * NOTA: customEmailSender NO se configura aquí. La app usa el User Pool
 * compartido (AMPLIFY_AUTH_USER_POOL_ID). El trigger se asigna desde
 * backend.ts vía CustomResource sobre el pool compartido.
 */
export const auth = defineAuth({
  loginWith: {
    email: true,
    phone: true,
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
