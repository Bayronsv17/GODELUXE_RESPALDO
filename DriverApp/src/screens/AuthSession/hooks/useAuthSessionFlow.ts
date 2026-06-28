import { useCallback, useRef, useState } from 'react';
import { Animated } from 'react-native';
import { useTranslation } from 'react-i18next';
import {
  confirmPasswordRecovery,
  confirmRegistration,
  registerWithEmail,
  resendVerificationCode,
  sendPasswordRecoveryCode,
  signInWithEmail,
} from '../../../services/authService';
import { useAuthStore } from '../../../store/useAuthStore';
import { OTP_LENGTH } from '../constants';
import {
  isPostConfirmationError,
  isUserNotConfirmedError,
  isUsernameExistsError,
  translateAuthError,
} from '../authErrorUtils';
import { AlertConfig, AuthView } from '../types';

export function useAuthSessionFlow() {
  const { t } = useTranslation();
  const { setAuthUser } = useAuthStore();
  const [view, setView] = useState<AuthView>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [alertConfig, setAlertConfig] = useState<AlertConfig | null>(null);

  const shakeAnim = useRef(new Animated.Value(0)).current;
  const lastAuthEntryToggleAt = useRef(0);

  const shake = () => {
    Animated.sequence([
      Animated.timing(shakeAnim, { toValue: 8, duration: 60, useNativeDriver: false }),
      Animated.timing(shakeAnim, { toValue: -8, duration: 60, useNativeDriver: false }),
      Animated.timing(shakeAnim, { toValue: 6, duration: 60, useNativeDriver: false }),
      Animated.timing(shakeAnim, { toValue: -4, duration: 60, useNativeDriver: false }),
      Animated.timing(shakeAnim, { toValue: 0, duration: 50, useNativeDriver: false }),
    ]).start();
  };

  const showError = (message: string) => {
    setError(translateAuthError(message));
    shake();
  };

  const clearForm = () => {
    setError('');
    setPassword('');
    setRecoveryCode('');
    setNewPassword('');
  };

  const setAuthView = useCallback((nextView: AuthView) => {
    setView((currentView) => {
      const isAuthEntryToggle =
        (currentView === 'login' && nextView === 'register_email') ||
        (currentView === 'register_email' && nextView === 'login');

      if (isAuthEntryToggle) {
        const now = Date.now();
        if (now - lastAuthEntryToggleAt.current < 700) return currentView;
        lastAuthEntryToggleAt.current = now;
      }

      return nextView;
    });
  }, []);

  const gotoView = (nextView: AuthView) => {
    clearForm();
    setAuthView(nextView);
  };

  const beginRegister = () => {
    gotoView('register_email');
  };

  const handleCodeChange = (value: string) => {
    setRecoveryCode(value.replace(/\D/g, '').slice(0, OTP_LENGTH));
  };

  const finishConfirmedRegistration = async (trimEmail: string) => {
    try {
      const user = await signInWithEmail(trimEmail, password);
      setAuthUser(user);
      setAlertConfig({
        title: t('auth.accountVerifiedTitle', 'Account verified'),
        message: t('auth.accountVerifiedMessage', 'Your account has been confirmed successfully. Let us continue with registration.'),
        confirmText: t('app.accept', 'OK'),
      });
    } catch {
      setPassword('');
      setRecoveryCode('');
      setAlertConfig({
        title: t('auth.accountVerifiedTitle', 'Account verified'),
        message:
          t('auth.accountAlreadyVerifiedMessage', 'Your email was already confirmed. Now sign in with the password you used to register, or recover it if you do not remember it.'),
        confirmText: t('auth.goToLogin', 'Go to sign in'),
        onConfirm: () => setAuthView('login'),
      });
    }
  };

  const handleLogin = async () => {
    const trimEmail = email.trim();
    if (!trimEmail) return showError(t('auth.errors.emailRequired', 'Enter your email.'));
    if (!password) return showError(t('auth.errors.passwordRequired', 'Enter your password.'));

    setLoading(true);
    setError('');
    try {
      const user = await signInWithEmail(trimEmail, password);
      setAuthUser(user);
    } catch (err: any) {
      if (isUserNotConfirmedError(err)) {
        try {
          await resendVerificationCode(trimEmail);
          setAuthView('register_confirm');
          setAlertConfig({
            title: t('auth.pendingAccountTitle', 'Pending account'),
            message: t('auth.pendingAccountMessage', 'It looks like your account has not been verified. We sent a new code to your email.'),
            confirmText: t('auth.understood', 'Got it'),
          });
        } catch {
          showError(t('auth.errors.resendFailed', 'Could not resend the code. Check your information.'));
        }
      } else {
        showError(err.message ?? t('auth.errors.loginFailed', 'Could not sign in. Check your information.'));
      }
    } finally {
      setLoading(false);
    }
  };

  const advanceToPassword = () => {
    const trimEmail = email.trim();
    if (!trimEmail || !trimEmail.includes('@')) {
      showError(t('auth.errors.invalidEmail', 'Please enter a valid email address.'));
      return;
    }

    setError('');
    setAuthView('register_password');
  };

  const handleRegister = async () => {
    const trimEmail = email.trim();
    if (password.length < 8) return showError(t('auth.errors.passwordMin', 'Password must be at least 8 characters.'));

    setLoading(true);
    setError('');
    try {
      const signUpResponse = await registerWithEmail(trimEmail, password);
      if (signUpResponse.nextStep?.signUpStep === 'CONFIRM_SIGN_UP' || !signUpResponse.isSignUpComplete) {
        setAuthView('register_confirm');
      } else {
        const user = await signInWithEmail(trimEmail, password);
        setAuthUser(user);
      }
    } catch (err: any) {
      if (isUsernameExistsError(err)) {
        try {
          await resendVerificationCode(trimEmail);
          setRecoveryCode('');
          setAuthView('register_confirm');
          setAlertConfig({
            title: t('auth.pendingAccountTitle', 'Pending account'),
            message:
              t('auth.pendingRegisterMessage', 'You had already started registration with this email. We sent a new code to finish verification.'),
            confirmText: t('auth.enterCodeAction', 'Enter code'),
          });
        } catch {
          showError(t('auth.errors.emailExists', 'This email is already registered. Sign in or recover your password.'));
        }
      } else {
        showError(err.message ?? t('auth.errors.createFailed', 'Could not create the account. Try again.'));
      }
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmRegistration = async () => {
    const trimEmail = email.trim();
    if (!recoveryCode.trim() || recoveryCode.length < OTP_LENGTH) return showError(t('auth.errors.codeSixDigits', 'Enter the 6 digits.'));

    setLoading(true);
    setError('');
    try {
      await confirmRegistration(trimEmail, recoveryCode);
      await finishConfirmedRegistration(trimEmail);
    } catch (err: any) {
      if (isPostConfirmationError(err)) {
        await finishConfirmedRegistration(trimEmail);
      } else {
        showError(err.message ?? t('auth.errors.invalidOrExpiredCode', 'Invalid or expired code. Check it again.'));
      }
    } finally {
      setLoading(false);
    }
  };

  const handleResendCode = async () => {
    const trimEmail = email.trim();
    if (!trimEmail) return showError(t('auth.errors.validEmailMissing', 'There is no valid email address.'));

    setLoading(true);
    setError('');
    try {
      await resendVerificationCode(trimEmail);
      setAlertConfig({
        title: t('auth.codeResentTitle', 'Code resent'),
        message: t('auth.codeResentMessage', 'We have sent a new verification code to your email.'),
        confirmText: t('auth.understood', 'Got it'),
      });
    } catch (err: any) {
      showError(err.message ?? t('auth.errors.resendFailed', 'Could not resend the code. Check your information.'));
    } finally {
      setLoading(false);
    }
  };

  const handleSendCode = async () => {
    const trimEmail = email.trim();
    if (!trimEmail) return showError(t('auth.errors.emailRequired', 'Enter your email.'));

    setLoading(true);
    setError('');
    try {
      await sendPasswordRecoveryCode(trimEmail);
      setAuthView('forgot_confirm');
    } catch (err: any) {
      showError(err.message ?? t('auth.errors.accountNotFound', 'No account was found with that email.'));
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmReset = async () => {
    if (!recoveryCode.trim()) return showError(t('auth.errors.recoveryCodeRequired', 'Enter the recovery code.'));
    if (newPassword.length < 8) return showError(t('auth.errors.passwordMin', 'Password must be at least 8 characters.'));

    setLoading(true);
    setError('');
    try {
      await confirmPasswordRecovery(email.trim(), recoveryCode, newPassword);
      setAlertConfig({
        title: t('auth.doneTitle', 'Done!'),
        message: t('auth.passwordUpdatedMessage', 'Password updated. You can now sign in.'),
        onConfirm: () => gotoView('login'),
      });
    } catch (err: any) {
      showError(err.message ?? t('auth.errors.invalidCode', 'Invalid code. Try again.'));
    } finally {
      setLoading(false);
    }
  };

  const handleGoBack = () => {
    setError('');
    if (view === 'register_password') setAuthView('register_email');
    else if (view === 'register_confirm') setAuthView('register_password');
    else if (view === 'forgot_confirm') setAuthView('forgot');
    else if (view === 'forgot') setAuthView('login');
  };

  return {
    view,
    email,
    password,
    recoveryCode,
    newPassword,
    showPass,
    loading,
    error,
    alertConfig,
    shakeAnim,
    canGoBack: view !== 'login' && view !== 'register_email',
    showHeaderLogo: view === 'login' || view === 'forgot',
    setEmail,
    setPassword,
    setRecoveryCode,
    setNewPassword,
    setShowPass,
    setAuthView,
    setAlertConfig,
    gotoView,
    beginRegister,
    handleCodeChange,
    handleLogin,
    advanceToPassword,
    handleRegister,
    handleConfirmRegistration,
    handleResendCode,
    handleSendCode,
    handleConfirmReset,
    handleGoBack,
  };
}
