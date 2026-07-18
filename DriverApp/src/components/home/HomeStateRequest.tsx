import React, { useState, useEffect, useRef } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Animated, Easing, ActivityIndicator, ScrollView, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { T } from '../../theme/typography';
import { C } from '../../theme/colors';
import Icon from 'react-native-vector-icons/Ionicons';
import { useTranslation } from 'react-i18next';
import { Order } from '../../types';
import { normalizeServiceType } from '../../constants/driverConstants';
import { formatDistanceMeters } from '../../utils/distanceUtils';

interface Props {
  order: Order;
  pickupDistanceMeters: number | null;
  pickupEtaMinutes: number | null;
  tripDistanceMeters: number | null;
  tripEtaMinutes: number | null;
  totalDistanceMeters: number | null;
  totalEtaMinutes: number | null;
  onAccept: () => Promise<void> | void;
  onDecline: () => void;
}

export const HomeStateRequest: React.FC<Props> = React.memo(({
  order,
  pickupDistanceMeters,
  pickupEtaMinutes,
  tripDistanceMeters,
  tripEtaMinutes,
  totalDistanceMeters,
  totalEtaMinutes,
  onAccept,
  onDecline,
}) => {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { height, width } = useWindowDimensions();
  const isNarrowScreen = width < 360;
  const isCompactHeight = height < 680;
  const cardMaxHeight = Math.max(320, height - insets.top - insets.bottom - 64);
  const progressAnim = useRef(new Animated.Value(1)).current;
  const cardTranslateY = useRef(new Animated.Value(400)).current;
  const onDeclineRef = useRef(onDecline);
  onDeclineRef.current = onDecline;

  const [isAccepting, setIsAccepting] = useState(false);
  const formatRouteMetric = (distanceMeters: number | null, etaMinutes: number | null) => {
    if (distanceMeters == null) {
      return t('request.routeUpdating', 'Route updating...');
    }

    const distance = formatDistanceMeters(distanceMeters);
    if (etaMinutes == null) return distance;
    return `${Math.max(0, Math.round(etaMinutes))} min (${distance})`;
  };

  const totalRouteMetric = totalDistanceMeters == null
    ? t('request.routeUpdating', 'Route updating...')
    : `${formatRouteMetric(totalDistanceMeters, totalEtaMinutes)} ${t('request.total', 'total')}`;
  const pickupRouteMetric = formatRouteMetric(pickupDistanceMeters, pickupEtaMinutes);
  const tripRouteMetric = formatRouteMetric(tripDistanceMeters, tripEtaMinutes);

  const handleAcceptPress = async () => {
    if (isAccepting) return;
    setIsAccepting(true);
    try {
      await onAccept();
    } catch {
      // The parent flow surfaces acceptance failures; always restore the button.
    } finally {
      setIsAccepting(false);
    }
  };

  useEffect(() => {
    // Animación de entrada premium del card (Slide Up)
    Animated.spring(cardTranslateY, {
      toValue: 0,
      tension: 180,
      friction: 20,
      useNativeDriver: false,
    }).start();

    // Aseguramos que la barra de tiempo empiece desde 100%
    progressAnim.setValue(1);
    
    // Animación lineal de 30 segundos para el timeout
    const anim = Animated.timing(progressAnim, {
      toValue: 0,
      duration: 30000,
      easing: Easing.linear,
      useNativeDriver: false,
    });

    anim.start(({ finished }) => {
      if (finished) {
        onDeclineRef.current(); // Rechazo automático al terminar el tiempo
      }
    });

    return () => anim.stop();
  }, [progressAnim, cardTranslateY]);

  return (
    <Animated.View
      style={[
        styles.bottomCard,
        { paddingBottom: Math.max(insets.bottom, 20) },
        { maxHeight: cardMaxHeight },
        isNarrowScreen && styles.bottomCardNarrow,
        isCompactHeight && styles.bottomCardCompact,
        { transform: [{ translateY: cardTranslateY }] },
      ]}
      pointerEvents="box-none"
    >
      <ScrollView
        testID="request-card-scroll"
        style={styles.scrollArea}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        bounces={false}
      >

        {/* ── Encabezado: badge + precio ── */}
        <View style={styles.header}>
          <View>
            <View style={styles.rideTypeBadge}>
              <Text style={styles.rideTypeText}>{(normalizeServiceType(order.type) ?? order.type ?? 'Go Taxi').toUpperCase()}</Text>
            </View>
            <Text style={styles.agreedText}>{t('request.estimatedEarnings', 'Estimated earnings')}</Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text
              style={[T.h1, styles.price]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.76}
            >
              ${(order.fareTotal || 0).toFixed(2)}
            </Text>
          </View>
        </View>

        {/* ── Resumen del viaje ── */}
        <View style={styles.summaryRow}>
          <Icon name="time-outline" size={18} color={C.textPrimary} />
          <Text style={styles.summaryText} numberOfLines={2}>
            {totalRouteMetric}
          </Text>
        </View>

        {/* ── Direcciones origen/destino (Estilo Uber Premium) ── */}
        <View style={styles.addressesContainer}>
          <View style={styles.addressRow}>
            <View style={styles.dotLineCol}>
              <View style={[styles.dot, { backgroundColor: C.success }]} />
              <View style={styles.verticalLine} />
            </View>
            <View style={styles.addressTextCol}>
              <Text style={styles.legMetricsText} numberOfLines={1}>
                {pickupRouteMetric} {t('request.toPickup', 'to pickup')}
              </Text>
              <Text style={styles.addressText} numberOfLines={1}>
                {order.originAddress || t('request.pickupPoint', 'Pickup point')}
              </Text>
            </View>
          </View>
          <View style={styles.addressRow}>
            <View style={styles.dotLineCol}>
              <View style={[styles.dot, { backgroundColor: C.textPrimary }]} />
            </View>
            <View style={styles.addressTextCol}>
              <Text style={styles.legMetricsText} numberOfLines={1}>
                {tripRouteMetric} {t('request.onTrip', 'trip')}
              </Text>
              <Text style={styles.addressText} numberOfLines={1}>
                {order.destAddress || t('request.destinationPoint', 'Destination point')}
              </Text>
            </View>
          </View>
        </View>

        {/* ── Botones de Acción ── */}
        <View testID="request-actions" style={[styles.actions, isNarrowScreen && styles.actionsNarrow]}>
          <TouchableOpacity
            style={[styles.declineButton, isNarrowScreen && styles.fullWidthActionButton, isAccepting && { opacity: 0.5 }]}
            onPress={onDecline} 
            activeOpacity={0.7}
            disabled={isAccepting}
          >
            <Text style={styles.declineText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82}>{t('request.decline', 'DECLINE')}</Text>
          </TouchableOpacity>
          
          <TouchableOpacity
            style={[styles.acceptButton, isNarrowScreen && styles.fullWidthActionButton, isAccepting && { opacity: 0.8 }]}
            onPress={handleAcceptPress} 
            activeOpacity={0.9}
            disabled={isAccepting}
          >
            {/* Capa de Progreso (Color B) que se encoge sobre el Fondo (Color A) */}
            {!isAccepting && (
              <Animated.View 
                style={[
                  StyleSheet.absoluteFill,
                  {
                    backgroundColor: '#1C1C1E', // Color B (Negro principal)
                    width: progressAnim.interpolate({
                      inputRange: [0, 1],
                      outputRange: ['0%', '100%']
                    }),
                    zIndex: 1,
                  }
                ]} 
              />
            )}
            {isAccepting ? (
              <ActivityIndicator color="white" style={{ zIndex: 2 }} />
            ) : (
              <Text style={styles.acceptText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82}>{t('request.accept', 'ACCEPT')}</Text>
            )}
          </TouchableOpacity>
        </View>

      </ScrollView>
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  bottomCard: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    paddingHorizontal: 24,
    paddingTop: 24,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -8 },
    shadowOpacity: 0.18,
    shadowRadius: 24,
    elevation: 30,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
    zIndex: 100,
  },
  bottomCardNarrow: {
    paddingHorizontal: 18,
  },
  bottomCardCompact: {
    paddingTop: 16,
  },
  scrollArea: {
    width: '100%',
  },
  content: {
    width: '100%',
  },

  // Header
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  rideTypeBadge: {
    backgroundColor: C.goldMuted,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    alignSelf: 'flex-start',
  },
  rideTypeText: { color: C.gold, fontWeight: '800', fontSize: 12, letterSpacing: 0.5 },
  agreedText: { color: C.textSecond, fontSize: 13, marginTop: 6, fontWeight: '600' },
  price: { color: C.textPrimary, fontSize: 36, fontWeight: '900', letterSpacing: -0.5 },
  multiplierText: { color: C.gold, fontSize: 12, fontWeight: '700', marginTop: 2 },

  // Summary
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 16,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: '#f1f5f9',
  },
  summaryText: {
    flex: 1,
    minWidth: 0,
    fontSize: 14,
    color: C.textPrimary,
    fontWeight: '700',
    marginLeft: 8,
  },

  // Addresses
  addressesContainer: {
    marginBottom: 24,
    paddingLeft: 4,
  },
  addressRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  dotLineCol: {
    alignItems: 'center',
    width: 20,
    marginTop: 4,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  verticalLine: {
    width: 2,
    height: 36,
    backgroundColor: '#cbd5e1',
    marginVertical: 4,
  },
  addressTextCol: {
    flex: 1,
    paddingBottom: 12,
    paddingLeft: 12,
  },
  legMetricsText: {
    fontSize: 12,
    color: '#64748b',
    fontWeight: '600',
    marginBottom: 3,
    flexShrink: 1,
  },
  addressText: {
    fontSize: 15,
    color: C.textPrimary,
    fontWeight: '700',
  },

  // Buttons
  actions: {
    flexDirection: 'row',
    gap: 16,
    marginTop: 4,
  },
  actionsNarrow: {
    flexDirection: 'column',
    gap: 10,
  },
  fullWidthActionButton: {
    width: '100%',
    flex: 0,
  },
  declineButton: {
    flex: 1,
    minWidth: 0,
    height: 56,
    borderRadius: 16,
    backgroundColor: '#f1f5f9',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  acceptButton: {
    flex: 2,
    minWidth: 0,
    height: 56,
    borderRadius: 16,
    backgroundColor: '#e2e8f0', // Fondo gris de fondo
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
    position: 'relative',
    shadowColor: '#1C1C1E',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 12,
    elevation: 8,
  },
  declineText: { color: '#64748b', fontWeight: '800', fontSize: 15, letterSpacing: 0.5 },
  acceptText: { 
    color: '#FFFFFF', 
    fontWeight: '800', 
    fontSize: 16,
    letterSpacing: 0.8,
    zIndex: 2, 
    textAlign: 'center',
  },
});
