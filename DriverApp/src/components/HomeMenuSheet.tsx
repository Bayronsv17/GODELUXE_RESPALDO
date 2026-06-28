import React, { memo } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { useTranslation } from 'react-i18next';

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
  const { t } = useTranslation();
  if (!visible) return null;

  return (
    <View style={styles.menuOverlay}>
      <TouchableOpacity style={styles.menuBackdrop} activeOpacity={1} onPress={onClose} />
      <View style={styles.menuSheet}>
        <View style={styles.menuHandle} />
        <Text style={styles.menuTitle}>{t('homeMenu.title', 'Menu')}</Text>
        <Text style={styles.menuSubtitle}>{t('homeMenu.subtitle', 'Select an action')}</Text>

        <TouchableOpacity style={styles.menuActionPrimary} onPress={onSwitchAccount}>
          <Icon name="account-switch" size={18} color="#ffffff" />
          <Text style={styles.menuActionPrimaryText}>{t('homeMenu.switchAccount', 'Switch account')}</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.menuActionSecondary} onPress={hasActiveOrder ? onCancelTripPress : onClose}>
          <Text style={styles.menuActionSecondaryText}>
            {hasActiveOrder ? t('homeMenu.cancelTrip', 'Cancel trip') : t('homeMenu.close', 'Close')}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
});
