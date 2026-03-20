import React, { useState, useCallback } from 'react';
import LoginScreen from './LoginScreen';
import RegisterScreen from './RegisterScreen';
import ConfirmScreen from './ConfirmScreen';

/**
 * AuthScreen — Navigator local entre Login / Register / Confirm.
 *
 * Patrón: estado local para manejar el sub-flujo de autenticación.
 * No usa react-navigation para evitar añadir dependencias innecesarias.
 * Cuando se complete login/confirmación, useAuthStore se actualiza y
 * App.tsx redirige automáticamente al flujo principal.
 */

type AuthStep = 'login' | 'register' | 'confirm';

const AuthScreen: React.FC = () => {
  const [step, setStep] = useState<AuthStep>('login');
  const [pendingUsername, setPendingUsername] = useState('');

  const handleGoToRegister = useCallback(() => setStep('register'), []);
  const handleGoToLogin = useCallback(() => setStep('login'), []);

  const handleGoToConfirm = useCallback((username: string) => {
    setPendingUsername(username);
    setStep('confirm');
  }, []);

  // onConfirmed: vuelve a login para que el usuario haga sign-in
  // (el trigger postConfirmation ya escribió el item en DynamoDB)
  const handleConfirmed = useCallback(() => {
    setStep('login');
  }, []);

  if (step === 'register') {
    return (
      <RegisterScreen
        onGoToLogin={handleGoToLogin}
        onGoToConfirm={handleGoToConfirm}
      />
    );
  }

  if (step === 'confirm') {
    return (
      <ConfirmScreen
        username={pendingUsername}
        onConfirmed={handleConfirmed}
        onGoToLogin={handleGoToLogin}
      />
    );
  }

  return <LoginScreen onGoToRegister={handleGoToRegister} />;
};

export default AuthScreen;
