export type AuthView =
  | 'login'
  | 'register_email'
  | 'register_password'
  | 'register_confirm'
  | 'forgot'
  | 'forgot_confirm'
  | 'new_password_required';

export type AlertConfig = {
  title?: string;
  message: string;
  confirmText?: string;
  onConfirm?: () => void;
};

// Preserved for the SMS rollback screen, which is intentionally not part of
// the active email/password navigation.
export type PhoneOtpScreenMode = 'createAccount' | 'continueRegistration' | 'signIn';
