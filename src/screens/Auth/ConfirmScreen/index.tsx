import React, { useCallback, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  KeyboardAvoidingView,
  ScrollView,
  Pressable,
} from 'react-native';
import {
  authConfirmSignUp,
  authResendCode,
  authConfirmSignInOTP,
  authAutoSignIn,
} from '../../../services/authService';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useKeyboardHeight } from '../../../hooks/useKeyboardHeight';
import styles from './styles';

// ─── Props ──────────────────────────────────────────────────────────────────

interface ConfirmScreenProps {
  identifier: string;
  onConfirmed: () => void;
  onGoToLogin: () => void;
  mode?: 'signUp' | 'signInOTP';
  onConfirmSuccess?: () => void;
}

// ─── Component ──────────────────────────────────────────────────────────────

const CODE_LENGTH = 6;

const ConfirmScreen: React.FC<ConfirmScreenProps> = ({
  identifier,
  onConfirmed,
  onGoToLogin,
  mode = 'signUp',
  onConfirmSuccess,
}) => {
  const keyboardHeight = useKeyboardHeight();
  const insets = useSafeAreaInsets();
  const [code, setCode] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resendMessage, setResendMessage] = useState<string | null>(null);

  const inputRef = useRef<TextInput>(null);

  const handleCodeChange = useCallback((text: string) => {
    const digits = text.replace(/[^0-9]/g, '').slice(0, CODE_LENGTH);
    setCode(digits);
    setError(null);
  }, []);

  const focusInput = useCallback(() => {
    inputRef.current?.focus();
  }, []);

  // ── Confirmar ───────────────────────────────────────────────────────────
  const handleConfirm = useCallback(async () => {
    if (code.length < CODE_LENGTH) {
      setError('Ingresa el código completo de 6 dígitos');
      return;
    }

    setError(null);
    setIsSubmitting(true);

    if (mode === 'signInOTP') {
      const { data: confirmData, error: confirmError } = await authConfirmSignInOTP({
        confirmationCode: code,
      });

      setIsSubmitting(false);

      if (confirmError || !confirmData) {
        setError(confirmError ?? 'Código OTP inválido');
        return;
      }

      if (confirmData.isSignedIn) {
        if (onConfirmSuccess) {
          onConfirmSuccess();
        } else {
          onConfirmed();
        }
        return;
      }

      const nextStep = confirmData.nextStep?.signInStep;
      setError(
        `No se pudo completar el inicio de sesión (${nextStep ?? 'paso desconocido'}).`,
      );
      return;
    }

    // mode === 'signUp'
    const { error: serviceError } = await authConfirmSignUp({
      username: identifier,
      confirmationCode: code,
    });

    if (serviceError) {
      setIsSubmitting(false);
      setError(serviceError);
      return;
    }

    // Intentar autoSignIn para registros passwordless (teléfono sin contraseña).
    const { data: autoSignInData, error: autoSignInError } = await authAutoSignIn();

    setIsSubmitting(false);

    if (!autoSignInError && autoSignInData?.isSignedIn) {
      if (onConfirmSuccess) {
        onConfirmSuccess();
      } else {
        onConfirmed();
      }
      return;
    }

    onConfirmed();
  }, [code, identifier, mode, onConfirmed, onConfirmSuccess]);

  // ── Reenviar código ─────────────────────────────────────────────────────
  const handleResend = useCallback(async () => {
    if (mode === 'signInOTP') {
      setError('Para reenviar el código regresa a iniciar sesión y solicítalo de nuevo.');
      return;
    }

    setIsResending(true);
    setError(null);
    const { error: serviceError } = await authResendCode(identifier);
    setIsResending(false);
    if (serviceError) {
      setError(serviceError);
    } else {
      setResendMessage('Código reenviado. Revisa tu correo.');
      setTimeout(() => setResendMessage(null), 5000);
    }
  }, [identifier, mode]);

  return (
    <KeyboardAvoidingView
      style={styles.fullScreen}
      behavior="padding"
      keyboardVerticalOffset={0}
    >
      <ScrollView
        contentContainerStyle={[
          styles.container,
          {
            paddingTop: Math.max(insets.top + 16, 32),
            paddingBottom: keyboardHeight + insets.bottom + 32,
          },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <TouchableOpacity
          style={[styles.backButton, { top: insets.top + 12 }]}
          onPress={onGoToLogin}
        >
          <Text style={styles.backText}>← Volver</Text>
        </TouchableOpacity>

        <Text style={styles.title}>Confirma tu cuenta</Text>
        <Text style={styles.subtitle}>
          Enviamos un código de 6 dígitos al correo asociado a tu cuenta
        </Text>

        {/* Usuario */}
        <Text style={styles.usernameHint}>
          Cuenta: {identifier}
        </Text>

        {/* Inputs del código — patrón OTP: input oculto + cuadros visuales */}
        <View style={styles.inputWrapper}>
          <Text style={styles.label}>Código de verificación</Text>

          {/* Input real invisible que recibe el teclado */}
          <TextInput
            ref={inputRef}
            value={code}
            onChangeText={handleCodeChange}
            keyboardType="number-pad"
            maxLength={CODE_LENGTH}
            style={styles.hiddenInput}
            caretHidden
            autoFocus
          />

          {/* Cuadros visuales que muestran los dígitos */}
          <Pressable style={styles.codeInputContainer} onPress={focusInput}>
            {Array.from({ length: CODE_LENGTH }).map((_, i) => (
              <View
                key={i}
                style={[
                  styles.codeBox,
                  error ? styles.codeBoxError : null,
                  i === code.length && styles.codeBoxActive,
                ]}
              >
                <Text style={styles.codeDigit}>{code[i] ?? ''}</Text>
              </View>
            ))}
          </Pressable>
        </View>

        {/* Error */}
        {error && <Text style={styles.errorText}>{error}</Text>}
        {resendMessage && (
          <Text style={styles.successText}>
            {resendMessage}
          </Text>
        )}

        {/* Confirmar */}
        <TouchableOpacity
          style={[styles.button, isSubmitting && styles.buttonDisabled]}
          onPress={handleConfirm}
          disabled={isSubmitting}
          activeOpacity={0.8}
        >
          {isSubmitting ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.buttonText}>Confirmar cuenta</Text>
          )}
        </TouchableOpacity>

        {/* Reenviar */}
        <View style={styles.resendContainer}>
          <Text style={styles.resendText}>¿No recibiste el código? </Text>
          <TouchableOpacity onPress={handleResend} disabled={isResending}>
            <Text
              style={[
                styles.resendLink,
                isResending && styles.resendDisabled,
              ]}
            >
              {isResending ? 'Enviando...' : 'Reenviar'}
            </Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

export default ConfirmScreen;

