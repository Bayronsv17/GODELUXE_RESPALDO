import React, { memo } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';

type Props = {
  visible: boolean;
  styles: any;
  hasActiveOrder: boolean;
  onClose: () => void;
  onSwitchAccount: () => void;
  onCancelTripPress: () => void;
};

export const HomeMenuSheet = memo(function HomeMenuSheet({
  visible,
  styles,
  hasActiveOrder,
  onClose,
  onSwitchAccount,
  onCancelTripPress,
}: Props) {
  if (!visible) return null;

  return (
    <View style={styles.menuOverlay}>
      <TouchableOpacity style={styles.menuBackdrop} activeOpacity={1} onPress={onClose} />
      <View style={styles.menuSheet}>
        <View style={styles.menuHandle} />
        <Text style={styles.menuTitle}>Menú</Text>
        <Text style={styles.menuSubtitle}>Selecciona una acción</Text>

        <TouchableOpacity style={styles.menuActionPrimary} onPress={onSwitchAccount}>
          <Icon name="account-switch" size={18} color="#ffffff" />
          <Text style={styles.menuActionPrimaryText}>Cambiar de cuenta</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.menuActionSecondary} onPress={hasActiveOrder ? onCancelTripPress : onClose}>
          <Text style={styles.menuActionSecondaryText}>
            {hasActiveOrder ? 'Cancelar viaje' : 'Cerrar'}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
});
