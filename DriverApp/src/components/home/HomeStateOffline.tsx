import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  PanResponder,
  Animated,
  useWindowDimensions,
  AccessibilityInfo,
  LayoutChangeEvent,
} from 'react-native';
import { useOrderStore } from '../../store/useOrderStore';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { AppIcon } from '../ui/AppIcon';

interface Props {
  onConnect: () => void;
  onOpenMenu?: () => void;
  loading?: boolean;
}

// Cuánto se mueve el card hacia abajo cuando está colapsado
// JS driver avoids Fabric reconnect issues when the card unmounts during state changes.
const SPRING = { tension: 180, friction: 22, useNativeDriver: false };
const COLLAPSED_VISIBLE_HEIGHT = 88;

export const HomeStateOffline: React.FC<Props> = React.memo(({ onConnect, onOpenMenu, loading }) => {
  const { t } = useTranslation();
  const { totalEarnings, totalTrips, totalHours } = useOrderStore();
  const insets = useSafeAreaInsets();
  const { height, width } = useWindowDimensions();
  const fallbackCollapsedOffset = Math.min(190, Math.max(132, Math.round(height * 0.26)));
  const sheetMaxHeight = Math.max(260, height - insets.top - insets.bottom - 88);
  const isNarrowScreen = width < 360;

  const translateY = useRef(new Animated.Value(0)).current;
  const [sheetHeight, setSheetHeight] = useState(0);
  const [collapsed, setCollapsed] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  const collapsedOffset = sheetHeight > 0
    ? Math.max(0, sheetHeight - COLLAPSED_VISIBLE_HEIGHT)
    : fallbackCollapsedOffset;
  const collapsedOffsetRef = useRef(collapsedOffset);
  const isCollapsed = useRef(false);
  const reduceMotionRef = useRef(false);
  const dragStartY = useRef(0);
  collapsedOffsetRef.current = collapsedOffset;
  reduceMotionRef.current = reduceMotion;

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled().then(enabled => {
      if (mounted) setReduceMotion(enabled);
    }).catch(() => {});
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => {
      mounted = false;
      subscription.remove();
      translateY.stopAnimation();
    };
  }, [translateY]);

  useEffect(() => {
    if (isCollapsed.current && sheetHeight > 0) translateY.setValue(collapsedOffset);
  }, [collapsedOffset, sheetHeight, translateY]);

  const snapToExpanded = () => {
    isCollapsed.current = false;
    setCollapsed(false);
    if (reduceMotionRef.current) {
      translateY.setValue(0);
      return;
    }
    Animated.spring(translateY, { toValue: 0, ...SPRING }).start();
  };

  const snapToCollapsed = () => {
    isCollapsed.current = true;
    setCollapsed(true);
    if (reduceMotionRef.current) {
      translateY.setValue(collapsedOffsetRef.current);
      return;
    }
    Animated.spring(translateY, { toValue: collapsedOffsetRef.current, ...SPRING }).start();
  };

  const toggleSheet = () => isCollapsed.current ? snapToExpanded() : snapToCollapsed();

  const handleSheetLayout = (event: LayoutChangeEvent) => {
    const nextHeight = Math.round(event.nativeEvent.layout.height);
    setSheetHeight(previousHeight => previousHeight === nextHeight ? previousHeight : nextHeight);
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
        translateY.setValue(Math.max(0, Math.min(collapsedOffsetRef.current, next)));
      },
      onPanResponderRelease: (_, { dy, vy }) => {
        if (Math.abs(dy) < 5 && Math.abs(vy) < 0.1) {
          toggleSheet();
          return;
        }
        const currentVal = dragStartY.current + dy;
        const shouldCollapse =
          vy > 0.5 ||                                       // swipe rápido hacia abajo
          (vy > -0.3 && currentVal > collapsedOffsetRef.current / 2); // pasó la mitad sin velocidad fuerte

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
          <AppIcon name="menu" size={24} color="#1C1B1F" testID="offline-icon-menu" />
        </TouchableOpacity>
      </View>

      {/* ── Bottom Sheet draggable ── */}
      <Animated.View
        testID="offline-bottom-sheet"
        onLayout={handleSheetLayout}
        style={[
          styles.card,
          { paddingBottom: insets.bottom + 20 },
          { maxHeight: sheetMaxHeight },
          isNarrowScreen && styles.cardNarrow,
          { transform: [{ translateY }] },
        ]}
      >
        {/* Área de cabecera arrastrable (Handle + Tarjeta Estado) */}
        <View
          testID="offline-sheet-header"
          style={styles.handleArea}
          accessibilityRole="button"
          accessibilityLabel={collapsed ? t('offline.expandPanel', 'Expand offline details') : t('offline.collapsePanel', 'Collapse offline details')}
          accessibilityHint={t('offline.panelHint', 'Shows your status and shift controls')}
          accessibilityState={{ expanded: !collapsed }}
          accessibilityActions={[{ name: collapsed ? 'expand' : 'collapse' }]}
          onAccessibilityTap={toggleSheet}
          onAccessibilityAction={event => {
            if (event.nativeEvent.actionName === 'expand') snapToExpanded();
            if (event.nativeEvent.actionName === 'collapse') snapToCollapsed();
          }}
          {...panResponder.panHandlers}
        >
          <View style={styles.handleContainer}>
            <View style={styles.handle} />
          </View>

          {/* Tarjeta de estado oscura premium estilo cliente */}
          <View style={styles.compactStatusRow}>
            <View style={styles.offlineDotHalo}>
              <View style={styles.offlineDot} />
            </View>
            <View style={styles.compactStatusText}>
              <Text style={styles.offlineStatusLabel}>{t('offline.offlineStatus', 'OFFLINE')}</Text>
              <Text style={styles.compactStatusLabel} numberOfLines={1}>{t('offline.notReceivingTrips', 'Not receiving trips')}</Text>
            </View>
            <AppIcon
              name={collapsed ? 'keyboard-arrow-up' : 'keyboard-arrow-down'}
              size={24}
              color="#6B7280"
              testID={`offline-icon-arrow-${collapsed ? 'up' : 'down'}`}
            />
          </View>

          <View style={styles.darkStatusCard}>
            <Text style={styles.darkCardTitle}>{t('offline.title', 'Estás desconectado')}</Text>
            <Text style={styles.darkCardSub}>{t('offline.subtitle', 'Actívate para comenzar a recibir viajes')}</Text>
          </View>
        </View>

        {/* ── Contenido colapsable (Estadísticas y Botón) ── */}
        <View style={styles.content}>
          {/* Strip de estadísticas unificado */}
          <View style={styles.statStrip}>
            <View style={styles.statStripItem}>
              <Text style={styles.statStripValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78}>${totalEarnings.toFixed(2)}</Text>
              <Text style={styles.statStripLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78}>{t('online.earnings', 'GANANCIAS')}</Text>
            </View>
            <View style={styles.statStripDivider} />
            <View style={styles.statStripItem}>
              <Text style={styles.statStripValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78}>{totalTrips}</Text>
              <Text style={styles.statStripLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78}>{t('online.trips', 'VIAJES')}</Text>
            </View>
            <View style={styles.statStripDivider} />
            <View style={styles.statStripItem}>
              <Text style={styles.statStripValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78}>{totalHours}h</Text>
              <Text style={styles.statStripLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78}>{t('online.onShift', 'EN TURNO')}</Text>
            </View>
          </View>

          {/* Botón Principal de Conexión */}
          <TouchableOpacity
            testID="start-shift-button"
            style={[styles.connectButton, loading && styles.connectButtonDisabled]}
            onPress={onConnect}
            disabled={loading}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={t('offline.startShift', 'START SHIFT')}
            accessibilityState={{ disabled: !!loading, busy: !!loading }}
          >
            {!loading && <AppIcon name="power-settings-new" size={20} color="#FFFFFF" testID="offline-icon-power" />}
            {loading ? (
              <ActivityIndicator color="#ffffff" size="small" />
            ) : (
              <Text style={styles.buttonText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82}>{t('offline.startShift', 'INICIAR TURNO')}</Text>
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
    backgroundColor: 'rgba(15, 23, 42, 0.24)',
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
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.08,
    shadowRadius: 18,
    elevation: 14,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  cardNarrow: {
    paddingHorizontal: 16,
  },
  handleArea: {
    width: '100%',
  },
  handleContainer: {
    width: '100%',
    alignItems: 'center',
    minHeight: 24,
    justifyContent: 'center',
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#D8D5CD',
  },
  compactStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
    paddingBottom: 8,
  },
  offlineDotHalo: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#F1F0EC',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  compactStatusText: {
    flex: 1,
    minWidth: 0,
  },
  offlineStatusLabel: {
    color: '#77737B',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.9,
    lineHeight: 14,
  },
  compactStatusLabel: {
    color: '#1C1B1F',
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 19,
  },
  content: {
    width: '100%',
    alignItems: 'center',
  },
  darkStatusCard: {
    backgroundColor: '#171717',
    borderRadius: 18,
    paddingHorizontal: 17,
    paddingVertical: 16,
    marginBottom: 12,
    position: 'relative',
    overflow: 'hidden',
    borderLeftWidth: 3,
    borderLeftColor: '#D4AF37',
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
    fontSize: 19,
    fontWeight: '800',
    color: '#ffffff',
    letterSpacing: -0.4,
    marginBottom: 4,
    textAlign: 'left',
  },
  darkCardSub: {
    fontSize: 13,
    fontWeight: '600',
    color: '#B8B5AC',
    lineHeight: 17,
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
    backgroundColor: '#FAF9F6',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E8E5DE',
    marginBottom: 12,
    paddingVertical: 12,
  },
  statStripItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statStripValue: {
    fontSize: 17,
    fontWeight: '800',
    color: '#1C1B1F',
    letterSpacing: -0.5,
    maxWidth: '100%',
  },
  statStripLabel: {
    fontSize: 9,
    fontWeight: '700',
    color: '#77737B',
    letterSpacing: 0.8,
    marginTop: 3,
    maxWidth: '100%',
    textAlign: 'center',
  },
  statStripDivider: {
    width: 1,
    height: '60%',
    backgroundColor: '#E8E5DE',
    alignSelf: 'center',
  },
  connectButton: {
    backgroundColor: '#111111',
    width: '100%',
    minHeight: 50,
    borderRadius: 14,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
    shadowColor: '#111111',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 6,
  },
  connectButtonDisabled: {
    opacity: 0.55,
  },
  buttonText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 1.2,
  },
});
