import { useCallback, useRef, useState } from 'react';
import { Animated } from 'react-native';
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
        title: 'Cuenta verificada',
        message: 'Tu cuenta ha sido confirmada con éxito. Sigamos con el registro.',
        confirmText: 'Aceptar',
      });
    } catch {
      setPassword('');
      setRecoveryCode('');
      setAlertConfig({
        title: 'Cuenta verificada',
        message:
          'Tu correo ya fue confirmado. Ahora inicia sesión con la contraseña que usaste al registrarte, o recupérala si no la recuerdas.',
        confirmText: 'Ir a iniciar sesión',
        onConfirm: () => setAuthView('login'),
      });
    }
  };

  const handleLogin = async () => {
    const trimEmail = email.trim();
    if (!trimEmail) return showError('Ingresa tu correo electrónico.');
    if (!password) return showError('Ingresa tu contraseña.');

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
            title: 'Cuenta pendiente',
            message: 'Parece que tu cuenta no ha sido verificada. Te enviamos un nuevo código a tu correo.',
            confirmText: 'Entendido',
          });
        } catch {
          showError('Error al reenviar el código. Revisa tus datos.');
        }
      } else {
        showError(err.message ?? 'Error al iniciar sesión. Verifica tus datos.');
      }
    } finally {
      setLoading(false);
    }
  };

  const advanceToPassword = () => {
    const trimEmail = email.trim();
    if (!trimEmail || !trimEmail.includes('@')) {
      showError('Por favor ingresa un correo electrónico válido.');
      return;
    }

    setError('');
    setAuthView('register_password');
  };

  const handleRegister = async () => {
    const trimEmail = email.trim();
    if (password.length < 8) return showError('La contraseña debe tener al menos 8 caracteres.');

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
            title: 'Cuenta pendiente',
            message:
              'Ya habías iniciado el registro con este correo. Te enviamos un nuevo código para terminar la verificación.',
            confirmText: 'Ingresar código',
          });
        } catch {
          showError('Este correo ya está registrado. Inicia sesión o recupera tu contraseña.');
        }
      } else {
        showError(err.message ?? 'Error al crear la cuenta. Intenta de nuevo.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmRegistration = async () => {
    const trimEmail = email.trim();
    if (!recoveryCode.trim() || recoveryCode.length < OTP_LENGTH) return showError('Ingresa los 6 dígitos.');

    setLoading(true);
    setError('');
    try {
      await confirmRegistration(trimEmail, recoveryCode);
      await finishConfirmedRegistration(trimEmail);
    } catch (err: any) {
      if (isPostConfirmationError(err)) {
        await finishConfirmedRegistration(trimEmail);
      } else {
        showError(err.message ?? 'Código inválido o expirado. Verifica otra vez.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleResendCode = async () => {
    const trimEmail = email.trim();
    if (!trimEmail) return showError('No hay un correo electrónico válido.');

    setLoading(true);
    setError('');
    try {
      await resendVerificationCode(trimEmail);
      setAlertConfig({
        title: 'Código reenviado',
        message: 'Hemos enviado un nuevo código de verificación a tu correo.',
        confirmText: 'Entendido',
      });
    } catch (err: any) {
      showError(err.message ?? 'Error al reenviar el código. Intenta de nuevo.');
    } finally {
      setLoading(false);
    }
  };

  const handleSendCode = async () => {
    const trimEmail = email.trim();
    if (!trimEmail) return showError('Ingresa tu correo electrónico.');

    setLoading(true);
    setError('');
    try {
      await sendPasswordRecoveryCode(trimEmail);
      setAuthView('forgot_confirm');
    } catch (err: any) {
      showError(err.message ?? 'No se encontró una cuenta con ese correo.');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmReset = async () => {
    if (!recoveryCode.trim()) return showError('Ingresa el código de recuperación.');
    if (newPassword.length < 8) return showError('La nueva contraseña debe tener al menos 8 caracteres.');

    setLoading(true);
    setError('');
    try {
      await confirmPasswordRecovery(email.trim(), recoveryCode, newPassword);
      setAlertConfig({
        title: '¡Listo!',
        message: 'Contraseña actualizada. Ahora inicia sesión.',
        onConfirm: () => gotoView('login'),
      });
    } catch (err: any) {
      showError(err.message ?? 'Código inválido. Inténtalo de nuevo.');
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
