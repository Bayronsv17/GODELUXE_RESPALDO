import { defineBackend } from '@aws-amplify/backend';
import { auth } from './auth/resource';
import { data } from './data/resource';

/**
 * goDeluxe — Amplify Gen 2 Backend
 *
 * Recursos:
 *  - auth: Cognito User Pool (login por email, trigger postConfirmation)
 *  - data: AppSync + DynamoDB (modelo User, modo apiKey)
 *
 * postConfirmation NO se incluye aquí — ya está registrado en defineAuth.
 * Incluirlo además crea function→data que cierra el ciclo circular:
 *   auth → function → data → auth  (AppSync siempre referencia Cognito)
 * El registro del User en DynamoDB se realiza desde la app tras el primer login.
 */
export const backend = defineBackend({ auth, data });
