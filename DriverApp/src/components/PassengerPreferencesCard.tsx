/**
 * PassengerPreferencesCard.tsx
 *
 * Tarjeta flotante animada que aparece al aceptar un viaje y muestra
 * las preferencias del pasajero (viaje callado, clima frío, requiere ayuda, etc.)
 *
 * Se auto-descarta después de 6 segundos. El conductor puede cerrarlo manualmente.
 */

import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Easing,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';

// ── Tipos ─────────────────────────────────────────────────────────────────────

export type PassengerPreference =
  | 'quiet_ride'
  | 'needs_assistance'
  | 'cold_ac'
  | 'warm_ac'
  | 'no_music'
  | 'pet_friendly'
  | 'luggage';

export interface PassengerPreferencesCardProps {
  preferences: PassengerPreference[];
  passengerName?: string;
  autoDismissMs?: number; // default 6000
  onDismiss: () => void;
}

// ── Configuración visual por preferencia ──────────────────────────────────────

const PREFERENCE_CONFIG: Record<
  PassengerPreference,
  { icon: string; label: string; color: string }
> = {
  quiet_ride:       { icon: 'volume-off',         label: 'Viaje callado',        color: '#6366f1' },
  needs_assistance: { icon: 'wheelchair-accessibility', label: 'Requiere ayuda', color: '#f59e0b' },
  cold_ac:          { icon: 'snowflake',           label: 'Clima frío',           color: '#38bdf8' },
  warm_ac:          { icon: 'weather-sunny',       label: 'Clima cálido',         color: '#fb923c' },
  no_music:         { icon: 'music-off',           label: 'Sin música',           color: '#a78bfa' },
  pet_friendly:     { icon: 'paw',                 label: 'Viaja con mascota',    color: '#34d399' },
  luggage:          { icon: 'bag-suitcase',        label: 'Equipaje',             color: '#94a3b8' },
};

// ── Componente ────────────────────────────────────────────────────────────────

export default function PassengerPreferencesCard({
  preferences,
  passengerName,
  autoDismissMs = 6000,
  onDismiss,
}: PassengerPreferencesCardProps) {
  const slideAnim = useRef(new Animated.Value(60)).current; // Inicia abajo
  const opacityAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    // Entrada: deslizar desde abajo hacia arriba
    Animated.parallel([
      Animated.spring(slideAnim, {
        toValue: 0,
        useNativeDriver: false,
        tension: 60,
        friction: 10,
      }),
      Animated.timing(opacityAnim, {
        toValue: 1,
        duration: 220,
        useNativeDriver: false,
      }),
    ]).start();

    // Auto-dismiss
    const timer = setTimeout(() => dismiss(), autoDismissMs);
    return () => clearTimeout(timer);
  }, []);

  const dismiss = () => {
    Animated.parallel([
      Animated.timing(slideAnim, {
        toValue: 60, // Regresa hacia abajo
        duration: 200,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: false,
      }),
      Animated.timing(opacityAnim, {
        toValue: 0,
        duration: 180,
        useNativeDriver: false,
      }),
    ]).start(() => onDismiss());
  };

  // Filtrar solo preferencias conocidas
  const validPrefs = preferences.filter(p => PREFERENCE_CONFIG[p]);

  if (validPrefs.length === 0) return null;

  return (
    <Animated.View
      style={[
        styles.card,
        {
          opacity: opacityAnim,
          transform: [{ translateY: slideAnim }],
        },
      ]}
    >
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <Icon name="account-star" size={16} color="#1C1C1E" />
          <Text style={styles.headerTitle}>
            {passengerName ? `Preferencias de ${passengerName}` : 'Preferencias del pasajero'}
          </Text>
        </View>
        <TouchableOpacity onPress={dismiss} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Icon name="close" size={16} color="#8E8E93" />
        </TouchableOpacity>
      </View>

      {/* Chips de preferencias */}
      <View style={styles.chipsRow}>
        {validPrefs.map(pref => {
          const config = PREFERENCE_CONFIG[pref];
          return (
            <View key={pref} style={[styles.chip, { borderColor: config.color + '55' }]}>
              <Icon name={config.icon} size={14} color={config.color} />
              <Text style={[styles.chipLabel, { color: config.color }]}>{config.label}</Text>
            </View>
          );
        })}
      </View>
    </Animated.View>
  );
}

// ── Estilos ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  card: {
    position: 'absolute',
    bottom: 270, // Posicionado justo arriba de la tarjeta del pasajero
    left: 16,
    right: 16,
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#E5E5EA',
    padding: 14,
    shadowColor: '#000',
    shadowOpacity: 0.1,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 4 },
    elevation: 10,
    zIndex: 999,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  headerTitle: {
    color: '#1C1C1E',
    fontSize: 13,
    fontWeight: '700',
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#F9F9F9',
    borderWidth: 1,
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  chipLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
});
