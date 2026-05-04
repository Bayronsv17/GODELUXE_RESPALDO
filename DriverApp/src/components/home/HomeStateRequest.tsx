import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import BottomSheet, { BottomSheetView } from '@gorhom/bottom-sheet';
import { T } from '../../theme/typography';
import { C } from '../../theme/colors';
import { L } from '../../theme/layout';
import Icon from 'react-native-vector-icons/Ionicons';
import { Order } from '../../types';
import { getUserById } from '../../services/amplifyDataService';

interface Props {
  order: Order;
  distanceKm: number;
  etaMinutes: number;
  onAccept: () => void;
  onDecline: () => void;
}

const getInitials = (name: string): string => {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return name.slice(0, 2).toUpperCase();
};

export const HomeStateRequest: React.FC<Props> = ({
  order,
  distanceKm,
  etaMinutes,
  onAccept,
  onDecline,
}) => {
  const snapPoints = useMemo(() => ['52%'], []);
  const [passengerName, setPassengerName] = useState<string>('Pasajero');
  const [loadingName, setLoadingName] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const fetchName = async () => {
      if (!order.userId) { setLoadingName(false); return; }
      try {
        const user = await getUserById(order.userId);
        if (!cancelled && user?.username) {
          setPassengerName(user.username);
        }
      } catch {
        // Ignorar — mostrar fallback
      } finally {
        if (!cancelled) setLoadingName(false);
      }
    };
    fetchName();
    return () => { cancelled = true; };
  }, [order.userId]);

  const initials = useMemo(() => getInitials(passengerName), [passengerName]);

  return (
    <BottomSheet
      index={0}
      snapPoints={snapPoints}
      enablePanDownToClose={false}
      handleIndicatorStyle={styles.indicator}
      backgroundStyle={styles.bottomSheetBackground}
    >
      <BottomSheetView style={styles.content}>

        {/* ── Encabezado: badge + precio ── */}
        <View style={styles.header}>
          <View style={styles.rideTypeBadge}>
            <Text style={styles.rideTypeText}>{(order.type || 'GoDeluxe').toUpperCase()}</Text>
          </View>
          <Text style={[T.h2, styles.price]}>
            ${(order.fareTotal || 0).toFixed(2)}
          </Text>
        </View>

        {/* ── Perfil del pasajero ── */}
        <View style={styles.passengerRow}>
          <View style={styles.avatarCircle}>
            <Text style={styles.avatarInitials}>{initials}</Text>
          </View>
          <View style={styles.passengerInfo}>
            <Text style={styles.passengerName} numberOfLines={1}>
              {loadingName ? '...' : passengerName}
            </Text>
            <View style={styles.starsRow}>
              {[1, 2, 3, 4, 5].map(s => (
                <Icon key={s} name="star" size={12} color={C.gold} style={{ marginRight: 2 }} />
              ))}
              <Text style={styles.ratingText}>5.0</Text>
            </View>
          </View>
          <View style={styles.metaCol}>
            <View style={styles.metaItem}>
              <Icon name="time-outline" size={14} color={C.textSecond} />
              <Text style={styles.metaText}>{etaMinutes} min</Text>
            </View>
            <View style={styles.metaItem}>
              <Icon name="navigate-outline" size={14} color={C.textSecond} />
              <Text style={styles.metaText}>{distanceKm.toFixed(1)} km</Text>
            </View>
          </View>
        </View>

        {/* ── Ruta ── */}
        <View style={styles.locationContainer}>
          <View style={styles.locationRow}>
            <View style={[styles.dot, { backgroundColor: C.success }]} />
            <Text style={[T.body, styles.locationText]} numberOfLines={1}>
              Recogida en origen
            </Text>
          </View>
          <View style={styles.locationConnector} />
          <View style={styles.locationRow}>
            <View style={[styles.dot, { backgroundColor: C.textPrimary }]} />
            <Text style={[T.body, styles.locationText]} numberOfLines={1}>
              Destino del pasajero
            </Text>
          </View>
        </View>

        {/* ── Botones ── */}
        <View style={styles.actions}>
          <TouchableOpacity style={styles.declineButton} onPress={onDecline}>
            <Text style={[T.label, styles.declineText]}>RECHAZAR</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.acceptButton} onPress={onAccept}>
            <Text style={[T.label, styles.acceptText]}>ACEPTAR</Text>
          </TouchableOpacity>
        </View>

      </BottomSheetView>
    </BottomSheet>
  );
};

const styles = StyleSheet.create({
  indicator: { backgroundColor: C.borderMd, width: 40 },
  bottomSheetBackground: { borderRadius: 24, backgroundColor: 'white' },
  content: { padding: L.spacing.lg, flex: 1 },

  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: L.spacing.md,
  },
  rideTypeBadge: {
    backgroundColor: C.goldMuted,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 8,
  },
  rideTypeText: { color: C.gold, fontWeight: '800', fontSize: 12 },
  price: { color: C.textPrimary },

  // Passenger row
  passengerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F9F9FB',
    borderRadius: 16,
    padding: 12,
    marginBottom: L.spacing.md,
    gap: 12,
  },
  avatarCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#1C1C1E',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitials: { color: '#fff', fontSize: 18, fontWeight: '700' },
  passengerInfo: { flex: 1 },
  passengerName: { fontSize: 16, fontWeight: '700', color: '#1C1C1E', marginBottom: 4 },
  starsRow: { flexDirection: 'row', alignItems: 'center' },
  ratingText: { fontSize: 12, color: C.textSecond, marginLeft: 4 },

  metaCol: { alignItems: 'flex-end', gap: 4 },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  metaText: { fontSize: 12, color: C.textSecond, fontWeight: '600' },

  // Location
  locationContainer: { marginBottom: L.spacing.xl },
  locationRow: { flexDirection: 'row', alignItems: 'center' },
  locationConnector: {
    width: 2, height: 20,
    backgroundColor: C.border,
    marginLeft: 4, marginVertical: 2,
  },
  dot: { width: 10, height: 10, borderRadius: 5, marginRight: 12 },
  locationText: { color: C.textPrimary, flex: 1 },

  // Buttons
  actions: { flexDirection: 'row', justifyContent: 'space-between', gap: L.spacing.md },
  declineButton: {
    flex: 1, height: 56, borderRadius: 16,
    backgroundColor: C.bgSecondary,
    justifyContent: 'center', alignItems: 'center',
  },
  acceptButton: {
    flex: 2, height: 56, borderRadius: 16,
    backgroundColor: C.gold,
    justifyContent: 'center', alignItems: 'center',
    shadowColor: C.gold, shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3, shadowRadius: 8, elevation: 8,
  },
  declineText: { color: C.textSecond, fontWeight: '700' },
  acceptText: { color: C.textOnGold, fontWeight: '800' },
});
