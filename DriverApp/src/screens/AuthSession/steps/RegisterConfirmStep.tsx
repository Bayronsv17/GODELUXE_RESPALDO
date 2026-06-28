import React from 'react';
import { ActivityIndicator, Text, TouchableOpacity, View } from 'react-native';
import { OTP_LENGTH } from '../constants';
import { OtpCodeInput } from '../components/OtpCodeInput';
import { styles } from '../styles';

type RegisterConfirmStepProps = {
  email: string;
  code: string;
  loading: boolean;
  errorNode: React.ReactNode;
  onCodeChange: (value: string) => void;
  onConfirm: () => void;
  onResend: () => void;
};

export function RegisterConfirmStep({
  email,
  code,
  loading,
  errorNode,
  onCodeChange,
  onConfirm,
  onResend,
}: RegisterConfirmStepProps) {
  return (
    <>
      <Text style={styles.wizardTitle}>Ingresa el Código</Text>
      <Text style={styles.wizardSubtitle}>Código de verificación enviado a {email.trim()}</Text>

      <OtpCodeInput value={code} onChangeText={onCodeChange} />

      <View style={styles.spacer} />
      {errorNode}

      <TouchableOpacity
        style={[styles.primaryButton, (code.length < OTP_LENGTH || loading) && styles.disabledButton]}
        onPress={onConfirm}
        disabled={code.length < OTP_LENGTH || loading}
      >
        {loading ? <ActivityIndicator color="#FFF" /> : <Text style={styles.primaryButtonText}>Verificar y continuar</Text>}
      </TouchableOpacity>

      <TouchableOpacity onPress={onResend} style={styles.footerRow} disabled={loading}>
        <Text style={styles.linkTextDark}>¿No recibiste el código? Reenviar</Text>
      </TouchableOpacity>
    </>
  );
}
