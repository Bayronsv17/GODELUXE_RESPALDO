import React, { useEffect, useMemo, useRef } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Animated, Easing, Vibration } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { useTranslation } from 'react-i18next';
import { Order } from '../types';

interface Props {
  order: Order;
  distanceKm?: number;
  durationMin?: number;
  fareTotal?: number;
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
  const countdownAnim = useRef(new Animated.Value(1)).current; useEffect(() => {
    // 0. VIBRACIÓN NATIVA PARA SIMULAR PUSH (Hacer ruido/vibrar)
    Vibration.vibrate([0, 500, 200, 500, 200, 1000]); // Patrón de vibración largo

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

    // 3. 10s countdown bar
    Animated.timing(countdownAnim, {
      toValue: 0,
      duration: 10000,
      easing: Easing.linear,
      useNativeDriver: false,
    }).start();
  }, [slideAnim, glowAnim, countdownAnim]);

  const progressWidth = countdownAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0%', '100%']
  });

  const etaMin = useMemo(() => {
    if (typeof durationMin !== 'number') return '--';
    return Math.max(1, Math.round(durationMin)).toString();
  }, [durationMin]);

  const riderLabel = useMemo(() => {
    if (driverName) return driverName;
    if (order.passengerUsername) return order.passengerUsername;
    return t('popup.riderFallback', 'New passenger');
  }, [driverName, order.passengerUsername, t]);

  const borderColor = glowAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['rgba(28, 28, 30, 0.2)', 'rgba(28, 28, 30, 1.0)'],
  });

  return (
    <Animated.View
      style={[styles.container, { transform: [{ translateY: slideAnim }], borderColor }]}
      accessible={true}
      accessibilityRole="alert"
      accessibilityViewIsModal={true}
      accessibilityLabel={t('popup.availableTripLabel', { rider: riderLabel, fare: formatMoney(fareTotal), distance: formatNumber(distanceKm), eta: etaMin })}
    >

      {/* HEADER: Tipo de viaje y Usuario */}
      <View style={styles.headerRow}>
        <View style={styles.typeBadge}>
          <Icon name="star-four-points" size={14} color="#1C1C1E" />
          <Text style={styles.typeText}>{order.type || t('popup.deluxeTrip', 'DELUXE TRIP')}</Text>
        </View>
        <Text style={styles.riderName} numberOfLines={1}>{riderLabel}</Text>
      </View>

      {/* INFO DEL VIAJE TIPO LISTA (Origen / Destino y Tiempos) */}
      <View style={styles.tripInfoWrap}>
        <View style={styles.infoRow}>
          <View style={[styles.dotWrapper, { backgroundColor: 'rgba(28, 28, 30, 0.1)' }]}>
            <Icon name="arrow-up" size={12} color="#1C1C1E" />
          </View>
          <Text style={styles.infoText} numberOfLines={2}>
            <Text style={styles.infoBold}>({etaMin} min • {formatNumber(distanceKm)} km) </Text>
            {t('popup.pickupLabel', 'Pickup')}
          </Text>
        </View>

        <View style={styles.routeLine} />

        <View style={styles.infoRow}>
          <View style={[styles.dotWrapper, { backgroundColor: 'rgba(28, 28, 30, 1)' }]}>
            <Icon name="arrow-down" size={12} color="#FFFFFF" />
          </View>
          <Text style={styles.infoText} numberOfLines={2}>
            <Text style={styles.infoBold}>({order.distance ? formatNumber(order.distance) + ' km' : t('popup.destinationFallback', 'Destination')}) </Text>
            {t('popup.dropoffPoint', 'Drop-off point')}
          </Text>
        </View>
      </View>

      {/* ACTIONS */}
      <View style={styles.actionsRow}>
        <TouchableOpacity
          style={styles.declineBtn}
          onPress={onDecline}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={t('popup.declineLabel', 'Decline trip')}
          accessibilityHint={t('popup.declineHint', 'Dismiss this request and wait for the next available trip')}
        >
          <Icon name="close" size={26} color="#A0A0A0" accessible={false} />
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.acceptBtn}
          onPress={onAccept}
          activeOpacity={0.9}
          accessibilityRole="button"
          accessibilityLabel={t('popup.acceptLabel', { fare: formatMoney(fareTotal) })}
          accessibilityHint={t('popup.acceptHint', 'Accept the trip and start navigation to the passenger')}
        >
          <Animated.View style={[styles.acceptProgress, { width: progressWidth }]} accessible={false} />
          <Text style={styles.acceptBtnText} accessible={false}>{t('popup.accept', { fare: formatMoney(fareTotal) })}</Text>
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
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 20,
    borderWidth: 1.5,
    // Sombra premium exterior
    shadowColor: '#000000',
    shadowOpacity: 0.15,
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
    backgroundColor: 'rgba(28, 28, 30, 0.08)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    gap: 6,
  },
  typeText: {
    color: '#1C1C1E',
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  riderName: {
    color: '#1C1C1E',
    fontSize: 15,
    fontWeight: '600',
    maxWidth: '50%',
    textAlign: 'right',
  },
  tripInfoWrap: {
    marginBottom: 24,
    paddingHorizontal: 4,
    backgroundColor: '#F9F9F9',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E5E5EA',
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  dotWrapper: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
    marginTop: 2,
  },
  infoText: {
    flex: 1,
    color: '#636366',
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '500',
  },
  infoBold: {
    color: '#1C1C1E',
    fontWeight: '800',
  },
  routeLine: {
    width: 2,
    height: 18,
    backgroundColor: '#E5E5EA',
    marginLeft: 10,
    marginVertical: 4,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 12,
  },
  declineBtn: {
    width: 64,
    height: 64,
    borderRadius: 16,
    backgroundColor: '#F9F9F9',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#E5E5EA',
  },
  acceptBtn: {
    flex: 1,
    height: 64,
    borderRadius: 16,
    backgroundColor: '#404040', // Faded background for depleted area
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    // Sombra del boton
    shadowColor: '#1C1C1E',
    shadowOpacity: 0.25,
    shadowOffset: { width: 0, height: 6 },
    shadowRadius: 12,
    elevation: 8,
    overflow: 'hidden',
  },
  acceptProgress: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#1C1C1E',
  },
  acceptBtnText: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: 0.5,
    zIndex: 1, // Stay on top of progress
  },
});

export default NewOrderPopup;
