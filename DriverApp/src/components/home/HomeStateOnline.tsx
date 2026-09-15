import React, { useRef, useState, useEffect } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, Animated, PanResponder, Easing, useWindowDimensions, AccessibilityInfo, LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { HomeWalletSummary } from './HomeWalletSummary';
import { useAuthStore } from '../../store/useAuthStore';
import { useChatStore } from '../../store/useChatStore';
import { useTranslation } from 'react-i18next';
import { AppIcon } from '../ui/AppIcon';
import { SafetyCenterSheet } from './SafetyCenterSheet';

interface Props {
  onDisconnect: () => void;
  loading?: boolean;
  onOpenSupportChat?: () => void;
  hasDiscoveryError?: boolean;
}



// JS driver here is safer under Fabric when these cards mount/unmount rapidly.
const SPRING = { tension: 180, friction: 27, overshootClamping: true, useNativeDriver: false };
const COLLAPSED_VISIBLE_HEIGHT = 88;

const SearchPulse: React.FC<{ reduceMotion: boolean }> = ({ reduceMotion }) => {
  const progress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (reduceMotion) {
      progress.stopAnimation();
      progress.setValue(0);
      return;
    }

    const loop = Animated.loop(
      Animated.timing(progress, {
        toValue: 1,
        duration: 1400,
        easing: Easing.inOut(Easing.ease),
        useNativeDriver: false,
        isInteraction: false,
      }),
    );
    loop.start();

    return () => {
      loop.stop();
      progress.stopAnimation();
    };
  }, [progress, reduceMotion]);

  const dotOpacity = (offset: number) => reduceMotion
    ? 0.72
    : progress.interpolate({
        inputRange: [0, Math.max(0.01, offset), Math.min(0.99, offset + 0.18), 1],
        outputRange: [0.28, 0.28, 1, 0.28],
        extrapolate: 'clamp',
      });

  return (
    <View style={styles.searchPulse} pointerEvents="none" accessibilityElementsHidden>
      {[0, 0.22, 0.44].map((offset, index) => (
        <Animated.View key={index} style={[styles.searchPulseDot, { opacity: dotOpacity(offset) }]} />
      ))}
    </View>
  );
};

export const HomeStateOnline: React.FC<Props> = React.memo(({ onDisconnect, loading, onOpenSupportChat, hasDiscoveryError = false }) => {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { height, width } = useWindowDimensions();
  const authUser = useAuthStore(state => state.authUser);
  const supportChannelId = authUser?.userId ? `support-${authUser.userId}` : '';
  const unreadSupportCount = useChatStore(state => supportChannelId ? (state.unreadByOrder[supportChannelId] ?? 0) : 0);
  const fallbackCollapsedOffset = Math.min(190, Math.max(132, Math.round(height * 0.26)));
  const sheetMaxHeight = Math.max(260, height - insets.top - insets.bottom - 88);
  const isNarrowScreen = width < 360;

  const translateY = useRef(new Animated.Value(0)).current;
  const [sheetHeight, setSheetHeight] = useState(0);
  const [headerHeight, setHeaderHeight] = useState(COLLAPSED_VISIBLE_HEIGHT);
  const [collapsed, setCollapsed] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  const collapsedOffset = sheetHeight > 0
    ? Math.max(0, sheetHeight - headerHeight - insets.bottom - 16)
    : fallbackCollapsedOffset;
  const collapsedOffsetRef = useRef(collapsedOffset);
  const isCollapsed = useRef(false);
  const reduceMotionRef = useRef(false);
  const dragStartY = useRef(0);
  const [showSafetyModal, setShowSafetyModal] = useState(false);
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
    };
  }, []);

  useEffect(() => {
    if (isCollapsed.current && sheetHeight > 0) {
      translateY.setValue(collapsedOffset);
    }
  }, [collapsedOffset, sheetHeight, translateY]);

  useEffect(() => {
    return () => {
      translateY.stopAnimation();
    };
  }, [translateY]);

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

  const toggleSheet = () => {
    if (isCollapsed.current) snapToExpanded();
    else snapToCollapsed();
  };

  const handleSheetLayout = (event: LayoutChangeEvent) => {
    const nextHeight = Math.round(event.nativeEvent.layout.height);
    setSheetHeight(previousHeight => previousHeight === nextHeight ? previousHeight : nextHeight);
  };

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, { dy }) => Math.abs(dy) > 4,
      onPanResponderGrant: () => {
        translateY.stopAnimation(value => {
          dragStartY.current = value;
        });
      },
      onPanResponderMove: (_, { dy }) => {
        const next = dragStartY.current + dy;
        translateY.setValue(Math.max(0, Math.min(collapsedOffsetRef.current, next)));
      },
      onPanResponderRelease: (_, { dy, vy }) => {
        // Si fue un toque simple sin arrastrar (tap)
        if (Math.abs(dy) < 5 && Math.abs(vy) < 0.1) {
          if (isCollapsed.current) {
            snapToExpanded();
          } else {
            snapToCollapsed();
          }
          return;
        }

        // Si fue un arrastre o swipe
        const currentVal = dragStartY.current + dy;
        const shouldCollapse =
          vy > 0.5 ||                                       // swipe rápido hacia abajo
          (vy > -0.3 && currentVal > collapsedOffsetRef.current / 2); // pasó la mitad sin velocidad fuerte hacia arriba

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




      {/* BOTÓN ESCUDO DE SEGURIDAD (Solo ícono) */}
      <TouchableOpacity
        style={[styles.floatingCircleBtn, { top: insets.top + 66 }]}
        onPress={() => setShowSafetyModal(true)}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={t('safetyCenter.title', 'Safety center')}
      >
        <AppIcon name="health-and-safety" size={22} color="#111111" testID="online-safety-icon" />
        {unreadSupportCount > 0 && (
          <View style={styles.badgeContainer}>
            <Text style={styles.badgeText}>{unreadSupportCount}</Text>
          </View>
        )}
      </TouchableOpacity>

      {/* TARJETA INFERIOR (BOTTOM SHEET DRAGGABLE) */}
      <Animated.View
        testID="online-bottom-sheet"
        onLayout={handleSheetLayout}
        style={[
          styles.bottomCard,
          { paddingBottom: insets.bottom + 20 },
          { maxHeight: sheetMaxHeight },
          isNarrowScreen && styles.bottomCardNarrow,
          { transform: [{ translateY }] }
        ]}
      >

        {/* Cabecera siempre visible: también funciona como control accesible del panel. */}
        <View
          testID="online-sheet-header"
          style={styles.headerPressArea}
          onLayout={event => setHeaderHeight(Math.ceil(event.nativeEvent.layout.height))}
          accessibilityRole="button"
          accessibilityLabel={collapsed
            ? t('online.expandPanel', 'Expand online details')
            : t('online.collapsePanel', 'Collapse online details')}
          accessibilityHint={t('online.panelHint', 'Shows your status, activity and shift controls')}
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

          <View style={styles.compactStatusRow}>
            <View style={styles.compactStatusText}>
              <Animated.View
                accessibilityElementsHidden={collapsed}
                importantForAccessibility={collapsed ? 'no-hide-descendants' : 'auto'}
                style={[styles.onlineBadgeLayer, { opacity: translateY.interpolate({
                  inputRange: [0, Math.max(1, collapsedOffset * 0.35), Math.max(2, collapsedOffset)],
                  outputRange: [1, 0, 0],
                  extrapolate: 'clamp',
                }) }]}
              >
                <View style={styles.onlineBadge}>
                  <View style={styles.onlineDot} />
                  <Text style={styles.onlineStatusLabel}>{t('online.onlineStatus', 'ONLINE')}</Text>
                </View>
              </Animated.View>
              <Animated.View
                testID="online-compact-search"
                accessibilityElementsHidden={!collapsed}
                importantForAccessibility={collapsed ? 'auto' : 'no-hide-descendants'}
                style={[styles.compactSearchRow, { opacity: translateY.interpolate({
                  inputRange: [0, Math.max(1, collapsedOffset * 0.35), Math.max(2, collapsedOffset)],
                  outputRange: [0, 0, 1],
                  extrapolate: 'clamp',
                }) }]}
              >
                <View style={styles.onlineDot} />
                <Text style={styles.compactSearchLabel} numberOfLines={1}>
                  {hasDiscoveryError
                    ? t('online.searchUnavailableCompact', 'Retrying trip requests')
                    : t('online.searchingCompact', 'Searching for trips')}
                </Text>
              </Animated.View>
            </View>
            <View style={styles.sheetToggleIcon}>
              <AppIcon
                name={collapsed ? 'keyboard-arrow-up' : 'keyboard-arrow-down'}
                size={22}
                color="#444247"
                testID={`online-icon-arrow-${collapsed ? 'up' : 'down'}`}
              />
            </View>
          </View>
        </View>

        <Animated.View
          testID="online-expanded-search"
          accessibilityElementsHidden={collapsed}
          importantForAccessibility={collapsed ? 'no-hide-descendants' : 'auto'}
          style={[
            styles.searchStatusCard,
            {
              opacity: translateY.interpolate({
                inputRange: [0, Math.max(1, collapsedOffset)],
                outputRange: [1, 0],
                extrapolate: 'clamp',
              }),
            },
          ]}
          pointerEvents="none"
        >
          <View style={styles.goldAccent} />
          <View style={styles.searchStatusBody}>
            <View style={styles.searchTitleRow}>
              <Text style={styles.searchTitle} numberOfLines={2}>
                {hasDiscoveryError
                  ? t('online.searchUnavailable', 'Unable to load trip requests')
                  : t('online.searchingNextTrip', 'Searching for your next trip')}
              </Text>
              {!hasDiscoveryError && <SearchPulse reduceMotion={reduceMotion} />}
            </View>
            <Text style={styles.searchDescription} accessibilityLiveRegion="polite">
              {hasDiscoveryError
                ? t('online.searchRetrying', 'We will retry automatically. Requests cannot be received until the connection recovers.')
                : t('online.notifyNextTrip', 'We will notify you when a request arrives.')}
            </Text>
          </View>
        </Animated.View>

        {/* Contenido colapsable: estadísticas y salida de turno. */}
        <Animated.View
          accessibilityElementsHidden={collapsed}
          importantForAccessibility={collapsed ? 'no-hide-descendants' : 'auto'}
          style={[
            styles.collapsibleContent,
            {
              opacity: translateY.interpolate({
                inputRange: [0, Math.max(1, collapsedOffset)],
                outputRange: [1, 0],
                extrapolate: 'clamp',
              }),
            },
          ]}
          pointerEvents={collapsed ? 'none' : 'auto'}
        >
          {/* Strip de estadísticas unificado */}
          <HomeWalletSummary />

          <TouchableOpacity
            testID="end-shift-button"
            style={[styles.disconnectButton, loading && styles.disconnectButtonDisabled]}
            onPress={onDisconnect}
            disabled={loading}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={t('online.endShift', 'END SHIFT')}
            accessibilityState={{ disabled: !!loading, busy: !!loading }}
          >
            {loading ? (
              <ActivityIndicator color="#111111" size="small" />
            ) : (
              <>
                <AppIcon name="power-settings-new" size={20} color="#111111" testID="online-icon-power" />
                <Text style={styles.buttonText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82}>{t('online.endShift', 'FINALIZAR TURNO')}</Text>
              </>
            )}
          </TouchableOpacity>
        </Animated.View>
      </Animated.View>

      <SafetyCenterSheet
        visible={showSafetyModal}
        onClose={() => setShowSafetyModal(false)}
        onOpenSupport={onOpenSupportChat}
        unreadSupportCount={unreadSupportCount}
      />

    </View>
  );
});

const styles = StyleSheet.create({
  wrapper: {
    justifyContent: 'flex-end',
    zIndex: 10,
    overflow: 'hidden',
  },
  compactStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
    paddingVertical: 6,
    marginBottom: 10,
    gap: 12,
  },
  onlineBadge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    flexShrink: 0,
    borderRadius: 20,
    backgroundColor: '#EAF7EF',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    gap: 6,
  },
  sheetToggleIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#F4F3F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  onlineDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#2E7D32',
  },
  compactStatusText: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
  },
  onlineBadgeLayer: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    justifyContent: 'center',
  },
  compactSearchRow: {
    minHeight: 28,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingLeft: 10,
  },
  onlineStatusLabel: {
    color: '#2E7D32',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.9,
    lineHeight: 14,
  },
  compactSearchLabel: {
    flex: 1,
    color: '#444247',
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 22,
  },
  searchPulse: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
  },
  searchPulseDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: '#D4AF37',
  },
  searchStatusCard: {
    flexDirection: 'row',
    backgroundColor: '#171717',
    borderRadius: 18,
    marginBottom: 12,
    minHeight: 94,
    overflow: 'hidden',
  },
  goldAccent: {
    width: 3,
    backgroundColor: '#D4AF37',
  },
  searchStatusBody: {
    flex: 1,
    paddingHorizontal: 17,
    paddingVertical: 16,
  },
  searchTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  searchTitle: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 19,
    lineHeight: 24,
    fontWeight: '800',
    letterSpacing: -0.35,
  },
  searchDescription: {
    color: '#B8B5AC',
    fontSize: 12,
    lineHeight: 17,
    marginTop: 5,
  },
  floatingCircleBtn: {
    position: 'absolute',
    right: 16,
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: '#E5E5EA',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 8,
    zIndex: 10,
  },
  bottomCard: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.08,
    shadowRadius: 18,
    elevation: 14,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  bottomCardNarrow: {
    paddingHorizontal: 16,
  },
  headerPressArea: {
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
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 20,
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
  statusTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: '#0f172a',
    letterSpacing: -0.3,
  },
  statusSub: {
    fontSize: 13,
    fontWeight: '600',
    color: '#64748b',
    marginTop: 2,
    letterSpacing: 0.2,
  },
  collapsibleContent: {
    width: '100%',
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
  disconnectButton: {
    backgroundColor: '#FFFFFF',
    width: '100%',
    minHeight: 50,
    borderRadius: 14,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
    borderWidth: 1.5,
    borderColor: '#1C1B1F',
  },
  disconnectButtonDisabled: {
    opacity: 0.55,
  },
  buttonText: {
    color: '#111111',
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.9,
  },

  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'flex-end',
  },
  safetyModalContainer: {
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    paddingHorizontal: 24,
    paddingTop: 28,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -8 },
    shadowOpacity: 0.15,
    shadowRadius: 24,
    elevation: 30,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  modalHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  shieldIconBg: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#0f172a',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 14,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: '#0f172a',
    letterSpacing: -0.5,
  },
  modalBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f1f5f9',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    alignSelf: 'flex-start',
    marginTop: 4,
  },
  activeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#10b981',
    marginRight: 5,
  },
  modalBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#475569',
    letterSpacing: 0.8,
  },
  closeModalBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#f1f5f9',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalSubtitle: {
    fontSize: 14,
    color: '#64748b',
    lineHeight: 20,
    marginBottom: 24,
    paddingRight: 10,
  },
  safetyOptionsList: {
    gap: 12,
    marginBottom: 28,
  },
  safetyOptionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    borderRadius: 20,
    paddingVertical: 16,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: '#f1f5f9',
  },
  emergencyCard: {
    backgroundColor: '#fff5f5',
    borderColor: '#fecdd3',
    borderWidth: 1.2,
  },
  optionIconBox: {
    width: 46,
    height: 46,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 16,
  },
  emergencyIconBox: {
    backgroundColor: '#e11d48',
  },
  supportIconBox: {
    backgroundColor: '#0f172a',
  },
  optionTextContainer: {
    flex: 1,
    marginRight: 12,
  },
  optionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 3,
  },
  emergencyTitle: {
    color: '#e11d48',
    fontWeight: '800',
  },
  optionDescription: {
    fontSize: 12,
    color: '#64748b',
    lineHeight: 16,
  },
  modalFooterBtn: {
    width: '100%',
    height: 54,
    borderRadius: 16,
    backgroundColor: '#f1f5f9',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalFooterBtnText: {
    color: '#475569',
    fontSize: 15,
    fontWeight: '700',
  },
  badgeContainer: {
    position: 'absolute',
    top: -4,
    right: -4,
    backgroundColor: '#ef4444',
    borderRadius: 9,
    minWidth: 18,
    height: 18,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 4,
    borderWidth: 1.5,
    borderColor: '#ffffff',
  },
  innerBadgeContainer: {
    position: 'absolute',
    top: -2,
    right: -2,
    backgroundColor: '#ef4444',
    borderRadius: 8,
    minWidth: 16,
    height: 16,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 3,
    borderWidth: 1,
    borderColor: '#eff6ff',
  },
  badgeText: {
    color: '#ffffff',
    fontSize: 9,
    fontWeight: '800',
  },
  loaderTrack: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 3,
    backgroundColor: '#F4F4F5',
    overflow: 'hidden',
  },
  loaderBar: {
    width: 80,
    height: '100%',
    backgroundColor: '#111111',
  },
  dotContainer: {
    width: 8,
    height: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  pulsingDotRing: {
    position: 'absolute',
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#10b981',
  },

  // ── SOS Confirmation Modal ──
  sosOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 28,
  },
  sosCard: {
    width: '100%',
    backgroundColor: '#ffffff',
    borderRadius: 28,
    paddingTop: 36,
    paddingHorizontal: 28,
    paddingBottom: 28,
    alignItems: 'center',
    shadowColor: '#e11d48',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.25,
    shadowRadius: 24,
    elevation: 20,
    borderWidth: 1,
    borderColor: 'rgba(225, 29, 72, 0.12)',
  },
  sosIconWrapper: {
    width: 88,
    height: 88,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 24,
  },
  sosPulseRing: {
    position: 'absolute',
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: '#e11d48',
  },
  sosIconCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: '#e11d48',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#e11d48',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.4,
    shadowRadius: 12,
    elevation: 10,
  },
  sosTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: '#0f172a',
    letterSpacing: -0.5,
    textAlign: 'center',
    marginBottom: 10,
  },
  sosSubtitle: {
    fontSize: 14,
    color: '#64748b',
    textAlign: 'center',
    lineHeight: 21,
    marginBottom: 24,
  },
  sosDivider: {
    width: '100%',
    height: StyleSheet.hairlineWidth,
    backgroundColor: '#e2e8f0',
    marginBottom: 20,
  },
  sosBtnRow: {
    flexDirection: 'row',
    width: '100%',
    gap: 12,
  },
  sosBtnCancel: {
    flex: 1,
    height: 50,
    borderRadius: 14,
    backgroundColor: '#f1f5f9',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  sosBtnCancelText: {
    color: '#475569',
    fontSize: 15,
    fontWeight: '700',
  },
  sosBtnActivate: {
    flex: 1.4,
    height: 50,
    borderRadius: 14,
    backgroundColor: '#e11d48',
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#e11d48',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 8,
  },
  sosBtnActivateText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 1,
  },
});
