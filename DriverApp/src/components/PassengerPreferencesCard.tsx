import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import MaterialCommunityIcon from 'react-native-vector-icons/MaterialCommunityIcons';
import Icon from 'react-native-vector-icons/Ionicons';
import { PassengerPreference } from '../types';

type PreferenceConfig = {
  icon: string;
  label: string;
};

const PREFERENCE_CONFIG: Partial<Record<PassengerPreference, PreferenceConfig>> = {
  quiet_ride: { icon: 'volume-off', label: 'Viaje callado' },
  needs_assistance: { icon: 'wheelchair-accessibility', label: 'Requiere ayuda' },
  cold_ac: { icon: 'snowflake', label: 'Clima frio' },
  warm_ac: { icon: 'weather-sunny', label: 'Clima calido' },
  no_music: { icon: 'music-off', label: 'Sin musica' },
  pet_friendly: { icon: 'paw', label: 'Viaja con mascota' },
  luggage: { icon: 'bag-suitcase', label: 'Equipaje' },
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
        {
          opacity,
          transform: [{ translateY }],
        },
      ]}
      pointerEvents="box-none"
    >
      <View style={styles.card}>
        <View style={styles.header}>
          <Text style={styles.title}>
            {passengerName ? `Preferencias de ${passengerName}` : 'Preferencias del pasajero'}
          </Text>
          <TouchableOpacity
            style={styles.closeButton}
            onPress={handleDismiss}
            accessibilityRole="button"
            accessibilityLabel="Cerrar preferencias del pasajero"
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
                <Text style={styles.chipText}>{config.label}</Text>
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
    top: 96,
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
    color: '#1C1C1E',
    fontSize: 15,
    fontWeight: '800',
  },
  closeButton: {
    width: 30,
    height: 30,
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
