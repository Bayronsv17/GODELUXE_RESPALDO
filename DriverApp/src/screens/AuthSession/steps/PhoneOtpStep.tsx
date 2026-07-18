import React from 'react';
import { ActivityIndicator, Text, TouchableOpacity, View } from 'react-native';
import { OtpCodeInput } from '../components/OtpCodeInput';
import { OTP_LENGTH, SIGN_UP_OTP_MIN_LENGTH } from '../constants';
import { styles } from '../styles';
import { PhoneOtpScreenMode } from '../types';

type PhoneOtpStepProps = {
  phone: string;
  code: string;
  mode: PhoneOtpScreenMode;
  loading: boolean;
  errorNode: React.ReactNode;
  onCodeChange: (value: string) => void;
  onConfirm: () => void;
  onResend: () => void;
  resendCooldownSeconds: number;
  resendsRemaining: number;
};

export function PhoneOtpStep({
  phone,
  code,
  mode,
  loading,
  errorNode,
  onCodeChange,
  onConfirm,
  onResend,
  resendCooldownSeconds,
  resendsRemaining,
}: PhoneOtpStepProps) {
  const minimumCodeLength = mode === 'createAccount' ? SIGN_UP_OTP_MIN_LENGTH : OTP_LENGTH;
  const content = {
    createAccount: {
      title: 'Crea tu cuenta',
      subtitle: `Ingresa el código enviado a ${phone.trim()} para verificar tu número.`,
      button: 'Verificar y crear cuenta',
    },
    continueRegistration: {
      title: 'Continúa tu registro',
      subtitle: `Tu número ya está verificado. Ingresa el código enviado a ${phone.trim()} para continuar.`,
      button: 'Continuar registro',
    },
    signIn: {
      title: 'Inicia sesión',
      subtitle: `Ingresa el código enviado a ${phone.trim()} para iniciar sesión.`,
      button: 'Iniciar sesión',
    },
  }[mode];

  return (
    <>
      <Text style={styles.title}>{content.title}</Text>
      <Text style={styles.wizardSubtitle}>{content.subtitle}</Text>
      <OtpCodeInput value={code} onChangeText={onCodeChange} />
      <View style={styles.spacer} />
      {errorNode}
      <TouchableOpacity
        style={[styles.primaryButton, (code.length < minimumCodeLength || loading) && styles.disabledButton]}
        onPress={onConfirm}
        disabled={code.length < minimumCodeLength || loading}
      >
        {loading ? (
          <ActivityIndicator color="#FFF" />
        ) : (
          <Text style={styles.primaryButtonText}>{content.button}</Text>
        )}
      </TouchableOpacity>
      <TouchableOpacity
        onPress={onResend}
        style={styles.footerRow}
        disabled={loading || resendCooldownSeconds > 0 || resendsRemaining <= 0}
      >
        <Text style={styles.linkTextDark}>
          {resendCooldownSeconds > 0
            ? `Reenviar en ${resendCooldownSeconds}s`
            : resendsRemaining <= 0
              ? 'Máximo de reenvíos alcanzado'
              : '¿No recibiste el código? Reenviar'}
        </Text>
      </TouchableOpacity>
    </>
  );
}
