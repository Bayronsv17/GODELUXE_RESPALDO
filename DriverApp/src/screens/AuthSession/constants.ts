export const EMAIL_CONFIRMATION_CODE_LENGTH = 6;

// Kept for the dormant SMS fallback components. Cognito custom SMS sign-in
// challenges use eight digits, while sign-up confirmation accepts six.
export const OTP_LENGTH = 8;
export const SIGN_UP_OTP_MIN_LENGTH = 6;

export const PASSWORD_MIN_LENGTH = 8;

export const isPasswordPolicyCompliant = (password: string) =>
  password.length >= PASSWORD_MIN_LENGTH &&
  /[a-z]/.test(password) &&
  /[A-Z]/.test(password) &&
  /\d/.test(password) &&
  /[^A-Za-z0-9\s]/.test(password);
