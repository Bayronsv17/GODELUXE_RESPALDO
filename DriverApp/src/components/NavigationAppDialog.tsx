import React, { useState, useEffect, useRef } from 'react';
import {
  Alert,
  NativeModules,
  Linking,
  Modal,
  Platform,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { AppButton } from './ui/AppButton';

export function NavigationAppDialog({
  destination,
  onDismiss,
}: {
  destination: { latitude: number; longitude: number } | null;
  onDismiss: () => void;
}) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [failed, setFailed] = useState(false);
  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;
  const openedRef = useRef<typeof destination>(null);
  useEffect(() => {
    if (!destination) {
      openedRef.current = null;
      return;
    }
    if (Platform.OS !== 'android' || openedRef.current === destination) return;
    openedRef.current = destination;
    const openChooser = async () => {
      try {
        await NativeModules.NavigationChooser.open(
          destination.latitude,
          destination.longitude,
          t('trip.chooseNavigationApp'),
        );
      } catch (error) {
        const code = (error as { code?: string }).code;
        Alert.alert(
          t('trip.chooseNavigationApp'),
          code === 'NO_NAVIGATION_APP'
            ? t(
                'trip.noNavigationApp',
                'Instala una aplicación de mapas o GPS para abrir este destino.',
              )
            : t('trip.navigationOpenError'),
        );
      } finally {
        dismissRef.current();
      }
    };
    void openChooser();
  }, [destination, t]);
  const open = async (app: 'google' | 'waze' | 'apple') => {
    if (!destination) return;
    const coordinates = `${destination.latitude},${destination.longitude}`;
    const url =
      app === 'waze'
        ? `https://waze.com/ul?ll=${coordinates}&navigate=yes`
        : app === 'apple'
        ? `https://maps.apple.com/?daddr=${coordinates}&dirflg=d`
        : `https://www.google.com/maps/dir/?api=1&destination=${coordinates}&travelmode=driving`;
    setFailed(false);
    try {
      await Linking.openURL(url);
      onDismiss();
    } catch {
      setFailed(true);
    }
  };
  if (Platform.OS === 'android') return null;
  return (
    <Modal
      visible={Boolean(destination)}
      transparent
      animationType="fade"
      onRequestClose={onDismiss}
    >
      <View style={[styles.backdrop, { paddingBottom: insets.bottom + 24 }]}>
        <View style={styles.card} accessibilityViewIsModal>
          <Text style={styles.title}>{t('trip.chooseNavigationApp')}</Text>
          <AppButton title="Google Maps" onPress={() => void open('google')} />
          <AppButton
            title="Waze"
            variant="secondary"
            onPress={() => void open('waze')}
          />
          {Platform.OS === 'ios' && (
            <AppButton
              title="Apple Maps"
              variant="secondary"
              onPress={() => void open('apple')}
            />
          )}
          {failed && (
            <Text accessibilityLiveRegion="polite">
              {t('trip.navigationOpenError')}
            </Text>
          )}
          <AppButton
            title={t('app.cancel')}
            variant="ghost"
            onPress={onDismiss}
          />
        </View>
      </View>
    </Modal>
  );
}
const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    padding: 24,
    backgroundColor: 'rgba(28,27,31,0.56)',
  },
  card: {
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    padding: 24,
    gap: 14,
    maxWidth: 440,
    width: '100%',
    alignSelf: 'center',
  },
  title: { fontSize: 20, fontWeight: '700', color: '#1C1C1E' },
});
