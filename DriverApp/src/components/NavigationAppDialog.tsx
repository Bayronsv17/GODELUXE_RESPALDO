import React, { useState } from 'react';
import { Linking, Modal, Platform, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { AppButton } from './ui/AppButton';

export function NavigationAppDialog({ destination, onDismiss }: {
  destination: { latitude: number; longitude: number } | null;
  onDismiss: () => void;
}) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [failed, setFailed] = useState(false);
  const open = async (app: 'google' | 'waze' | 'apple') => {
    if (!destination) return;
    const coordinates = `${destination.latitude},${destination.longitude}`;
    const url = app === 'waze' ? `https://waze.com/ul?ll=${coordinates}&navigate=yes`
      : app === 'apple' ? `https://maps.apple.com/?daddr=${coordinates}&dirflg=d`
      : `https://www.google.com/maps/dir/?api=1&destination=${coordinates}&travelmode=driving`;
    setFailed(false);
    try { await Linking.openURL(url); onDismiss(); } catch { setFailed(true); }
  };
  return (
    <Modal visible={Boolean(destination)} transparent animationType="fade" onRequestClose={onDismiss}>
      <View style={[styles.backdrop, { paddingBottom: insets.bottom + 24 }]}>
        <View style={styles.card} accessibilityViewIsModal>
          <Text style={styles.title}>{t('trip.chooseNavigationApp')}</Text>
          <AppButton title="Google Maps" onPress={() => void open('google')} />
          <AppButton title="Waze" variant="secondary" onPress={() => void open('waze')} />
          {Platform.OS === 'ios' && <AppButton title="Apple Maps" variant="secondary" onPress={() => void open('apple')} />}
          {failed && <Text accessibilityLiveRegion="polite">{t('trip.navigationOpenError')}</Text>}
          <AppButton title={t('app.cancel')} variant="ghost" onPress={onDismiss} />
        </View>
      </View>
    </Modal>
  );
}
const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', padding: 24, backgroundColor: 'rgba(28,27,31,0.56)' },
  card: { borderRadius: 20, backgroundColor: '#FFFFFF', padding: 24, gap: 14, maxWidth: 440, width: '100%', alignSelf: 'center' },
  title: { fontSize: 20, fontWeight: '700', color: '#1C1C1E' },
});
