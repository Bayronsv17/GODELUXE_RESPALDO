import React from 'react';
import { ActivityIndicator, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { C } from '../../../theme/colors';
import { styles } from '../styles';

type ForgotConfirmStepProps = {
  code: string;
  newPassword: string;
  loading: boolean;
  errorNode: React.ReactNode;
  onCodeChange: (value: string) => void;
  onNewPasswordChange: (value: string) => void;
  onConfirmReset: () => void;
};

export function ForgotConfirmStep({
  code,
  newPassword,
  loading,
  errorNode,
  onCodeChange,
  onNewPasswordChange,
  onConfirmReset,
}: ForgotConfirmStepProps) {
  return (
    <>
      <Text style={styles.wizardTitle}>Ingresa el Código</Text>
      <TextInput
        style={styles.cleanInput}
        placeholder="Código"
        placeholderTextColor={C.textMuted}
        value={code}
        onChangeText={onCodeChange}
        keyboardType="number-pad"
      />
      <View style={styles.cleanDivider} />

      <TextInput
        style={styles.cleanInput}
        placeholder="Nueva Contraseña"
        placeholderTextColor={C.textMuted}
        value={newPassword}
        onChangeText={onNewPasswordChange}
        secureTextEntry
      />
      <View style={styles.cleanDivider} />

      <View style={styles.spacer} />
      {errorNode}

      <TouchableOpacity
        style={[styles.primaryButton, loading && styles.disabledButton]}
        onPress={onConfirmReset}
        disabled={loading}
      >
        {loading ? <ActivityIndicator color="#FFF" /> : <Text style={styles.primaryButtonText}>Cambiar contraseña</Text>}
      </TouchableOpacity>
    </>
  );
}
