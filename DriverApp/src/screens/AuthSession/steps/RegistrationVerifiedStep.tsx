import React from 'react';
import { ActivityIndicator, Text, TouchableOpacity, View } from 'react-native';
import { styles } from '../styles';

type RegistrationVerifiedStepProps = {
  phone: string;
  loading: boolean;
  errorNode: React.ReactNode;
  onRequestSignInOtp: () => void;
};

export function RegistrationVerifiedStep({
  phone,
  loading,
  errorNode,
  onRequestSignInOtp,
}: RegistrationVerifiedStepProps) {
  return (
    <>
      <Text style={styles.title}>Número verificado</Text>
      <Text style={styles.wizardSubtitle}>
        Verificamos el número {phone.trim()}. Envía un código de acceso cuando estés listo para continuar.
      </Text>
      <View style={styles.spacer} />
      {errorNode}
      <TouchableOpacity
        style={[styles.primaryButton, loading && styles.disabledButton]}
        onPress={onRequestSignInOtp}
        disabled={loading}
      >
        {loading ? (
          <ActivityIndicator color="#FFF" />
        ) : (
          <Text style={styles.primaryButtonText}>Enviar código para continuar</Text>
        )}
      </TouchableOpacity>
    </>
  );
}
