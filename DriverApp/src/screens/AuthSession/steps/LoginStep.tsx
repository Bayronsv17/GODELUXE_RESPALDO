import React from 'react';
import { ActivityIndicator, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { C } from '../../../theme/colors';
import { styles } from '../styles';

type LoginStepProps = {
  phone: string;
  loading: boolean;
  errorNode: React.ReactNode;
  onPhoneChange: (value: string) => void;
  onContinue: () => void;
  onCreateAccount: () => void;
};

export function LoginStep({
  phone,
  loading,
  errorNode,
  onPhoneChange,
  onContinue,
  onCreateAccount,
}: LoginStepProps) {
  return (
    <>
      <Text style={styles.title}>Inicia sesión</Text>
      <Text style={styles.wizardSubtitle}>Ingresa tu número celular.</Text>

      <View style={styles.phoneInputRow}>
        <Text style={styles.phonePrefix}>+52</Text>
        <TextInput
          style={styles.phoneInput}
          placeholder="000 000 0000"
          placeholderTextColor={C.textMuted}
          value={phone}
          onChangeText={onPhoneChange}
          keyboardType="phone-pad"
          textContentType="telephoneNumber"
          autoComplete="tel"
          maxLength={14}
          returnKeyType="done"
          onSubmitEditing={onContinue}
        />
      </View>
      <View style={styles.cleanDivider} />

      <View style={styles.loginActions}>
        {errorNode}
        <TouchableOpacity
          style={[styles.primaryButton, loading && styles.disabledButton]}
          onPress={onContinue}
          disabled={loading}
        >
          {loading ? <ActivityIndicator color="#FFF" /> : <Text style={styles.primaryButtonText}>Iniciar sesión</Text>}
        </TouchableOpacity>

        <TouchableOpacity
          onPress={onCreateAccount}
          style={[styles.secondaryButton, loading && styles.secondaryButtonDisabled]}
          disabled={loading}
        >
          <Text style={styles.secondaryButtonText}>Crear o continuar registro</Text>
        </TouchableOpacity>
      </View>
    </>
  );
}
