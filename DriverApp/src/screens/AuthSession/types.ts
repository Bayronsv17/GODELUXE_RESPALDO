export type AuthView =
  | 'login'
  | 'register_email'
  | 'register_password'
  | 'register_confirm'
  | 'forgot'
  | 'forgot_confirm';

export type AlertConfig = {
  title?: string;
  message: string;
  confirmText?: string;
  onConfirm?: () => void;
};
