import React from 'react';
import { ActivityIndicator, Text, TextInput, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { C } from '../../../theme/colors';
import { styles } from '../styles';

type RegisterPasswordStepProps = {
  password: string;
  showPass: boolean;
  loading: boolean;
  errorNode: React.ReactNode;
  onPasswordChange: (value: string) => void;
  onTogglePassword: () => void;
  onRegister: () => void;
};

export function RegisterPasswordStep({
  password,
  showPass,
  loading,
  errorNode,
  onPasswordChange,
  onTogglePassword,
  onRegister,
}: RegisterPasswordStepProps) {
  return (
    <>
      <Text style={styles.wizardTitle}>Crea tu Contraseña</Text>

      <View style={styles.passwordRow}>
        <TextInput
          style={[styles.wizardLargeInput, { flex: 1, borderBottomWidth: 0, marginBottom: 0 }]}
          placeholder="Contraseña"
          placeholderTextColor={C.textMuted}
          value={password}
          onChangeText={onPasswordChange}
          secureTextEntry={!showPass}
          autoFocus
        />
        <TouchableOpacity onPress={onTogglePassword} style={styles.eyeIcon}>
          <Icon name={showPass ? 'eye-off-outline' : 'eye-outline'} size={24} color={C.textPrimary} />
        </TouchableOpacity>
      </View>
      <View style={styles.cleanDivider} />

      <Text style={styles.helperText}>Debe contener al menos 8 caracteres.</Text>

      <View style={styles.spacer} />
      {errorNode}

      <TouchableOpacity
        style={[styles.primaryButton, (!password || loading) && styles.disabledButton]}
        onPress={onRegister}
        disabled={!password || loading}
      >
        {loading ? <ActivityIndicator color="#FFF" /> : <Text style={styles.primaryButtonText}>Siguiente</Text>}
      </TouchableOpacity>
    </>
  );
}
