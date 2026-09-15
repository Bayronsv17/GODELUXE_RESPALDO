import React from 'react';
import { Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { AppButton } from './ui/AppButton';
import { AppIcon } from './ui/AppIcon';
import { C } from '../theme/colors';

export function PaymentSetupDialog({ visible, onDismiss, onConfigure }: {
  visible: boolean;
  onDismiss: () => void;
  onConfigure: () => void;
}) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onDismiss}>
      <View style={[styles.backdrop, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]}>
        <View style={styles.card} accessibilityViewIsModal testID="payment-setup-dialog">
          <ScrollView contentContainerStyle={styles.content}>
            <AppIcon name="account-balance" size={28} color={C.textPrimary} />
            <Text style={styles.title}>{t('wallet.setupRequiredTitle')}</Text>
            <Text style={styles.message}>{t('wallet.setupRequiredMessage')}</Text>
            <AppButton testID="payment-setup-configure" title={t('wallet.setupRequiredAction')} onPress={onConfigure} />
            <AppButton testID="payment-setup-dismiss" title={t('wallet.setupLater')} variant="secondary" onPress={onDismiss} />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'center', paddingHorizontal: 24, backgroundColor: 'rgba(28,27,31,0.56)' },
  card: { backgroundColor: '#FFFFFF', borderRadius: 20, maxHeight: '100%', width: '100%', maxWidth: 440, alignSelf: 'center', overflow: 'hidden' },
  content: { padding: 24, gap: 16 },
  title: { color: C.textPrimary, fontWeight: '700', fontSize: 22 },
  message: { color: C.textSecond, fontSize: 15, lineHeight: 22 },
});
