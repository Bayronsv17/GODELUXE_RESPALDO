import type { PostConfirmationTriggerHandler } from 'aws-lambda';

/**
 * postConfirmation handler — goDeluxe Amplify Gen2
 *
 * Trigger: Cognito Post Confirmation.
 * Registra el evento para auditoría. El registro del User en DynamoDB
 * se realiza desde la app (AppSync mutation) en el primer inicio de sesión,
 * evitando la dependencia circular entre los stacks auth/function/data.
 */
export const handler: PostConfirmationTriggerHandler = async (event) => {
  const { userName } = event;
  const email = event.request.userAttributes.email ?? '';
  console.info(`[postConfirmation] User confirmed: ${userName} (${email})`);
  return event;
};
