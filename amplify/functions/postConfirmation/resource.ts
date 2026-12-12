import { defineFunction } from '@aws-amplify/backend';

/**
 * postConfirmation — Lambda trigger de Cognito.
 *
 * Se ejecuta cuando un usuario confirma su cuenta.
 * No accede a data stack para evitar la dependencia circular
 * auth → function → data → auth (AppSync siempre referencia Cognito).
 */
export const postConfirmation = defineFunction({
  name: 'postConfirmation',
  entry: './handler.ts',
});
