import React, { useEffect, useMemo, useRef } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Animated, Easing } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { useTranslation } from 'react-i18next';
import { Order } from '../types';

interface Props {
  order: Order;
  distanceKm?: number;
  durationMin?: number;
  fareTotal?: number;
  fareBase?: number;
  fareDistance?: number;
  tipAmount?: number;
  driverName?: string;
  googleMapsApiKey?: string;
  originLocation?: { latitude: number; longitude: number } | null;
  pickupLocation?: { latitude: number; longitude: number } | null;
  onAccept: () => void;
  onDecline: () => void;
}

const formatNumber = (value?: number) =>
  typeof value === 'number' ? value.toFixed(1) : '--';

const formatMoney = (value?: number) =>
  typeof value === 'number' ? `$${value.toFixed(2)}` : '$--';

export function NewOrderPopup({
  order,
  distanceKm,
  durationMin,
  fareTotal,
  driverName,
  onAccept,
  onDecline,
}: Props) {
  const { t } = useTranslation();

  // Animations
  const slideAnim = useRef(new Animated.Value(300)).current; // Starts below screen
  const glowAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    // 1. Bounce in from bottom
    Animated.spring(slideAnim, {
      toValue: 0,
      friction: 6,
      tension: 40,
      useNativeDriver: false, // Fix: mixed native and JS driver on same component
    }).start();

    // 2. Loop a glowing pulse for the border
    Animated.loop(
      Animated.sequence([
        Animated.timing(glowAnim, {
          toValue: 1,
          duration: 1000,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: false, // Border color doesn't support native driver easily
        }),
        Animated.timing(glowAnim, {
          toValue: 0,
          duration: 1000,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: false,
        }),
      ])
    ).start();
  }, [slideAnim, glowAnim]);

  const etaMin = useMemo(() => {
    if (typeof durationMin !== 'number') return '--';
    return Math.max(1, Math.round(durationMin)).toString();
  }, [durationMin]);

  const riderLabel = useMemo(() => {
    if (driverName) return driverName;
    if (order.passengerUsername) return order.passengerUsername;
    return 'Nuevo Pasajero';
  }, [driverName, order.passengerUsername]);

  const borderColor = glowAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['rgba(245, 197, 24, 0.2)', 'rgba(245, 197, 24, 1.0)'],
  });

  return (
    <Animated.View style={[styles.container, { transform: [{ translateY: slideAnim }], borderColor }]}>

      {/* HEADER: Tipo de viaje y Usuario */}
      <View style={styles.headerRow}>
        <View style={styles.typeBadge}>
          <Icon name="star-four-points" size={14} color="#F5C518" />
          <Text style={styles.typeText}>{order.type || 'VIAJE DELUXE'}</Text>
        </View>
        <Text style={styles.riderName} numberOfLines={1}>{riderLabel}</Text>
      </View>

      {/* BODY: Información Gigante (Tiempo y Distancia) */}
      <View style={styles.bodyWrap}>
        <View style={styles.metricBlock}>
          <Text style={styles.metricValue}>{etaMin}</Text>
          <Text style={styles.metricLabel}>MIN</Text>
        </View>

        <View style={styles.divider} />

        <View style={styles.metricBlock}>
          <Text style={styles.metricValue}>{formatNumber(distanceKm)}</Text>
          <Text style={styles.metricLabel}>KM</Text>
        </View>
      </View>

      {/* GANANCIA EST. */}
      <View style={styles.earningsWrap}>
        <Text style={styles.earningsLabel}>Ganancia Estimada</Text>
        <Text style={styles.earningsValue}>{formatMoney(fareTotal)}</Text>
      </View>

      {/* ACTIONS */}
      <View style={styles.actionsRow}>
        <TouchableOpacity style={styles.declineBtn} onPress={onDecline} activeOpacity={0.7}>
          <Icon name="close" size={26} color="#A0A0A0" />
        </TouchableOpacity>

        <TouchableOpacity style={styles.acceptBtn} onPress={onAccept} activeOpacity={0.8}>
          <Text style={styles.acceptBtnText}>Aceptar Viaje</Text>
          <Icon name="chevron-double-right" size={24} color="#000000" />
        </TouchableOpacity>
      </View>

    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    bottom: 30, // Separado del borde inferior
    left: 16,
    right: 16,
    backgroundColor: '#0A0A0A',
    borderRadius: 24,
    padding: 20,
    borderWidth: 1.5,
    // Sombra premium exterior
    shadowColor: '#000000',
    shadowOpacity: 0.9,
    shadowOffset: { width: 0, height: 12 },
    shadowRadius: 24,
    elevation: 20,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 26,
  },
  typeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(245, 197, 24, 0.12)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    gap: 6,
  },
  typeText: {
    color: '#F5C518',
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  riderName: {
    color: '#E0E0E0',
    fontSize: 15,
    fontWeight: '600',
    maxWidth: '50%',
    textAlign: 'right',
  },
  bodyWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 24,
  },
  metricBlock: {
    flex: 1,
    alignItems: 'center',
  },
  metricValue: {
    color: '#FFFFFF',
    fontSize: 54,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    letterSpacing: -1,
  },
  metricLabel: {
    color: '#8A8A8A',
    fontSize: 15,
    fontWeight: '800',
    marginTop: -2,
    letterSpacing: 1.5,
  },
  divider: {
    width: 2,
    height: 60,
    backgroundColor: '#333333',
    marginHorizontal: 16,
    borderRadius: 1,
  },
  earningsWrap: {
    alignItems: 'center',
    backgroundColor: '#161616',
    borderRadius: 14,
    paddingVertical: 14,
    marginBottom: 24,
    borderWidth: 1,
    borderColor: '#262626',
  },
  earningsLabel: {
    color: '#A0A0A0',
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: 4,
  },
  earningsValue: {
    color: '#F5C518', // Dinero en dorado para dar sentido de premio/recompensa
    fontSize: 26,
    fontWeight: '800',
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 12,
  },
  declineBtn: {
    width: 64,
    height: 64,
    borderRadius: 16,
    backgroundColor: '#161616',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#333333',
  },
  acceptBtn: {
    flex: 1,
    height: 64,
    borderRadius: 16,
    backgroundColor: '#F5C518',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    // Sombra del boton dorado
    shadowColor: '#F5C518',
    shadowOpacity: 0.25,
    shadowOffset: { width: 0, height: 6 },
    shadowRadius: 12,
    elevation: 8,
  },
  acceptBtnText: {
    color: '#0A0A0A',
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
});

export default NewOrderPopup;
