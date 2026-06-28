/**
 * OfflineBanner.tsx — US-71
 * Banner animado que aparece en la parte superior cuando el dispositivo
 * pierde la conexión a internet. Se esconde automáticamente al reconectarse.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { useTranslation } from 'react-i18next';

const BANNER_HEIGHT = 38;

export function OfflineBanner() {
  const { t } = useTranslation();
  const [isOffline, setIsOffline] = useState(false);
  const [wasOffline, setWasOffline] = useState(false); // para mostrar "Reconectado"
  const slideAnim = useRef(new Animated.Value(-BANNER_HEIGHT)).current;
  const reconnectedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state) => {
      const offline = !state.isConnected || !state.isInternetReachable;
      setIsOffline(offline);

      if (!offline && wasOffline) {
        // Mostrar brevemente "Reconectado" antes de ocultar
        setTimeout(() => setWasOffline(false), 2000);
      }

      if (offline) setWasOffline(true);
    });

    return () => {
      unsubscribe();
      if (reconnectedTimer.current) clearTimeout(reconnectedTimer.current);
    };
  }, [wasOffline]);

  // Animación al aparecer/desaparecer
  useEffect(() => {
    const shouldShow = isOffline || (wasOffline && !isOffline);
    Animated.spring(slideAnim, {
      toValue: shouldShow ? 0 : -BANNER_HEIGHT,
      useNativeDriver: false,
      tension: 80,
      friction: 12,
    }).start();
  }, [isOffline, wasOffline]);

  const isReconnected = !isOffline && wasOffline;

  return (
    <Animated.View
      style={[
        styles.banner,
        isReconnected ? styles.bannerReconnected : styles.bannerOffline,
        { transform: [{ translateY: slideAnim }] },
      ]}
      accessibilityLiveRegion="polite"
      accessibilityRole="alert"
      accessibilityLabel={isReconnected ? t('offlineBanner.restored', 'Connection restored') : t('offlineBanner.offline', 'No internet connection')}
    >
      <Icon
        name={isReconnected ? 'wifi-check' : 'wifi-off'}
        size={14}
        color="#fff"
        importantForAccessibility="no"
      />
      <Text style={styles.bannerText}>
        {isReconnected ? t('offlineBanner.restored', 'Connection restored') : t('offlineBanner.reconnecting', 'No connection - reconnecting...')}
      </Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  banner: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: BANNER_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    zIndex: 9999,
    paddingTop: 4,
  },
  bannerOffline: {
    backgroundColor: '#ef4444',
  },
  bannerReconnected: {
    backgroundColor: '#22c55e',
  },
  bannerText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
});
