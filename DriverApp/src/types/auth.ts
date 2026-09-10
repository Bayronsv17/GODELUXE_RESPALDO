export interface AuthSessionUser {
  userId: string;
  email: string;
  phone?: string;
  username: string;
}

/**
 * Attribute names requested by the identity provider during an authentication
 * challenge. Keeping this as an app contract prevents hooks from depending on
 * Cognito SDK types.
 */
export type DriverRequiredAttribute = string;
