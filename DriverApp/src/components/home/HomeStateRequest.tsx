import React, { useMemo, useRef } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import BottomSheet, { BottomSheetView } from '@gorhom/bottom-sheet';
import { T } from '../../theme/typography';
import { C } from '../../theme/colors';
import { L } from '../../theme/layout';
import Icon from 'react-native-vector-icons/Ionicons';
import { Order } from '../../types';

interface Props {
  order: Order;
  distanceKm: number;
  etaMinutes: number;
  onAccept: () => void;
  onDecline: () => void;
}

export const HomeStateRequest: React.FC<Props> = ({
  order,
  distanceKm,
  etaMinutes,
  onAccept,
  onDecline,
}) => {
  const snapPoints = useMemo(() => ['45%'], []);

  return (
    <BottomSheet
      index={0}
      snapPoints={snapPoints}
      enablePanDownToClose={false}
      handleIndicatorStyle={styles.indicator}
      backgroundStyle={styles.bottomSheetBackground}
    >
      <BottomSheetView style={styles.content}>
        <View style={styles.header}>
          <View style={styles.rideTypeBadge}>
            <Text style={styles.rideTypeText}>{(order.type || 'UberX').toUpperCase()}</Text>
          </View>
          <Text style={[T.h2, styles.price]}>
            ${(order.fareTotal || 0).toFixed(2)}
          </Text>
        </View>

        <View style={styles.statsRow}>
          <View style={styles.statItem}>
            <Icon name="time-outline" size={18} color={C.textSecond} />
            <Text style={[T.label, styles.statText]}>{etaMinutes} min</Text>
          </View>
          <View style={styles.divider} />
          <View style={styles.statItem}>
            <Icon name="navigate-outline" size={18} color={C.textSecond} />
            <Text style={[T.label, styles.statText]}>{distanceKm.toFixed(1)} km</Text>
          </View>
        </View>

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

        <View style={styles.actions}>
          <TouchableOpacity
            style={styles.declineButton}
            onPress={onDecline}
          >
            <Text style={[T.label, styles.declineText]}>RECHAZAR</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.acceptButton}
            onPress={onAccept}
          >
            <Text style={[T.label, styles.acceptText]}>ACEPTAR</Text>
          </TouchableOpacity>
        </View>
      </BottomSheetView>
    </BottomSheet>
  );
};

const styles = StyleSheet.create({
  indicator: {
    backgroundColor: C.borderMd,
    width: 40,
  },
  bottomSheetBackground: {
    borderRadius: 24,
    backgroundColor: 'white',
  },
  content: {
    padding: L.spacing.lg,
    flex: 1,
  },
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
  rideTypeText: {
    color: C.gold,
    fontWeight: '800',
    fontSize: 12,
  },
  price: {
    color: C.textPrimary,
  },
  statsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: C.bgSecondary,
    borderRadius: 12,
    paddingVertical: L.spacing.sm,
    marginBottom: L.spacing.lg,
  },
  statItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: L.spacing.md,
  },
  statText: {
    marginLeft: 6,
    color: C.textPrimary,
  },
  divider: {
    width: 1,
    height: 15,
    backgroundColor: C.borderMd,
  },
  locationContainer: {
    marginBottom: L.spacing.xl,
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  locationConnector: {
    width: 2,
    height: 20,
    backgroundColor: C.border,
    marginLeft: 4,
    marginVertical: 2,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginRight: 12,
  },
  locationText: {
    color: C.textPrimary,
    flex: 1,
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: L.spacing.md,
  },
  declineButton: {
    flex: 1,
    height: 56,
    borderRadius: 16,
    backgroundColor: C.bgSecondary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  acceptButton: {
    flex: 2,
    height: 56,
    borderRadius: 16,
    backgroundColor: C.gold,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: C.gold,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 8,
  },
  declineText: {
    color: C.textSecond,
    fontWeight: '700',
  },
  acceptText: {
    color: C.textOnGold,
    fontWeight: '800',
  },
});
