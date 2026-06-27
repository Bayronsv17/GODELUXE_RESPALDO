import React, { useRef, useState, useEffect } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, Animated, PanResponder, Modal, Easing } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useOrderStore } from '../../store/useOrderStore';
import { useAuthStore } from '../../store/useAuthStore';
import { useChatStore } from '../../store/useChatStore';
import Icon from 'react-native-vector-icons/Ionicons';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';

interface Props {
  onDisconnect: () => void;
  onCenterMap?: () => void;
  loading?: boolean;
  onOpenSupportChat?: () => void;
  onTriggerSOS?: () => void;
}

// Frases cercanas, naturales y motivacionales para nuestros conductores
const VIP_PHRASES = [
  "¡Venga, a sumar buenas ganancias hoy!",
  "Ponte cómodo y disfruta el camino",
  "La ciudad está activa, ¡vamos con todo!",
  "Buscando el mejor viaje para ti...",
  "Ojos en el camino, mente en tus metas",
  "Que sea un turno excelente y muy seguro",
  "Listo para mover a la ciudad, ¡mucho éxito!",
  "Esperando al pasajero ideal...",
];

// Cuánto se mueve el card hacia abajo cuando está colapsado (oculta estadísticas y botón)
const COLLAPSED_OFFSET = 170;
// JS driver here is safer under Fabric when these cards mount/unmount rapidly.
const SPRING = { tension: 180, friction: 22, useNativeDriver: false };


// Borde giratorio 360° alrededor de la tarjeta
const SpinningBorder: React.FC<{ width: number; height: number }> = ({ width, height }) => {
  const rotation = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const spinLoop = Animated.loop(
      Animated.timing(rotation, {
        toValue: 1,
        duration: 3200,
        easing: Easing.linear,
        useNativeDriver: true,
      })
    );
    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 1300,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration: 1300,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ])
    );

    spinLoop.start();
    pulseLoop.start();

    return () => {
      spinLoop.stop();
      pulseLoop.stop();
      rotation.stopAnimation();
      pulse.stopAnimation();
    };
  }, [pulse, rotation]);

  const runnerWidth = 92;
  const runnerHeight = 42;
  const maxX = Math.max(width - runnerWidth - 10, 10);
  const maxY = Math.max(height - runnerHeight - 8, 8);
  const topX = rotation.interpolate({
    inputRange: [0, 0.25],
    outputRange: [10, maxX],
    extrapolate: 'clamp',
  });
  const rightY = rotation.interpolate({
    inputRange: [0.25, 0.5],
    outputRange: [8, maxY],
    extrapolate: 'clamp',
  });
  const bottomX = rotation.interpolate({
    inputRange: [0.5, 0.75],
    outputRange: [maxX, 10],
    extrapolate: 'clamp',
  });
  const leftY = rotation.interpolate({
    inputRange: [0.75, 1],
    outputRange: [maxY, 8],
    extrapolate: 'clamp',
  });
  const topOpacity = rotation.interpolate({
    inputRange: [0, 0.24, 0.26, 1],
    outputRange: [1, 1, 0, 0],
    extrapolate: 'clamp',
  });
  const rightOpacity = rotation.interpolate({
    inputRange: [0, 0.24, 0.26, 0.49, 0.51, 1],
    outputRange: [0, 0, 1, 1, 0, 0],
    extrapolate: 'clamp',
  });
  const bottomOpacity = rotation.interpolate({
    inputRange: [0, 0.49, 0.51, 0.74, 0.76, 1],
    outputRange: [0, 0, 1, 1, 0, 0],
    extrapolate: 'clamp',
  });
  const leftOpacity = rotation.interpolate({
    inputRange: [0, 0.74, 0.76, 1],
    outputRange: [0, 0, 1, 1],
    extrapolate: 'clamp',
  });
  const glowOpacity = pulse.interpolate({
    inputRange: [0, 1],
    outputRange: [0.22, 0.5],
  });

  // Tamaño del cuadrado que rota (diagonal del rectángulo para cubrir todas las esquinas)
  return (
    <View
      style={[
        StyleSheet.absoluteFillObject,
        { borderRadius: 22, overflow: 'hidden' },
      ]}
      pointerEvents="none"
    >
      <Animated.View style={[styles.searchCardGlow, { opacity: glowOpacity }]} />
      <Animated.View style={[styles.searchRunnerSoftHorizontal, { opacity: topOpacity, transform: [{ translateX: topX }] }]} />
      <Animated.View style={[styles.searchRunnerHorizontal, { opacity: topOpacity, transform: [{ translateX: topX }] }]} />
      <Animated.View style={[styles.searchRunnerSoftVertical, { opacity: rightOpacity, right: 0, transform: [{ translateY: rightY }] }]} />
      <Animated.View style={[styles.searchRunnerVertical, { opacity: rightOpacity, right: 0, transform: [{ translateY: rightY }] }]} />
      <Animated.View style={[styles.searchRunnerSoftHorizontal, { opacity: bottomOpacity, bottom: 0, transform: [{ translateX: bottomX }] }]} />
      <Animated.View style={[styles.searchRunnerHorizontal, { opacity: bottomOpacity, bottom: 0, transform: [{ translateX: bottomX }] }]} />
      <Animated.View style={[styles.searchRunnerSoftVertical, { opacity: leftOpacity, left: 0, transform: [{ translateY: leftY }] }]} />
      <Animated.View style={[styles.searchRunnerVertical, { opacity: leftOpacity, left: 0, transform: [{ translateY: leftY }] }]} />
      {/* Capa interior que oculta el centro, dejando solo el borde visible */}
      <Animated.View
        style={[
          styles.searchNeonRunner,
          {
            position: 'absolute',
            width: 82,
            height: 5,
            left: 0,
            top: 0,
            opacity: 0,
            borderRadius: 999,
            transform: [{ translateX: topX }],
            // Gradiente simulado: mitad dorada, mitad transparente
            backgroundColor: '#F6D365',
            borderWidth: 0,
            borderTopColor: '#F6D365',
            borderRightColor: '#F6D365',
            borderBottomColor: 'transparent',
            borderLeftColor: 'transparent',
          },
        ]}
      />
      {/* Capa de máscara interior para dejar solo el borde del card */}
      <Animated.View
        style={[
          styles.searchNeonRunnerSoft,
          {
            opacity: 0,
            transform: [{ translateX: topX }],
          },
        ]}
      />
    </View>
  );
};



const SpinningBorderCard: React.FC<{ quote: string }> = ({ quote }) => {
  const [cardSize, setCardSize] = useState({ width: 320, height: 115 });

  return (
    <View
      style={styles.spinningCardWrapper}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        setCardSize({ width, height });
      }}
    >
      {/* Borde giratorio */}
      <SpinningBorder width={cardSize.width} height={cardSize.height} />
      {/* Contenido de la tarjeta */}
      <View style={styles.darkStatusCard}>
        <View style={styles.darkCardDecorCircle} />
        <View style={styles.darkCardHeaderRow}>
          <Text style={styles.darkCardBrand}>GO DELUXE</Text>
        </View>
        <Text style={styles.darkCardTitle}>Buscando viajes...</Text>
        <Text style={styles.darkCardSub}>{quote}</Text>
      </View>
    </View>
  );
};

export const HomeStateOnline: React.FC<Props> = React.memo(({ onDisconnect, onCenterMap, loading, onOpenSupportChat, onTriggerSOS }) => {
  const insets = useSafeAreaInsets();
  const { totalEarnings, totalTrips, totalHours } = useOrderStore();
  const authUser = useAuthStore(state => state.authUser);
  const supportChannelId = authUser?.userId ? `support-${authUser.userId}` : '';
  const unreadSupportCount = useChatStore(state => supportChannelId ? (state.unreadByOrder[supportChannelId] ?? 0) : 0);

  const [quote, setQuote] = useState(() => VIP_PHRASES[Math.floor(Math.random() * VIP_PHRASES.length)]);

  useEffect(() => {
    const interval = setInterval(() => {
      setQuote(prev => {
        let nextIndex;
        do {
          nextIndex = Math.floor(Math.random() * VIP_PHRASES.length);
        } while (VIP_PHRASES[nextIndex] === prev && VIP_PHRASES.length > 1);
        return VIP_PHRASES[nextIndex];
      });
    }, 120000); // 2 minutos (120k ms)

    return () => clearInterval(interval);
  }, []);

  const translateY = useRef(new Animated.Value(0)).current;
  const isCollapsed = useRef(false);
  const dragStartY = useRef(0);
  const [showSafetyModal, setShowSafetyModal] = useState(false);
  const safetySlideAnim = useRef(new Animated.Value(350)).current;
  const [showSOSConfirm, setShowSOSConfirm] = useState(false);
  const sosScaleAnim = useRef(new Animated.Value(0)).current;
  const sosPulse = useRef(new Animated.Value(1)).current;
  const sosPulseLoopRef = useRef<Animated.CompositeAnimation | null>(null);

  const openSafetyModal = () => {
    setShowSafetyModal(true);
    safetySlideAnim.setValue(350);
    Animated.spring(safetySlideAnim, {
      toValue: 0,
      tension: 110,
      friction: 14,
      useNativeDriver: false,
    }).start();
  };

  const closeSafetyModal = () => {
    Animated.timing(safetySlideAnim, {
      toValue: 350,
      duration: 220,
      easing: Easing.bezier(0.25, 1, 0.5, 1),
      useNativeDriver: false,
    }).start(() => {
      setShowSafetyModal(false);
    });
  };

  const openSOSConfirm = () => {
    setShowSOSConfirm(true);
    sosScaleAnim.setValue(0);
    Animated.spring(sosScaleAnim, {
      toValue: 1,
      tension: 140,
      friction: 10,
      useNativeDriver: false,
    }).start();

    sosPulseLoopRef.current?.stop();
    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(sosPulse, { toValue: 1.15, duration: 600, easing: Easing.inOut(Easing.ease), useNativeDriver: false }),
        Animated.timing(sosPulse, { toValue: 1, duration: 600, easing: Easing.inOut(Easing.ease), useNativeDriver: false }),
      ])
    );
    sosPulseLoopRef.current = pulseLoop;
    pulseLoop.start();
  };

  const closeSOSConfirm = () => {
    sosPulseLoopRef.current?.stop();
    sosPulseLoopRef.current = null;
    sosPulse.stopAnimation();
    Animated.timing(sosScaleAnim, {
      toValue: 0,
      duration: 180,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: false,
    }).start(() => setShowSOSConfirm(false));
  };

  useEffect(() => {
    return () => {
      sosPulseLoopRef.current?.stop();
      translateY.stopAnimation();
      safetySlideAnim.stopAnimation();
      sosScaleAnim.stopAnimation();
      sosPulse.stopAnimation();
    };
  }, [safetySlideAnim, sosPulse, sosScaleAnim, translateY]);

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
        (translateY as any).stopAnimation();
        dragStartY.current = (translateY as any)._value ?? 0;
      },
      onPanResponderMove: (_, { dy }) => {
        const next = dragStartY.current + dy;
        translateY.setValue(Math.max(0, Math.min(COLLAPSED_OFFSET, next)));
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
          (vy > -0.3 && currentVal > COLLAPSED_OFFSET / 2); // pasó la mitad sin velocidad fuerte hacia arriba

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




      {/* BOTÓN RECENTRAR GPS ("Mi ubicación") */}
      <TouchableOpacity
        style={[styles.floatingPillBtn, { top: insets.top + 14 }]}
        onPress={onCenterMap}
        activeOpacity={0.7}
      >
        <View style={styles.yellowIconContainer}>
          <Icon name="navigate" size={12} color="#0f172a" style={{ transform: [{ rotate: '45deg' }] }} />
        </View>
        <Text style={styles.floatingPillText}>Mi ubicación</Text>
      </TouchableOpacity>

      {/* BOTÓN ESCUDO DE SEGURIDAD (Solo ícono) */}
      <TouchableOpacity
        style={[styles.floatingCircleBtn, { top: insets.top + 68 }]}
        onPress={openSafetyModal}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel="Centro de seguridad"
      >
        <Icon name="shield-checkmark" size={22} color="#111111" />
        {unreadSupportCount > 0 && (
          <View style={styles.badgeContainer}>
            <Text style={styles.badgeText}>{unreadSupportCount}</Text>
          </View>
        )}
      </TouchableOpacity>

      {/* TARJETA INFERIOR (BOTTOM SHEET DRAGGABLE) */}
      <Animated.View
        style={[
          styles.bottomCard,
          { paddingBottom: Math.max(insets.bottom, 20) },
          { transform: [{ translateY }] }
        ]}
      >

        {/* Área de cabecera arrastrable / clicable (Handle + Buscando viajes) */}
        <View style={styles.headerPressArea} {...panResponder.panHandlers}>
          <View style={styles.handleContainer}>
            <View style={styles.handle} />
          </View>

          {/* Tarjeta de estado oscura premium estilo cliente */}
          <SpinningBorderCard quote={quote} />
        </View>

        {/* Contenido Colapsable (Estadísticas y Botón Desconectar) */}
        <View style={styles.collapsibleContent}>
          {/* Strip de estadísticas unificado */}
          <View style={styles.statStrip}>
            <View style={styles.statStripItem}>
              <Text style={styles.statStripValue}>${totalEarnings.toFixed(2)}</Text>
              <Text style={styles.statStripLabel}>GANANCIAS</Text>
            </View>
            <View style={styles.statStripDivider} />
            <View style={styles.statStripItem}>
              <Text style={styles.statStripValue}>{totalTrips}</Text>
              <Text style={styles.statStripLabel}>VIAJES</Text>
            </View>
            <View style={styles.statStripDivider} />
            <View style={styles.statStripItem}>
              <Text style={styles.statStripValue}>{totalHours}h</Text>
              <Text style={styles.statStripLabel}>EN TURNO</Text>
            </View>
          </View>

          <TouchableOpacity
            style={styles.disconnectButton}
            onPress={onDisconnect}
            disabled={loading}
            activeOpacity={0.85}
          >
            {loading ? (
              <ActivityIndicator color="#ffffff" size="small" />
            ) : (
              <Text style={styles.buttonText}>FINALIZAR TURNO</Text>
            )}
          </TouchableOpacity>
        </View>
      </Animated.View>

      {/* MODAL CENTRO DE SEGURIDAD */}
      <Modal
        visible={showSafetyModal}
        transparent={true}
        animationType="fade"
        onRequestClose={closeSafetyModal}
      >
        <View style={styles.modalOverlay}>
          <Animated.View style={[styles.safetyModalContainer, { paddingBottom: Math.max(insets.bottom, 24), transform: [{ translateY: safetySlideAnim }] }]}>
            {/* Header del Modal */}
            <View style={styles.modalHeader}>
              <View style={styles.modalHeaderLeft}>
                <View style={styles.shieldIconBg}>
                  <Icon name="shield-checkmark" size={24} color="#FFFFFF" />
                </View>
                <View>
                  <Text style={styles.modalTitle}>Centro de Seguridad</Text>
                  <View style={styles.modalBadge}>
                    <View style={styles.activeDot} />
                    <Text style={styles.modalBadgeText}>SISTEMA DE ASISTENCIA VIP</Text>
                  </View>
                </View>
              </View>
              <TouchableOpacity onPress={closeSafetyModal} style={styles.closeModalBtn}>
                <Icon name="close" size={22} color="#0f172a" />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalSubtitle}>
              Herramientas de protección activa para tu tranquilidad en cada viaje.
            </Text>

            {/* Opciones de Seguridad */}
            <View style={styles.safetyOptionsList}>

              <TouchableOpacity
                style={[styles.safetyOptionCard, styles.emergencyCard]}
                onPress={openSOSConfirm}
                activeOpacity={0.8}
              >
                <View style={[styles.optionIconBox, styles.emergencyIconBox]}>
                  <Icon name="call" size={22} color="#ffffff" />
                </View>
                <View style={styles.optionTextContainer}>
                  <Text style={[styles.optionTitle, styles.emergencyTitle]}>Activar SOS 911</Text>
                  <Text style={styles.optionDescription}>Asistencia policial y médica inmediata</Text>
                </View>
                <Icon name="chevron-forward" size={20} color="#e11d48" />
              </TouchableOpacity>

              {/* 2. Soporte GO DELUXE 24/7 */}
              <TouchableOpacity
                style={styles.safetyOptionCard}
                onPress={() => {
                  closeSafetyModal();
                  onOpenSupportChat?.();
                }}
                activeOpacity={0.8}
              >
                <View style={[styles.optionIconBox, styles.supportIconBox]}>
                  <Icon name="headset" size={22} color="#FFFFFF" />
                  {unreadSupportCount > 0 && (
                    <View style={styles.innerBadgeContainer}>
                      <Text style={styles.badgeText}>{unreadSupportCount}</Text>
                    </View>
                  )}
                </View>
                <View style={styles.optionTextContainer}>
                  <Text style={styles.optionTitle}>Soporte GO DELUXE 24/7</Text>
                  <Text style={styles.optionDescription}>Línea prioritaria para incidentes de plataforma</Text>
                </View>
                <Icon name="chevron-forward" size={20} color="#0f172a" />
              </TouchableOpacity>

            </View>
          </Animated.View>
        </View>
      </Modal>

      {/* MODAL CONFIRMACIÓN SOS 911 — diseño premium de emergencia */}
      <Modal
        visible={showSOSConfirm}
        transparent
        animationType="fade"
        onRequestClose={closeSOSConfirm}
      >
        <View style={styles.sosOverlay}>
          <Animated.View style={[styles.sosCard, { transform: [{ scale: sosScaleAnim }] }]}>
            {/* Icono pulsante */}
            <View style={styles.sosIconWrapper}>
              <Animated.View style={[styles.sosPulseRing, { transform: [{ scale: sosPulse }], opacity: sosPulse.interpolate({ inputRange: [1, 1.15], outputRange: [0.35, 0] }) }]} />
              <View style={styles.sosIconCircle}>
                <Icon name="call" size={32} color="#ffffff" />
              </View>
            </View>

            {/* Texto */}
            <Text style={styles.sosTitle}>¿Activar SOS 911?</Text>
            <Text style={styles.sosSubtitle}>
              Esto alertará a servicios de emergencia.{`\n`}Úsalo solo en situaciones reales de peligro.
            </Text>

            {/* Divider */}
            <View style={styles.sosDivider} />

            {/* Botones */}
            <View style={styles.sosBtnRow}>
              <TouchableOpacity
                style={styles.sosBtnCancel}
                onPress={closeSOSConfirm}
                activeOpacity={0.8}
              >
                <Text style={styles.sosBtnCancelText}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.sosBtnActivate}
                onPress={() => {
                  closeSOSConfirm();
                  setShowSafetyModal(false);
                  onTriggerSOS?.();
                }}
                activeOpacity={0.85}
              >
                <Icon name="call" size={16} color="#ffffff" style={{ marginRight: 6 }} />
                <Text style={styles.sosBtnActivateText}>ACTIVAR</Text>
              </TouchableOpacity>
            </View>
          </Animated.View>
        </View>
      </Modal>
    </View>
  );
});

const styles = StyleSheet.create({
  wrapper: {
    justifyContent: 'flex-end',
    zIndex: 10,
  },

  floatingPillBtn: {
    position: 'absolute',
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#111111',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#111111',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 8,
    zIndex: 10,
    gap: 8,
  },
  floatingPillText: {
    color: '#ffffff',
    fontWeight: '800',
    fontSize: 13,
    letterSpacing: 0.3,
  },
  yellowIconContainer: {
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    width: 20,
    height: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
  darkStatusCard: {
    backgroundColor: '#111111',
    borderRadius: 19,
    paddingHorizontal: 20,
    paddingVertical: 20,
    position: 'relative',
    overflow: 'hidden',
    width: '100%',
  },
  spinningCardWrapper: {
    width: '100%',
    marginBottom: 12,
    borderRadius: 22,
    padding: 2.5,
    overflow: 'hidden',
    position: 'relative',
    backgroundColor: '#CFAE3E',
    shadowColor: '#F6D365',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.28,
    shadowRadius: 16,
    elevation: 4,
  },
  searchCardGlow: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#F6D365',
    backgroundColor: '#CFAE3E',
  },
  searchNeonRunner: {
    position: 'absolute',
    width: 82,
    height: 5,
    borderRadius: 999,
    backgroundColor: '#F6D365',
    shadowColor: '#F6D365',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.95,
    shadowRadius: 10,
    elevation: 8,
  },
  searchNeonRunnerSoft: {
    position: 'absolute',
    width: 112,
    height: 13,
    borderRadius: 999,
    backgroundColor: '#F6D365',
    opacity: 0.28,
  },
  searchRunnerHorizontal: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 92,
    height: 5,
    borderRadius: 999,
    backgroundColor: '#F6D365',
    shadowColor: '#F6D365',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 1,
    shadowRadius: 12,
    elevation: 10,
  },
  searchRunnerSoftHorizontal: {
    position: 'absolute',
    top: -4,
    left: 0,
    width: 118,
    height: 14,
    borderRadius: 999,
    backgroundColor: '#F6D365',
    opacity: 0.24,
  },
  searchRunnerVertical: {
    position: 'absolute',
    top: 0,
    width: 5,
    height: 42,
    borderRadius: 999,
    backgroundColor: '#F6D365',
    shadowColor: '#F6D365',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 1,
    shadowRadius: 12,
    elevation: 10,
  },
  searchRunnerSoftVertical: {
    position: 'absolute',
    top: 0,
    width: 14,
    height: 64,
    borderRadius: 999,
    backgroundColor: '#F6D365',
    opacity: 0.24,
  },
  darkCardDecorCircle: {
    position: 'absolute',
    right: -40,
    bottom: -40,
    width: 140,
    height: 140,
    borderRadius: 70,
    backgroundColor: '#1e293b',
    opacity: 0.45,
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
  onlineBadgePill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#064e3b',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 20,
    alignSelf: 'flex-start',
    marginTop: 10,
    gap: 6,
  },
  onlineDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#10b981',
  },
  onlineBadgeText: {
    color: '#34d399',
    fontSize: 11,
    fontWeight: '700',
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
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    paddingHorizontal: 20,
    paddingTop: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -6 },
    shadowOpacity: 0.12,
    shadowRadius: 24,
    elevation: 20,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  headerPressArea: {
    width: '100%',
  },
  handleContainer: {
    width: '100%',
    alignItems: 'center',
    marginBottom: 12,
  },
  handle: {
    width: 48,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: '#e2e8f0',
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
  disconnectButton: {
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
