import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  PhoneOtpPurpose,
  closeSession,
  confirmPhoneAccess,
  resendPhoneAccessCode,
  restoreCurrentSession,
  startPhoneRegistration,
  startPhoneSignIn,
  normalizeMexicoPhone,
} from '../../../services/authService';
import { driverAccountExistsForPhone } from '../../../services/driverAccountLookupService';
import { claimDriverSession, isDriverProviderMissing } from '../../../services/driverSessionService';
import { useAuthStore } from '../../../store/useAuthStore';
import { OTP_LENGTH, SIGN_UP_OTP_MIN_LENGTH } from '../constants';
import { getAuthErrorParts, translateAuthError } from '../authErrorUtils';
import { AlertConfig, AuthView, PhoneOtpScreenMode } from '../types';

type PhoneAuthIntent = 'signIn' | 'register';

export function useAuthSessionFlow() {
  const RESEND_COOLDOWN_SECONDS = 60;
  const RESEND_WINDOW_MS = 60 * 60 * 1000;
  const MAX_RESENDS_PER_HOUR = 3;
  const { t } = useTranslation();
  const { setAuthUser } = useAuthStore();
  const [view, setView] = useState<AuthView>('login');
  const [phone, setPhone] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [otpPurpose, setOtpPurpose] = useState<PhoneOtpPurpose>('signIn');
  const [authIntent, setAuthIntent] = useState<PhoneAuthIntent>('signIn');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [alertConfig, setAlertConfig] = useState<AlertConfig | null>(null);
  const [resendCooldownSeconds, setResendCooldownSeconds] = useState(0);
  const resendTimestampsRef = useRef<number[]>([]);

  useEffect(() => {
    if (resendCooldownSeconds <= 0) return undefined;

    const timer = setInterval(() => {
      setResendCooldownSeconds((current) => Math.max(0, current - 1));
    }, 1000);

    return () => clearInterval(timer);
  }, [resendCooldownSeconds]);
  const showError = (message: unknown) => {
    setError(translateAuthError(message));
  };

  const logOtpConfirmationFailure = (confirmationError: unknown) => {
    if (!(globalThis as { __DEV__?: boolean }).__DEV__) return;
    const { name, message } = getAuthErrorParts(confirmationError);
    console.warn('[auth][confirm-otp] Cognito rejected the OTP challenge', { name, message });
  };

  const authorizeSingleSession = async () => {
    try {
      await claimDriverSession();
    } catch (sessionError) {
      // New Cognito users do not have a Provider record until they finish
      // DriverRegistrationScreen. Keep their authenticated session so the
      // app can take them directly to that registration flow.
      if (isDriverProviderMissing(sessionError)) return;
      await closeSession().catch(() => undefined);
      throw sessionError;
    }
  };

  const finishSession = async (user: Awaited<ReturnType<typeof restoreCurrentSession>>) => {
    if (!user) throw new Error('No fue posible recuperar tu sesión.');
    await authorizeSingleSession();
    setAuthUser(user);
  };

  const handleCodeChange = (value: string) => {
    setRecoveryCode(value.replace(/\D/g, '').slice(0, OTP_LENGTH));
  };

  const accountExistsWithoutSms = async (normalizedPhone: string) => {
    try {
      return await driverAccountExistsForPhone(normalizedPhone);
    } catch {
      throw new Error('No pudimos comprobar tu cuenta. Revisa tu conexión.');
    }
  };

  const restoreMatchingSession = async (normalizedPhone: string) => {
    const currentUser = await restoreCurrentSession().catch(() => null);
    if (!currentUser) return null;

    let currentPhone = '';
    try {
      currentPhone = currentUser.phone ? normalizeMexicoPhone(currentUser.phone) : '';
    } catch {
      currentPhone = '';
    }

    if (currentPhone === normalizedPhone) return currentUser;
    await closeSession().catch(() => undefined);
    return null;
  };

  const showOtp = (purpose: PhoneOtpPurpose) => {
    setOtpPurpose(purpose);
    setRecoveryCode('');
    setResendCooldownSeconds(RESEND_COOLDOWN_SECONDS);
    setView('otp');
  };

  const handleContinue = async () => {
    if (!phone.trim()) return showError('Ingresa tu número celular.');

    setLoading(true);
    setError('');
    try {
      const normalizedPhone = normalizeMexicoPhone(phone);
      const accountExists = await accountExistsWithoutSms(normalizedPhone);
      if (!accountExists) {
        showError('No encontramos un perfil de conductor terminado.');
        return;
      }

      setAuthIntent('signIn');
      const currentUser = await restoreMatchingSession(normalizedPhone);
      if (currentUser) {
        await finishSession(currentUser);
        return;
      }

      const result = await startPhoneSignIn(phone);
      if (result.isSignedIn) {
        await finishSession(await restoreCurrentSession());
        return;
      }

      showOtp(result.purpose ?? 'signIn');
    } catch (err) {
      showError(err);
    } finally {
      setLoading(false);
    }
  };

  const handleCreateAccount = async () => {
    if (!phone.trim()) return showError('Ingresa tu número celular para crear tu cuenta.');

    setLoading(true);
    setError('');
    try {
      const normalizedPhone = normalizeMexicoPhone(phone);
      const accountExists = await accountExistsWithoutSms(normalizedPhone);
      if (accountExists) {
        showError('Ya tienes un perfil de conductor. Inicia sesión.');
        return;
      }

      setAuthIntent('register');
      const currentUser = await restoreMatchingSession(normalizedPhone);
      if (currentUser) {
        await finishSession(currentUser);
        return;
      }

      const result = await startPhoneRegistration(phone);
      if (result.isSignedIn) {
        await finishSession(await restoreCurrentSession());
        return;
      }

      showOtp(result.purpose ?? 'signUp');
    } catch (err) {
      showError(err);
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmOtp = async () => {
    const minimumCodeLength = otpPurpose === 'signUp' ? SIGN_UP_OTP_MIN_LENGTH : OTP_LENGTH;
    if (recoveryCode.length < minimumCodeLength) {
      return showError(
        otpPurpose === 'signUp'
          ? 'Ingresa el código de verificación que recibiste por SMS.'
          : 'Ingresa los 8 dígitos del código.',
      );
    }

    setLoading(true);
    setError('');
    try {
      const result = await confirmPhoneAccess(phone, recoveryCode, otpPurpose);
      if (result.isSignedIn) {
        await finishSession(result.user);
        return;
      }

      setOtpPurpose('signIn');
      setRecoveryCode('');
      setResendCooldownSeconds(0);
      setView('registrationVerified');
    } catch (err) {
      logOtpConfirmationFailure(err);
      showError(err);
    } finally {
      setLoading(false);
    }
  };

  const handleRequestSignInOtp = async () => {
    setLoading(true);
    setError('');
    try {
      const result = await startPhoneSignIn(phone);
      if (result.isSignedIn) {
        await finishSession(await restoreCurrentSession());
        return;
      }

      showOtp(result.purpose ?? 'signIn');
    } catch (err) {
      showError(err);
    } finally {
      setLoading(false);
    }
  };

  const handleResendCode = async () => {
    if (resendCooldownSeconds > 0) {
      showError(`Espera ${resendCooldownSeconds} segundos antes de solicitar otro cÃ³digo.`);
      return;
    }

    const now = Date.now();
    resendTimestampsRef.current = resendTimestampsRef.current.filter(
      (timestamp) => now - timestamp < RESEND_WINDOW_MS,
    );

    if (resendTimestampsRef.current.length >= MAX_RESENDS_PER_HOUR) {
      showError('Alcanzaste el mÃ¡ximo de 3 reenvÃ­os por hora. IntÃ©ntalo mÃ¡s tarde.');
      return;
    }

    setLoading(true);
    setError('');
    try {
      await resendPhoneAccessCode(phone, otpPurpose);
      resendTimestampsRef.current.push(Date.now());
      setResendCooldownSeconds(RESEND_COOLDOWN_SECONDS);
      setAlertConfig({
        title: 'Código reenviado',
        message: 'Enviamos un nuevo código a tu número celular.',
        confirmText: t('auth.understood', 'Entendido'),
      });
    } catch (err) {
      showError(err);
    } finally {
      setLoading(false);
    }
  };

  const goToLogin = useCallback(() => {
    setError('');
    setRecoveryCode('');
    setAuthIntent('signIn');
    setView('login');
  }, []);

  const otpScreenMode: PhoneOtpScreenMode =
    authIntent === 'signIn'
      ? 'signIn'
      : otpPurpose === 'signIn'
        ? 'continueRegistration'
        : 'createAccount';

  return {
    view,
    phone,
    recoveryCode,
    otpPurpose,
    otpScreenMode,
    authIntent,
    loading,
    error,
    alertConfig,
    resendCooldownSeconds,
    resendsRemaining: Math.max(
      0,
      MAX_RESENDS_PER_HOUR - resendTimestampsRef.current.filter((timestamp) => Date.now() - timestamp < RESEND_WINDOW_MS).length,
    ),
    setPhone,
    setAlertConfig,
    handleCodeChange,
    handleContinue,
    handleCreateAccount,
    handleConfirmOtp,
    handleRequestSignInOtp,
    handleResendCode,
    handleGoBack: goToLogin,
  };
}
