import React, { useCallback, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Pressable,
} from 'react-native';
import { authConfirmSignUp, authResendCode } from '../../../services/authService';
import styles from './styles';

// ─── Props ──────────────────────────────────────────────────────────────────

interface ConfirmScreenProps {
  username: string;
  onConfirmed: () => void;
  onGoToLogin: () => void;
}

// ─── Component ──────────────────────────────────────────────────────────────

const CODE_LENGTH = 6;

const ConfirmScreen: React.FC<ConfirmScreenProps> = ({
  username,
  onConfirmed,
  onGoToLogin,
}) => {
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

    const { error: serviceError } = await authConfirmSignUp({
      username,
      confirmationCode: code,
    });

    setIsSubmitting(false);

    if (serviceError) {
      setError(serviceError);
      return;
    }

    onConfirmed();
  }, [code, username, onConfirmed]);

  // ── Reenviar código ─────────────────────────────────────────────────────
  const handleResend = useCallback(async () => {
    setIsResending(true);
    setError(null);
    const { error: serviceError } = await authResendCode(username);
    setIsResending(false);
    if (serviceError) {
      setError(serviceError);
    } else {
      setResendMessage('Código reenviado. Revisa tu correo.');
      setTimeout(() => setResendMessage(null), 5000);
    }
  }, [username]);

  return (
    <KeyboardAvoidingView
      style={styles.fullScreen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
      >
        <TouchableOpacity style={styles.backButton} onPress={onGoToLogin}>
          <Text style={styles.backText}>← Volver</Text>
        </TouchableOpacity>

        <Text style={styles.title}>Confirma tu cuenta</Text>
        <Text style={styles.subtitle}>
          Enviamos un código de 6 dígitos a tu correo
        </Text>

        {/* Usuario */}
        <Text style={styles.usernameHint}>
          Usuario: {username}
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

