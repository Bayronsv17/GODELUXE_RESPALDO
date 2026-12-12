import React from 'react';
import {
  ActivityIndicator,
  Modal,
  Text,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native';
import IonIcons from 'react-native-vector-icons/Ionicons';
import styles from './styles';

interface SignOutConfirmModalProps {
  visible: boolean;
  isSigningOut?: boolean;
  username?: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}

const SignOutConfirmModal: React.FC<SignOutConfirmModalProps> = ({
  visible,
  isSigningOut = false,
  username = null,
  onCancel,
  onConfirm,
}) => (
  <Modal
    visible={visible}
    transparent
    animationType="fade"
    statusBarTranslucent
    onRequestClose={isSigningOut ? undefined : onCancel}
  >
    <TouchableWithoutFeedback onPress={isSigningOut ? undefined : onCancel}>
      <View style={styles.overlay}>
        <TouchableWithoutFeedback>
          <View style={styles.card}>
            <View style={styles.header}>
              <View style={styles.iconWrap}>
                <IonIcons name="log-out-outline" size={24} color="#D92D20" />
              </View>
              <Text style={styles.title}>¿Cerrar sesión?</Text>
              <Text style={styles.subtitle}>
                {username
                  ? `${username}, tendrás que volver a iniciar sesión para pedir viajes.`
                  : 'Tendrás que volver a iniciar sesión para pedir viajes.'}
              </Text>
            </View>

            <TouchableOpacity
              style={[styles.dangerButton, isSigningOut && styles.buttonDisabled]}
              onPress={onConfirm}
              disabled={isSigningOut}
              activeOpacity={0.82}
              accessibilityRole="button"
              accessibilityLabel="Confirmar cierre de sesión"
            >
              {isSigningOut ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.dangerButtonText}>Cerrar sesión</Text>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.cancelButton, isSigningOut && styles.buttonDisabled]}
              onPress={onCancel}
              disabled={isSigningOut}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel="Cancelar cierre de sesión"
            >
              <Text style={styles.cancelButtonText}>Seguir aquí</Text>
            </TouchableOpacity>
          </View>
        </TouchableWithoutFeedback>
      </View>
    </TouchableWithoutFeedback>
  </Modal>
);

export default SignOutConfirmModal;
