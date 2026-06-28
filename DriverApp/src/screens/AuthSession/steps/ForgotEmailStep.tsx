import React from 'react';
import { ActivityIndicator, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { C } from '../../../theme/colors';
import { styles } from '../styles';

type ForgotEmailStepProps = {
  email: string;
  loading: boolean;
  errorNode: React.ReactNode;
  onEmailChange: (value: string) => void;
  onSendCode: () => void;
};

export function ForgotEmailStep({
  email,
  loading,
  errorNode,
  onEmailChange,
  onSendCode,
}: ForgotEmailStepProps) {
  return (
    <>
      <Text style={styles.wizardTitle}>Recuperar cuenta</Text>

      <TextInput
        style={styles.cleanInput}
        placeholder="Correo electronico"
        placeholderTextColor={C.textMuted}
        value={email}
        onChangeText={onEmailChange}
      />
      <View style={styles.cleanDivider} />

      <View style={styles.spacer} />
      {errorNode}

      <TouchableOpacity
        style={[styles.primaryButton, loading && styles.disabledButton]}
        onPress={onSendCode}
        disabled={loading}
      >
        {loading ? <ActivityIndicator color="#FFF" /> : <Text style={styles.primaryButtonText}>Enviar codigo</Text>}
      </TouchableOpacity>
    </>
  );
}
