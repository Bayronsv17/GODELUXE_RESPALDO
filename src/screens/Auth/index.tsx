import React, { useState, useCallback } from 'react';
import { View } from 'react-native';
import LoginScreen from './LoginScreen';
import RegisterScreen from './RegisterScreen';
import ConfirmScreen from './ConfirmScreen';
import ForgotPasswordScreen from './ForgotPasswordScreen';
import ScreenTransition from '../../components/ScreenTransition';
import { useAuthStore } from '../../store/useAuthStore';

/**
 * AuthScreen — Navigator local entre Login / Register / Confirm / ForgotPassword.
 *
 * Patrón: estado local para manejar el sub-flujo de autenticación.
 * No usa react-navigation para evitar añadir dependencias innecesarias.
 * Cuando se complete login/confirmación, useAuthStore se actualiza y
 * App.tsx redirige automáticamente al flujo principal.
 *
 * Cada cambio de step usa ScreenTransition (key={step}) para una entrada
 * suave en lugar del swap instantáneo. El fondo blanco evita ver el
 * windowBackground (transparente) durante la animación.
 */

type AuthStep = 'login' | 'register' | 'confirm' | 'confirmOTP' | 'forgot';

const AuthScreen: React.FC = () => {
  const refreshUser = useAuthStore((s) => s.refreshUser);
  const [step, setStep] = useState<AuthStep>('login');
  const [pendingIdentifier, setPendingIdentifier] = useState('');

  const handleGoToRegister = useCallback(() => setStep('register'), []);
  const handleGoToLogin = useCallback(() => setStep('login'), []);
  const handleGoToForgot = useCallback(() => setStep('forgot'), []);

  const handleGoToConfirm = useCallback((identifier: string) => {
    setPendingIdentifier(identifier);
    setStep('confirm');
  }, []);

  const handleGoToConfirmOTP = useCallback((identifier: string) => {
    setPendingIdentifier(identifier);
    setStep('confirmOTP');
  }, []);

  // onConfirmed: vuelve a login para que el usuario haga sign-in
  // (el usuario confirma y luego inicia sesión normalmente)
  const handleConfirmed = useCallback(() => {
    setStep('login');
  }, []);

  const handleAuthSuccess = useCallback(async () => {
    await refreshUser();
  }, [refreshUser]);

  let screen: React.ReactNode;

  if (step === 'forgot') {
    screen = (
      <ForgotPasswordScreen
        onSuccess={() => setStep('login')}
        onBack={() => setStep('login')}
      />
    );
  } else if (step === 'register') {
    screen = (
      <RegisterScreen
        onGoToLogin={handleGoToLogin}
        onGoToConfirm={handleGoToConfirm}
      />
    );
  } else if (step === 'confirmOTP') {
    screen = (
      <ConfirmScreen
        identifier={pendingIdentifier}
        onConfirmed={handleConfirmed}
        onGoToLogin={handleGoToLogin}
        mode="signInOTP"
        onConfirmSuccess={handleAuthSuccess}
      />
    );
  } else if (step === 'confirm') {
    screen = (
      <ConfirmScreen
        identifier={pendingIdentifier}
        onConfirmed={handleConfirmed}
        onGoToLogin={handleGoToLogin}
        mode="signUp"
        onConfirmSuccess={handleAuthSuccess}
      />
    );
  } else {
    screen = (
      <LoginScreen
        onGoToRegister={handleGoToRegister}
        onGoToForgot={handleGoToForgot}
      />
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: '#FFFFFF' }}>
      <ScreenTransition key={step} visible variant="push" duration={280}>
        {screen}
      </ScreenTransition>
    </View>
  );
};

export default AuthScreen;
