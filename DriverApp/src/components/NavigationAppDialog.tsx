import { AppAlert as Alert } from '../store/useAppDialogStore';
import React, { useState, useEffect, useRef } from 'react';
import {
  NativeModules,
  Linking,
  Platform,
  Text,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { AppDialog, DialogAction } from './ui/AppDialog';

export function NavigationAppDialog({
  destination,
  onDismiss,
}: {
  destination: { latitude: number; longitude: number } | null;
  onDismiss: () => void;
}) {
  const { t } = useTranslation();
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
  const actions: DialogAction[] = [
    { label: 'Google Maps', onPress: () => void open('google') },
    { label: 'Waze', onPress: () => void open('waze'), variant: 'secondary' },
    ...(Platform.OS === 'ios' ? [{ label: 'Apple Maps', onPress: () => void open('apple'), variant: 'secondary' as const }] : []),
    { label: t('app.cancel'), onPress: onDismiss, variant: 'secondary' },
  ];
  return <AppDialog visible={Boolean(destination)} title={t('trip.chooseNavigationApp')} icon="navigation"
    onDismiss={onDismiss} actions={actions}>
    {failed && <Text accessibilityLiveRegion="polite">{t('trip.navigationOpenError')}</Text>}
  </AppDialog>;
}
