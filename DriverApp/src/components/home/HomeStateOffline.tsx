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
import Icon from 'react-native-vector-icons/Ionicons';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import AntDesign from 'react-native-vector-icons/AntDesign';

interface Props {
  onConnect: () => void;
  onOpenMenu?: () => void;
  loading?: boolean;
}

// Cuánto se mueve el card hacia abajo cuando está colapsado
const COLLAPSED_OFFSET = 320;

const SPRING = { tension: 180, friction: 22, useNativeDriver: true };

export const HomeStateOffline: React.FC<Props> = React.memo(({ onConnect, onOpenMenu, loading }) => {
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

  // Desvanece el contenido mientras se arrastra hacia abajo
  const contentOpacity = translateY.interpolate({
    inputRange: [0, COLLAPSED_OFFSET * 0.5],
    outputRange: [1, 0],
    extrapolate: 'clamp',
  });

  return (
    <View style={[StyleSheet.absoluteFill, styles.wrapper]} pointerEvents="box-none">
      {/* ── Capa de oscurecimiento sobre el mapa ── */}
      <View style={styles.mapDimLayer} pointerEvents="none" />

      {/* ── Header flotante: Menú ── */}
      <View style={[styles.header, { top: insets.top + 14 }]} pointerEvents="box-none">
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
        {/* ── Handle: área de arrastre ── */}
        <View style={styles.handleArea} {...panResponder.panHandlers}>
          <View style={styles.handle} />
        </View>

        {/* ── Contenido que se desvanece al colapsar ── */}
        <Animated.View style={[styles.content, { opacity: contentOpacity }]}>

          {/* Fila de Estado Desconectado (Estilo idéntico a Online) */}
          <View style={styles.statusRow}>
            <View style={styles.carIconBox}>
              <AntDesign name="disconnect" size={28} color="#94a3b8" />
            </View>
            <View style={styles.statusTextCol}>
              <Text style={styles.title}>Estás desconectado</Text>
              <Text style={styles.subtitle}>Actívate para comenzar a recibir viajes</Text>
            </View>
          </View>

          {/* Contenedor de Estadísticas estilo Widget Premium */}
          <View style={styles.statsCard}>
            <View style={styles.statBox}>
              <Text style={styles.statLabel}>HOY</Text>
              <Text style={styles.statValue}>${totalEarnings.toFixed(2)}</Text>
            </View>
            <View style={styles.divider} />
            <View style={styles.statBox}>
              <Text style={styles.statLabel}>VIAJES</Text>
              <Text style={styles.statValue}>{totalTrips}</Text>
            </View>
            <View style={styles.divider} />
            <View style={styles.statBox}>
              <Text style={styles.statLabel}>HORAS</Text>
              <Text style={styles.statValue}>{totalHours}h</Text>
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
              <>
                <Icon name="flash" size={20} color="#ffffff" style={styles.buttonIcon} />
                <Text style={styles.buttonText}>CONECTARME</Text>
              </>
            )}
          </TouchableOpacity>
        </Animated.View>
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
    paddingHorizontal: 24,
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
    paddingVertical: 16,
    alignItems: 'center',
    justifyContent: 'center',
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
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 24,
    width: '100%',
  },
  carIconBox: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: '#0f172a',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 16,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 6,
  },
  statusTextCol: {
    flex: 1,
    justifyContent: 'center',
  },
  title: {
    fontSize: 20,
    fontWeight: '800',
    color: '#0f172a',
    marginBottom: 4,
    letterSpacing: -0.3,
    textAlign: 'left',
  },
  subtitle: {
    fontSize: 14,
    color: '#64748b',
    lineHeight: 20,
    textAlign: 'left',
  },
  statsCard: {
    flexDirection: 'row',
    width: '100%',
    backgroundColor: '#f8fafc',
    borderRadius: 20,
    paddingVertical: 18,
    paddingHorizontal: 16,
    marginBottom: 26,
    borderWidth: 1,
    borderColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  statBox: {
    flex: 1,
    alignItems: 'center',
  },
  divider: {
    width: 1,
    height: 32,
    backgroundColor: '#e2e8f0',
  },
  statLabel: {
    fontSize: 11,
    color: '#64748b',
    fontWeight: '700',
    marginBottom: 6,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  statValue: {
    fontSize: 17,
    color: '#0f172a',
    fontWeight: '800',
  },
  connectButton: {
    backgroundColor: '#0f172a',
    width: '100%',
    height: 56,
    borderRadius: 16,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.25,
    shadowRadius: 12,
    elevation: 8,
  },
  buttonIcon: {
    marginRight: 10,
  },
  buttonText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
});
