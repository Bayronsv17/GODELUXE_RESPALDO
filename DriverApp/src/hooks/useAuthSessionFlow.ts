import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated } from 'react-native';
import { useTranslation } from 'react-i18next';
import {
  closeSession,
  completeNewPassword,
  confirmPasswordRecovery,
  confirmRegistration,
  registerWithEmail,
  resendVerificationCode,
  sendPasswordRecoveryCode,
  signInWithEmail,
} from '../services/authService';
import { claimDriverSession, isDriverProviderMissing } from '../services/driverSessionService';
import { useAuthStore } from '../store/useAuthStore';
import {
  EMAIL_CONFIRMATION_CODE_LENGTH,
  isPasswordPolicyCompliant,
} from '../screens/AuthSession/constants';
import {
  isPostConfirmationError,
  isUserNotConfirmedError,
  isUsernameExistsError,
  translateAuthError,
} from '../screens/AuthSession/authErrorUtils';
import { AlertConfig, AuthView } from '../screens/AuthSession/types';
import type { DriverRequiredAttribute } from '../types/auth';

const RESEND_COOLDOWN_SECONDS = 60;
const RESEND_WINDOW_MS = 60 * 60 * 1000;
const MAX_RESENDS_PER_HOUR = 3;

export function useAuthSessionFlow() {
  const { t } = useTranslation();
  const { setAuthUser } = useAuthStore();
  const [view, setView] = useState<AuthView>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newPasswordMissingAttributes, setNewPasswordMissingAttributes] = useState<DriverRequiredAttribute[]>([]);
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [alertConfig, setAlertConfig] = useState<AlertConfig | null>(null);
  const [resendCooldownSeconds, setResendCooldownSeconds] = useState(0);

  const shakeAnim = useRef(new Animated.Value(0)).current;
  const resendTimestampsRef = useRef<number[]>([]);

  useEffect(() => {
    if (resendCooldownSeconds <= 0) return undefined;
    const timer = setInterval(() => {
      setResendCooldownSeconds((current) => Math.max(0, current - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldownSeconds]);

  const shake = () => {
    Animated.sequence([
      Animated.timing(shakeAnim, { toValue: 8, duration: 60, useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: -8, duration: 60, useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: 6, duration: 60, useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: -4, duration: 60, useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: 0, duration: 50, useNativeDriver: true }),
    ]).start();
  };

  const showError = (message: unknown) => {
    setError(translateAuthError(message));
    shake();
  };

  const authorizeSingleSession = async () => {
    try {
      await claimDriverSession();
    } catch (sessionError) {
      // A new account has no Provider until the driver sends the onboarding.
      if (isDriverProviderMissing(sessionError)) return;
      await closeSession().catch(() => undefined);
      throw sessionError;
    }
  };

  const finishSession = async (
    user: Extract<Awaited<ReturnType<typeof signInWithEmail>>, { isSignedIn: true }>['user'],
  ) => {
    await authorizeSingleSession();
    setAuthUser(user);
  };

  const continueEmailSignIn = async (result: Awaited<ReturnType<typeof signInWithEmail>>) => {
    if (!result.isSignedIn) {
      setPassword('');
      setNewPassword('');
      setNewPasswordMissingAttributes(result.missingAttributes);
      setError('');
      setView('new_password_required');
      return false;
    }

    await finishSession(result.user);
    return true;
  };

  const clearForm = () => {
    setError('');
    setPassword('');
    setRecoveryCode('');
    setNewPassword('');
    setNewPasswordMissingAttributes([]);
  };

  const gotoView = useCallback((nextView: AuthView) => {
    clearForm();
    setView(nextView);
  }, []);

  const beginRegister = () => gotoView('register_email');

  const handleCodeChange = (value: string) => {
    setRecoveryCode(value.replace(/\D/g, '').slice(0, EMAIL_CONFIRMATION_CODE_LENGTH));
  };

  const handleLogin = async () => {
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) return showError(t('auth.errors.emailRequired'));
    if (!password) return showError(t('auth.errors.passwordRequired'));

    setLoading(true);
    setError('');
    try {
      await continueEmailSignIn(await signInWithEmail(normalizedEmail, password));
    } catch (loginError) {
      if (isUserNotConfirmedError(loginError)) {
        try {
          await resendVerificationCode(normalizedEmail);
          setRecoveryCode('');
          setResendCooldownSeconds(RESEND_COOLDOWN_SECONDS);
          setView('register_confirm');
          setAlertConfig({
            title: t('auth.pendingAccountTitle'),
            message: t('auth.pendingAccountMessage'),
            confirmText: t('auth.enterCodeAction'),
          });
        } catch (resendError) {
          showError(resendError);
        }
      } else {
        showError(loginError);
      }
    } finally {
      setLoading(false);
    }
  };

  const advanceToPassword = () => {
    const normalizedEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      showError(t('auth.errors.invalidEmail'));
      return;
    }
    setEmail(normalizedEmail);
    setError('');
    setView('register_password');
  };

  const handleRegister = async () => {
    if (!isPasswordPolicyCompliant(password)) {
      return showError(t('auth.errors.passwordPolicy'));
    }

    const normalizedEmail = email.trim().toLowerCase();
    setLoading(true);
    setError('');
    try {
      const result = await registerWithEmail(normalizedEmail, password);
      if (result.isSignUpComplete) {
        await continueEmailSignIn(await signInWithEmail(normalizedEmail, password));
        return;
      }

      setRecoveryCode('');
      setResendCooldownSeconds(RESEND_COOLDOWN_SECONDS);
      setView('register_confirm');
    } catch (registerError) {
      if (isUsernameExistsError(registerError)) {
        try {
          await resendVerificationCode(normalizedEmail);
          setRecoveryCode('');
          setResendCooldownSeconds(RESEND_COOLDOWN_SECONDS);
          setView('register_confirm');
          setAlertConfig({
            title: t('auth.pendingAccountTitle'),
            message: t('auth.pendingRegisterMessage'),
            confirmText: t('auth.enterCodeAction'),
          });
        } catch {
          showError(t('auth.errors.emailExists'));
        }
      } else {
        showError(registerError);
      }
    } finally {
      setLoading(false);
    }
  };

  const finishConfirmedRegistration = async () => {
    try {
      const didFinish = await continueEmailSignIn(await signInWithEmail(email, password));
      if (didFinish) {
        setAlertConfig({
          title: t('auth.accountVerifiedTitle'),
          message: t('auth.accountVerifiedMessage'),
          confirmText: t('registration.next'),
        });
      }
    } catch (signInError) {
      setPassword('');
      setRecoveryCode('');
      setView('login');
      setAlertConfig({
        title: t('auth.accountVerifiedTitle'),
        message: t('auth.accountAlreadyVerifiedMessage'),
        confirmText: t('auth.login'),
      });
      if (isUserNotConfirmedError(signInError)) showError(signInError);
    }
  };

  const handleConfirmRegistration = async () => {
    if (recoveryCode.length !== EMAIL_CONFIRMATION_CODE_LENGTH) {
      return showError(t('auth.errors.codeSixDigits'));
    }

    setLoading(true);
    setError('');
    try {
      await confirmRegistration(email, recoveryCode);
      await finishConfirmedRegistration();
    } catch (confirmationError) {
      if (isPostConfirmationError(confirmationError)) {
        await finishConfirmedRegistration();
      } else {
        const details = `${(confirmationError as { name?: string })?.name ?? ''} ${(confirmationError as { message?: string })?.message ?? ''}`.toLowerCase();
        if (details.includes('expiredcode') || details.includes('codeexpired') || details.includes('código ha expirado') || details.includes('codigo ha expirado')) {
          setRecoveryCode('');
          setResendCooldownSeconds(0);
        }
        showError(confirmationError);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleResendCode = async () => {
    if (resendCooldownSeconds > 0) {
      showError(t('auth.errors.resendCooldown', { seconds: resendCooldownSeconds }));
      return;
    }

    const now = Date.now();
    resendTimestampsRef.current = resendTimestampsRef.current.filter(
      (timestamp) => now - timestamp < RESEND_WINDOW_MS,
    );
    if (resendTimestampsRef.current.length >= MAX_RESENDS_PER_HOUR) {
      showError(t('auth.errors.resendHourlyLimit'));
      return;
    }

    setLoading(true);
    setError('');
    try {
      await resendVerificationCode(email);
      resendTimestampsRef.current.push(now);
      setResendCooldownSeconds(RESEND_COOLDOWN_SECONDS);
      setAlertConfig({
        title: t('auth.codeResentTitle'),
        message: t('auth.codeResentMessage'),
        confirmText: t('auth.understood'),
      });
    } catch (resendError) {
      showError(resendError);
    } finally {
      setLoading(false);
    }
  };

  const handleSendCode = async () => {
    if (!email.trim()) return showError(t('auth.errors.emailRequired'));

    setLoading(true);
    setError('');
    try {
      await sendPasswordRecoveryCode(email);
      setRecoveryCode('');
      setView('forgot_confirm');
    } catch (recoveryError) {
      showError(recoveryError);
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmReset = async () => {
    if (recoveryCode.length !== EMAIL_CONFIRMATION_CODE_LENGTH) {
      return showError(t('auth.errors.codeSixDigits'));
    }
    if (!isPasswordPolicyCompliant(newPassword)) {
      return showError(t('auth.errors.passwordPolicy'));
    }

    setLoading(true);
    setError('');
    try {
      await confirmPasswordRecovery(email, recoveryCode, newPassword);
      setAlertConfig({
        title: t('auth.doneTitle'),
        message: t('auth.passwordUpdatedMessage'),
        confirmText: t('auth.login'),
        onConfirm: () => gotoView('login'),
      });
    } catch (resetError) {
      showError(resetError);
    } finally {
      setLoading(false);
    }
  };

  const handleCompleteNewPassword = async () => {
    if (!isPasswordPolicyCompliant(newPassword)) {
      return showError(t('auth.errors.passwordPolicy'));
    }

    setLoading(true);
    setError('');
    try {
      await finishSession(await completeNewPassword(email, newPassword, newPasswordMissingAttributes));
    } catch (challengeError) {
      showError(challengeError);
    } finally {
      setLoading(false);
    }
  };

  const handleGoBack = () => {
    setError('');
    if (view === 'register_password') setView('register_email');
    else if (view === 'register_confirm') setView('login');
    else if (view === 'forgot_confirm') setView('forgot');
    else if (view === 'forgot') setView('login');
    else if (view === 'new_password_required') {
      closeSession().catch(() => undefined);
      setNewPassword('');
      setNewPasswordMissingAttributes([]);
      setView('login');
    }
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
    resendCooldownSeconds,
    canGoBack: view !== 'login' && view !== 'register_email',
    showHeaderLogo: view === 'login' || view === 'forgot',
    setEmail,
    setPassword,
    setNewPassword,
    setShowPass,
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
    handleCompleteNewPassword,
    handleGoBack,
  };
}
