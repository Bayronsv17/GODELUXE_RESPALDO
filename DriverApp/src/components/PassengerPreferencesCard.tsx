import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import MaterialCommunityIcon from 'react-native-vector-icons/MaterialCommunityIcons';
import Icon from 'react-native-vector-icons/Ionicons';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PassengerPreference } from '../types';

type PreferenceConfig = {
  icon: string;
  labelKey: string;
};

const PREFERENCE_CONFIG: Partial<Record<PassengerPreference, PreferenceConfig>> = {
  quiet_ride: { icon: 'volume-off', labelKey: 'preferences.quietRide' },
  needs_assistance: { icon: 'wheelchair-accessibility', labelKey: 'preferences.needsAssistance' },
  cold_ac: { icon: 'snowflake', labelKey: 'preferences.coldAc' },
  warm_ac: { icon: 'weather-sunny', labelKey: 'preferences.warmAc' },
  no_music: { icon: 'music-off', labelKey: 'preferences.noMusic' },
  pet_friendly: { icon: 'paw', labelKey: 'preferences.petFriendly' },
  luggage: { icon: 'bag-suitcase', labelKey: 'preferences.luggage' },
};

interface Props {
  preferences: PassengerPreference[];
  passengerName?: string;
  autoDismissMs?: number;
  onDismiss?: () => void;
}

export default function PassengerPreferencesCard({
  preferences,
  passengerName,
  autoDismissMs = 6000,
  onDismiss,
}: Props) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [visible, setVisible] = useState(true);
  const translateY = useRef(new Animated.Value(-24)).current;
  const opacity = useRef(new Animated.Value(0)).current;

  const validPreferences = useMemo(
    () => preferences.filter((preference) => Boolean(PREFERENCE_CONFIG[preference])),
    [preferences],
  );

  useEffect(() => {
    Animated.parallel([
      Animated.spring(translateY, {
        toValue: 0,
        useNativeDriver: true,
        damping: 16,
        stiffness: 180,
      }),
      Animated.timing(opacity, {
        toValue: 1,
        duration: 180,
        useNativeDriver: true,
      }),
    ]).start();

    const timer = setTimeout(() => {
      setVisible(false);
      onDismiss?.();
    }, autoDismissMs);
    return () => clearTimeout(timer);
  }, [autoDismissMs, onDismiss, opacity, translateY]);

  const handleDismiss = () => {
    setVisible(false);
    onDismiss?.();
  };

  if (!visible || validPreferences.length === 0) return null;

  return (
    <Animated.View
      style={[
        styles.container,
        { top: Math.max(insets.top + 76, 96) },
        {
          opacity,
          transform: [{ translateY }],
        },
      ]}
      pointerEvents="box-none"
    >
      <View style={styles.card}>
        <View style={styles.header}>
          <Text style={styles.title} numberOfLines={2} ellipsizeMode="tail">
            {passengerName ? t('preferences.titleWithName', { name: passengerName }) : t('preferences.title', 'Passenger preferences')}
          </Text>
          <TouchableOpacity
            style={styles.closeButton}
            onPress={handleDismiss}
            accessibilityRole="button"
            accessibilityLabel={t('preferences.closeLabel', 'Close passenger preferences')}
          >
            <Icon name="close" size={20} color="#8E8E93" />
          </TouchableOpacity>
        </View>

        <View style={styles.chips}>
          {validPreferences.map((preference) => {
            const config = PREFERENCE_CONFIG[preference];
            if (!config) return null;

            return (
              <View key={preference} style={styles.chip}>
                <MaterialCommunityIcon name={config.icon} size={16} color="#4F46E5" />
                <Text style={styles.chipText}>{t(config.labelKey)}</Text>
              </View>
            );
          })}
        </View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: 20,
    right: 20,
    zIndex: 30,
  },
  card: {
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 16,
    paddingVertical: 14,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.18,
    shadowRadius: 18,
    elevation: 8,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  title: {
    flex: 1,
    minWidth: 0,
    color: '#1C1C1E',
    fontSize: 15,
    fontWeight: '800',
  },
  closeButton: {
    width: 30,
    height: 30,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 12,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#E0E7FF',
    backgroundColor: '#F8FAFF',
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  chipText: {
    color: '#4F46E5',
    fontSize: 13,
    fontWeight: '700',
  },
});
