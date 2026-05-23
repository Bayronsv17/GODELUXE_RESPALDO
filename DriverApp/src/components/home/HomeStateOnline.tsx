import React, { useRef, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, Animated, PanResponder, Modal, Alert } from 'react-native';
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
const COLLAPSED_OFFSET = 210;
const SPRING = { tension: 180, friction: 22, useNativeDriver: true };

export const HomeStateOnline: React.FC<Props> = React.memo(({ onDisconnect, onCenterMap, loading, onOpenSupportChat, onTriggerSOS }) => {
  const insets = useSafeAreaInsets();
  const { totalEarnings, totalTrips, totalHours } = useOrderStore();
  const authUser = useAuthStore(state => state.authUser);
  const supportChannelId = authUser?.userId ? `support-${authUser.userId}` : '';
  const unreadSupportCount = useChatStore(state => supportChannelId ? (state.unreadByOrder[supportChannelId] ?? 0) : 0);

  // Selecciona una frase aleatoria cada vez que el componente se monta (al conectarse)
  const [quote] = useState(() => VIP_PHRASES[Math.floor(Math.random() * VIP_PHRASES.length)]);

  const translateY = useRef(new Animated.Value(0)).current;
  const isCollapsed = useRef(false);
  const dragStartY = useRef(0);
  const [showSafetyModal, setShowSafetyModal] = useState(false);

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

  // Desvanece el contenido colapsable (estadísticas y botón) mientras se arrastra hacia abajo
  const contentOpacity = translateY.interpolate({
    inputRange: [0, COLLAPSED_OFFSET * 0.5],
    outputRange: [1, 0],
    extrapolate: 'clamp',
  });

  return (
    <View style={[StyleSheet.absoluteFill, styles.wrapper]} pointerEvents="box-none">




      {/* BOTÓN RECENTRAR GPS ("Mi ubicación") */}
      <TouchableOpacity
        style={[styles.floatingPillBtn, { top: insets.top + 14 }]}
        onPress={onCenterMap}
        activeOpacity={0.7}
      >
        <Icon name="locate-outline" size={18} color="#2563eb" />
        <Text style={styles.floatingPillText}>Mi ubicación</Text>
      </TouchableOpacity>

      {/* BOTÓN ESCUDO DE SEGURIDAD (Solo ícono) */}
      <TouchableOpacity
        style={[styles.floatingCircleBtn, { top: insets.top + 68 }]}
        onPress={() => setShowSafetyModal(true)}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel="Centro de seguridad"
      >
        <Icon name="shield-checkmark" size={22} color="#2563eb" />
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

          <View style={styles.statusRow}>
            <View style={styles.carIconBox}>
              <MaterialCommunityIcons name="steering" size={32} color="#ffffff" />
            </View>
            <View style={styles.statusTextCol}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={styles.statusTitle}>Buscando viajes...</Text>
                <ActivityIndicator size="small" color="#22c55e" />
              </View>
              <Text style={styles.statusSub}>{quote}</Text>
            </View>
          </View>
        </View>

        {/* Contenido Colapsable (Estadísticas y Botón Desconectar) */}
        <Animated.View style={[styles.collapsibleContent, { opacity: contentOpacity }]}>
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

          <TouchableOpacity
            style={styles.disconnectButton}
            onPress={onDisconnect}
            disabled={loading}
            activeOpacity={0.85}
          >
            {loading ? (
              <ActivityIndicator color="#ef4444" size="small" />
            ) : (
              <>
                <Icon name="power" size={20} color="#ef4444" style={styles.buttonIcon} />
                <Text style={styles.buttonText}>DESCONECTAR</Text>
              </>
            )}
          </TouchableOpacity>
        </Animated.View>
      </Animated.View>

      {/* MODAL CENTRO DE SEGURIDAD */}
      <Modal
        visible={showSafetyModal}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setShowSafetyModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.safetyModalContainer, { paddingBottom: Math.max(insets.bottom, 24) }]}>
            {/* Header del Modal */}
            <View style={styles.modalHeader}>
              <View style={styles.modalHeaderLeft}>
                <View style={styles.shieldIconBg}>
                  <Icon name="shield-checkmark" size={24} color="#3b82f6" />
                </View>
                <Text style={styles.modalTitle}>Centro de Seguridad</Text>
              </View>
              <TouchableOpacity onPress={() => setShowSafetyModal(false)} style={styles.closeModalBtn}>
                <Icon name="close" size={24} color="#64748b" />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalSubtitle}>
              Herramientas de protección activa para tu tranquilidad en cada viaje.
            </Text>

            {/* Opciones de Seguridad */}
            <View style={styles.safetyOptionsList}>

              {/* 1. Botón 911 Emergencias */}
              <TouchableOpacity
                style={[styles.safetyOptionCard, styles.emergencyCard]}
                onPress={() => {
                  Alert.alert(
                    "Activar SOS 911",
                    "¿Estás seguro de que deseas activar la alerta SOS de emergencia?",
                    [
                      { text: "Cancelar", style: "cancel" },
                      { 
                        text: "Activar", 
                        style: "destructive", 
                        onPress: () => {
                          console.log("Activando SOS 911...");
                          setShowSafetyModal(false);
                          onTriggerSOS?.();
                        } 
                      }
                    ]
                  );
                }}
                activeOpacity={0.8}
              >
                <View style={[styles.optionIconBox, styles.emergencyIconBox]}>
                  <Icon name="call" size={22} color="#ef4444" />
                </View>
                <View style={styles.optionTextContainer}>
                  <Text style={[styles.optionTitle, styles.emergencyTitle]}>Activar SOS 911</Text>
                  <Text style={styles.optionDescription}>Asistencia policial y médica inmediata</Text>
                </View>
                <Icon name="chevron-forward" size={20} color="#ef4444" />
              </TouchableOpacity>

              {/* 2. Soporte GO DELUXE 24/7 */}
              <TouchableOpacity
                style={styles.safetyOptionCard}
                onPress={() => {
                  setShowSafetyModal(false);
                  onOpenSupportChat?.();
                }}
                activeOpacity={0.8}
              >
                <View style={[styles.optionIconBox, { backgroundColor: '#eff6ff' }]}>
                  <Icon name="headset" size={22} color="#3b82f6" />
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
                <Icon name="chevron-forward" size={20} color="#64748b" />
              </TouchableOpacity>

            </View>
          </View>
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
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 8,
    zIndex: 10,
    gap: 8,
  },
  floatingPillText: {
    color: '#334155',
    fontWeight: '700',
    fontSize: 13,
    letterSpacing: 0.3,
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
    borderWidth: 1,
    borderColor: '#E2E8F0',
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
    paddingHorizontal: 24,
    paddingTop: 16,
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
    marginBottom: 20,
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
  disconnectButton: {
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

  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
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
    shadowOpacity: 0.2,
    shadowRadius: 24,
    elevation: 30,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  modalHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  shieldIconBg: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#eff6ff',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 14,
  },
  modalTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: '#0f172a',
    letterSpacing: -0.4,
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
    gap: 14,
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
    backgroundColor: '#fef2f2',
    borderColor: '#fee2e2',
    borderWidth: 1.5,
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
    backgroundColor: '#fee2e2',
  },
  optionTextContainer: {
    flex: 1,
    marginRight: 12,
  },
  optionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 3,
  },
  emergencyTitle: {
    color: '#ef4444',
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
});
