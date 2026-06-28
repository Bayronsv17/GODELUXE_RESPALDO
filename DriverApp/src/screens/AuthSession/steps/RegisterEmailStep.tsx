import React from 'react';
import { Platform, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { C } from '../../../theme/colors';
import { styles } from '../styles';

type RegisterEmailStepProps = {
  email: string;
  loading: boolean;
  errorNode: React.ReactNode;
  onEmailChange: (value: string) => void;
  onNext: () => void;
};

export function RegisterEmailStep({
  email,
  loading,
  errorNode,
  onEmailChange,
  onNext,
}: RegisterEmailStepProps) {
  return (
    <>
      <Text style={styles.wizardTitle}>Ingresa tu Correo</Text>

      <TextInput
        style={styles.wizardLargeInput}
        placeholder="tu@correo.com"
        placeholderTextColor={C.textMuted}
        value={email}
        onChangeText={onEmailChange}
        keyboardType="email-address"
        autoCapitalize="none"
        autoFocus={Platform.OS === 'ios'}
      />
      <View style={styles.cleanDivider} />

      <View style={styles.spacer} />
      {errorNode}

      <TouchableOpacity
        style={[styles.primaryButton, (!email || loading) && styles.disabledButton]}
        onPress={onNext}
        disabled={!email || loading}
      >
        <Text style={styles.primaryButtonText}>Siguiente</Text>
      </TouchableOpacity>
    </>
  );
}
