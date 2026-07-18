export type AuthView = 'login' | 'otp' | 'registrationVerified';

export type PhoneOtpScreenMode = 'createAccount' | 'continueRegistration' | 'signIn';

export type AlertConfig = {
  title?: string;
  message: string;
  confirmText?: string;
  onConfirm?: () => void;
};
