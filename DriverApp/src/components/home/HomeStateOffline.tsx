import React, { useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  PanResponder,
  Animated,
} from 'react-native';
import { useOrderStore } from '../../store/useOrderStore';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import Icon from 'react-native-vector-icons/Ionicons';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import AntDesign from 'react-native-vector-icons/AntDesign';

interface Props {
  onConnect: () => void;
  onOpenMenu?: () => void;
  loading?: boolean;
}

// Cuánto se mueve el card hacia abajo cuando está colapsado
const COLLAPSED_OFFSET = 170;

// JS driver avoids Fabric reconnect issues when the card unmounts during state changes.
const SPRING = { tension: 180, friction: 22, useNativeDriver: false };

export const HomeStateOffline: React.FC<Props> = React.memo(({ onConnect, onOpenMenu, loading }) => {
  const { t } = useTranslation();
  const { totalEarnings, totalTrips, totalHours } = useOrderStore();
  const insets = useSafeAreaInsets();

  const translateY = useRef(new Animated.Value(0)).current;
  const isCollapsed = useRef(false);
  const dragStartY = useRef(0);

  const snapToExpanded = () => {
    isCollapsed.current = false;
    Animated.spring(translateY, { toValue: 0, ...SPRING }).start();
  };

  const snapToCollapsed = () => {
    isCollapsed.current = true;
    Animated.spring(translateY, { toValue: COLLAPSED_OFFSET, ...SPRING }).start();
  };

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, { dy }) => Math.abs(dy) > 4,
      onPanResponderGrant: () => {
        // Guarda el valor actual antes del gesto
        (translateY as any).stopAnimation();
        dragStartY.current = (translateY as any)._value ?? 0;
      },
      onPanResponderMove: (_, { dy }) => {
        const next = dragStartY.current + dy;
        translateY.setValue(Math.max(0, Math.min(COLLAPSED_OFFSET, next)));
      },
      onPanResponderRelease: (_, { dy, vy }) => {
        const currentVal = dragStartY.current + dy;
        const shouldCollapse =
          vy > 0.5 ||                                       // swipe rápido hacia abajo
          (vy > -0.3 && currentVal > COLLAPSED_OFFSET / 2); // pasó la mitad sin velocidad fuerte

        if (shouldCollapse) {
          snapToCollapsed();
        } else {
          snapToExpanded();
        }
      },
    })
  ).current;



  return (
    <View style={[StyleSheet.absoluteFill, styles.wrapper]} pointerEvents="box-none">
      {/* ── Capa de oscurecimiento sobre el mapa ── */}
      <View style={styles.mapDimLayer} pointerEvents="none" />

      {/* ── Header flotante: Menú ── */}
      <View style={[styles.header, { top: insets.top + 12 }]} pointerEvents="box-none">
        <TouchableOpacity style={styles.menuButton} onPress={onOpenMenu} activeOpacity={0.7}>
          <Icon name="menu-outline" size={24} color="#0f172a" />
        </TouchableOpacity>
      </View>

      {/* ── Bottom Sheet draggable ── */}
      <Animated.View
        style={[
          styles.card,
          { paddingBottom: insets.bottom + 20 },
          { transform: [{ translateY }] },
        ]}
      >
        {/* Área de cabecera arrastrable (Handle + Tarjeta Estado) */}
        <View style={styles.handleArea} {...panResponder.panHandlers}>
          <View style={styles.handleContainer}>
            <View style={styles.handle} />
          </View>

          {/* Tarjeta de estado oscura premium estilo cliente */}
          <View style={styles.darkStatusCard}>
            <View style={styles.darkCardDecorCircle} />
            <View style={styles.darkCardHeaderRow}>
              <Text style={styles.darkCardBrand}>GO DELUXE</Text>
            </View>
            <Text style={styles.darkCardTitle}>{t('offline.title', 'Estás desconectado')}</Text>
            <Text style={styles.darkCardSub}>{t('offline.subtitle', 'Actívate para comenzar a recibir viajes')}</Text>
          </View>
        </View>

        {/* ── Contenido colapsable (Estadísticas y Botón) ── */}
        <View style={styles.content}>
          {/* Strip de estadísticas unificado */}
          <View style={styles.statStrip}>
            <View style={styles.statStripItem}>
              <Text style={styles.statStripValue}>${totalEarnings.toFixed(2)}</Text>
              <Text style={styles.statStripLabel}>{t('online.earnings', 'GANANCIAS')}</Text>
            </View>
            <View style={styles.statStripDivider} />
            <View style={styles.statStripItem}>
              <Text style={styles.statStripValue}>{totalTrips}</Text>
              <Text style={styles.statStripLabel}>{t('online.trips', 'VIAJES')}</Text>
            </View>
            <View style={styles.statStripDivider} />
            <View style={styles.statStripItem}>
              <Text style={styles.statStripValue}>{totalHours}h</Text>
              <Text style={styles.statStripLabel}>{t('online.onShift', 'EN TURNO')}</Text>
            </View>
          </View>

          {/* Botón Principal de Conexión */}
          <TouchableOpacity
            style={styles.connectButton}
            onPress={onConnect}
            disabled={loading}
            activeOpacity={0.85}
          >
            {loading ? (
              <ActivityIndicator color="#ffffff" size="small" />
            ) : (
              <Text style={styles.buttonText}>{t('offline.startShift', 'INICIAR TURNO')}</Text>
            )}
          </TouchableOpacity>
        </View>
      </Animated.View>
    </View>
  );
});

const styles = StyleSheet.create({
  wrapper: {
    justifyContent: 'flex-end',
    zIndex: 10,
  },
  mapDimLayer: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
  },
  header: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    zIndex: 10,
  },
  menuButton: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: '#ffffff',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 6,
  },

  card: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    paddingHorizontal: 20,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -6 },
    shadowOpacity: 0.12,
    shadowRadius: 24,
    elevation: 20,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  handleArea: {
    width: '100%',
  },
  handleContainer: {
    width: '100%',
    alignItems: 'center',
    paddingVertical: 10,
  },
  handle: {
    width: 48,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: '#e2e8f0',
  },
  content: {
    width: '100%',
    alignItems: 'center',
  },
  darkStatusCard: {
    backgroundColor: '#111111',
    borderRadius: 20,
    paddingHorizontal: 20,
    paddingVertical: 20,
    marginBottom: 16,
    position: 'relative',
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 8,
    width: '100%',
  },
  darkCardDecorCircle: {
    position: 'absolute',
    right: -40,
    bottom: -40,
    width: 140,
    height: 140,
    borderRadius: 70,
    backgroundColor: '#2C2C2E',
    opacity: 0.55,
  },
  darkCardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  darkCardBrand: {
    fontSize: 11,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.6,
  },
  darkCardTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: '#ffffff',
    letterSpacing: -0.4,
    marginBottom: 4,
    textAlign: 'left',
  },
  darkCardSub: {
    fontSize: 13,
    fontWeight: '600',
    color: '#94a3b8',
    lineHeight: 18,
    textAlign: 'left',
  },
  offlineBadgePill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#451d1d',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 20,
    alignSelf: 'flex-start',
    marginTop: 10,
    gap: 6,
  },
  offlineDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#ef4444',
  },
  offlineBadgeText: {
    color: '#fca5a5',
    fontSize: 11,
    fontWeight: '700',
  },
  statStrip: {
    flexDirection: 'row',
    width: '100%',
    backgroundColor: '#f8fafc',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginBottom: 14,
    paddingVertical: 14,
  },
  statStripItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statStripValue: {
    fontSize: 18,
    fontWeight: '800',
    color: '#0f172a',
    letterSpacing: -0.5,
  },
  statStripLabel: {
    fontSize: 9,
    fontWeight: '700',
    color: '#94a3b8',
    letterSpacing: 0.8,
    marginTop: 3,
  },
  statStripDivider: {
    width: 1,
    height: '60%',
    backgroundColor: '#e2e8f0',
    alignSelf: 'center',
  },
  connectButton: {
    backgroundColor: '#111111',
    width: '100%',
    height: 48,
    borderRadius: 14,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 6,
    shadowColor: '#111111',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 6,
  },
  buttonText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 1.2,
  },
});
