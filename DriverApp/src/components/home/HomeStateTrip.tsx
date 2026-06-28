import React, { useState, useRef } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Platform, Modal, Alert, Animated, Easing, ActivityIndicator } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { T } from '../../theme/typography';
import { C } from '../../theme/colors';
import { L } from '../../theme/layout';
import Icon from 'react-native-vector-icons/Ionicons';
import { useTranslation } from 'react-i18next';
import { Order } from '../../types';
import { useChatStore } from '../../store/useChatStore';
import { useAuthStore } from '../../store/useAuthStore';

interface Props {
  order: Order;
  instructionTitle: string;
  instructionDistance: string;
  instructionIcon: string;
  onComplete: () => Promise<void> | void;
  onArrived: () => Promise<void> | void;
  onStart: () => Promise<void> | void;
  onContact: () => void;
  onCancel: () => void;
  onNavigate: () => void;
  onOpenMenu: () => void;
  onCenterMap: () => void;
  status: string;
  onOpenSupportChat?: () => void;
  onTriggerSOS?: () => void;
}

export const HomeStateTrip: React.FC<Props> = React.memo(({
  order,
  instructionTitle,
  instructionDistance,
  instructionIcon,
  onComplete,
  onArrived,
  onStart,
  onContact,
  onCancel,
  onNavigate,
  onOpenMenu,
  onCenterMap,
  status,
  onOpenSupportChat,
  onTriggerSOS,
}) => {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [showSafetyModal, setShowSafetyModal] = useState(false);
  const safetySlideAnim = useRef(new Animated.Value(350)).current;
  const [isProcessing, setIsProcessing] = useState(false);
  const [bottomCardHeight, setBottomCardHeight] = useState(0);

  const handleAction = async (actionFn: () => Promise<void> | void) => {
    if (isProcessing) return;
    setIsProcessing(true);
    try {
      await actionFn();
    } finally {
      setIsProcessing(false);
    }
  };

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
  const unreadCount = useChatStore(state => state.unreadByOrder[order.id] ?? 0);
  const markRead = useChatStore(state => state.markRead);
  const authUser = useAuthStore(state => state.authUser);
  const supportChannelId = authUser?.userId ? `support-${authUser.userId}` : '';
  const unreadSupportCount = useChatStore(state => supportChannelId ? (state.unreadByOrder[supportChannelId] ?? 0) : 0);
  const isPickupPhase = status === 'PICKING_UP_CLIENT' || status === 'ACCEPTED';
  const canCancelTrip = status !== 'STARTED';
  const floatingBaseBottom = (bottomCardHeight || (canCancelTrip ? 390 : 330)) + 24;
  const phaseLabel = isPickupPhase ? t('trip.pickupPassenger', 'Pick up passenger') : status === 'ARRIVED' ? t('trip.passengerBoarding', 'Passenger boarding') : t('trip.onTrip', 'On trip');
  const destinationLabel = isPickupPhase
    ? (order.originAddress || t('trip.pickupPoint', 'Pickup point'))
    : (order.destAddress || t('trip.destination', 'Destination'));
  const nextActionLabel = isPickupPhase
    ? t('trip.goToPickup', 'Head to the pickup point')
    : status === 'ARRIVED'
      ? t('trip.confirmBoarded', 'Confirm when the passenger boards')
      : t('trip.takeToDestination', 'Take the passenger to destination');

  const handleContact = () => {
    markRead(order.id); // limpiar badge al abrir el chat
    onContact();
  };

  const renderMainButton = () => {
    switch (status) {
      case 'PICKING_UP_CLIENT':
      case 'ACCEPTED':
        return (
          <TouchableOpacity
            style={[styles.mainButton, styles.arrivedButton, isProcessing && styles.mainButtonDisabled]}
            onPress={() => handleAction(onArrived)}
            disabled={isProcessing}
            accessibilityRole="button"
            accessibilityLabel={t('trip.markArrived', 'Mark arrival')}
          >
            {isProcessing ? (
              <ActivityIndicator color="white" />
            ) : (
              <Text style={[T.h3, styles.buttonText]}>{t('trip.arrived', 'I ARRIVED')}</Text>
            )}
          </TouchableOpacity>
        );
      case 'ARRIVED':
        return (
          <TouchableOpacity
            style={[styles.mainButton, styles.startButton, isProcessing && styles.mainButtonDisabled]}
            onPress={() => handleAction(onStart)}
            disabled={isProcessing}
            accessibilityRole="button"
            accessibilityLabel={t('trip.startTripLabel', 'Start trip')}
          >
            {isProcessing ? (
              <ActivityIndicator color="white" />
            ) : (
              <Text style={[T.h3, styles.buttonText]}>{t('trip.startTrip', 'START TRIP')}</Text>
            )}
          </TouchableOpacity>
        );
      case 'STARTED':
      default:
        return (
          <TouchableOpacity
            style={[styles.mainButton, styles.completeButton, isProcessing && styles.mainButtonDisabled]}
            onPress={() => handleAction(onComplete)}
            disabled={isProcessing}
            accessibilityRole="button"
            accessibilityLabel={t('trip.finishTripLabel', 'Finish trip')}
          >
            {isProcessing ? (
              <ActivityIndicator color="white" />
            ) : (
              <Text style={[T.h3, styles.buttonText]}>{t('trip.finish', 'FINISH')}</Text>
            )}
          </TouchableOpacity>
        );
    }
  };

  return (
    <View style={styles.container}>
      <View style={[styles.navCard, { top: insets.top + 12 }]}>
        <TouchableOpacity
          style={styles.menuButton}
          onPress={onOpenMenu}
          accessibilityRole="button"
          accessibilityLabel={t('trip.openMenu', 'Open menu')}
        >
          <Text style={styles.menuIcon}>☰</Text>
        </TouchableOpacity>

        <View style={[styles.iconContainer, !isPickupPhase && styles.iconContainerTrip]} accessible={false}>
          <Icon name={instructionIcon} size={30} color="white" accessible={false} />
        </View>

        <View style={styles.navTextContainer} accessible={false}>
          <View style={styles.navMetaRow}>
            <Text style={styles.phasePill} accessible={false}>{phaseLabel}</Text>
            <Text style={styles.navDistance} accessible={false}>{instructionDistance}</Text>
          </View>
          <Text style={styles.navTitle} numberOfLines={1} accessible={false}>{nextActionLabel}</Text>
          <Text style={styles.navDestination} numberOfLines={1} accessible={false}>{destinationLabel}</Text>
        </View>
      </View>

      {/* BOTÓN RECENTRAR GPS ("Mi ubicación" - Solo ícono en viaje) */}
      <TouchableOpacity
        style={[styles.floatingCircleBtnGPS, { bottom: floatingBaseBottom + 58 }]}
        onPress={onCenterMap}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={t('trip.myLocation', 'My location')}
      >
        <Icon name="navigate" size={20} color="#111111" style={{ transform: [{ rotate: '45deg' }] }} />
      </TouchableOpacity>

      {/* BOTÓN ESCUDO DE SEGURIDAD (Solo ícono) */}
      <TouchableOpacity
        style={[styles.floatingCircleBtn, { bottom: floatingBaseBottom }]}
        onPress={openSafetyModal}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={t('trip.safetyCenter', 'Safety center')}
      >
        <Icon name="shield-checkmark" size={22} color="#111111" />
        {unreadSupportCount > 0 && (
          <View style={styles.badgeContainer}>
            <Text style={styles.supportBadgeText}>{unreadSupportCount}</Text>
          </View>
        )}
      </TouchableOpacity>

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
                  <Text style={styles.modalTitle}>{t('trip.safetyCenter', 'Safety center')}</Text>
                  <View style={styles.modalBadge}>
                    <View style={styles.activeDot} />
                    <Text style={styles.modalBadgeText}>{t('trip.safetySystem', 'VIP ASSISTANCE SYSTEM')}</Text>
                  </View>
                </View>
              </View>
              <TouchableOpacity onPress={closeSafetyModal} style={styles.closeModalBtn}>
                <Icon name="close" size={22} color="#0f172a" />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalSubtitle}>
              {t('trip.safetySubtitle', 'Active protection tools for your peace of mind on every trip.')}
            </Text>

            {/* Opciones de Seguridad */}
            <View style={styles.safetyOptionsList}>

              {/* 1. Botón 911 Emergencias */}
              <TouchableOpacity
                style={[styles.safetyOptionCard, styles.emergencyCard]}
                onPress={() => {
                  Alert.alert(
                    t('trip.activateSOS', 'Activate SOS 911'),
                    t('trip.activateSOSMessage', 'Are you sure you want to activate the emergency SOS alert?'),
                    [
                      { text: t('app.cancel', 'Cancel'), style: "cancel" },
                      {
                        text: t('trip.activate', 'Activate'),
                        style: "destructive",
                        onPress: () => {
                          void 0;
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
                  <Icon name="call" size={22} color="#ffffff" />
                </View>
                <View style={styles.optionTextContainer}>
                  <Text style={[styles.optionTitle, styles.emergencyTitle]}>{t('trip.activateSOS', 'Activate SOS 911')}</Text>
                  <Text style={styles.optionDescription}>{t('trip.sosDesc', 'Immediate police and medical assistance')}</Text>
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
                      <Text style={styles.supportBadgeText}>{unreadSupportCount}</Text>
                    </View>
                  )}
                </View>
                <View style={styles.optionTextContainer}>
                  <Text style={styles.optionTitle}>{t('trip.supportTitle', 'GO DELUXE Support 24/7')}</Text>
                  <Text style={styles.optionDescription}>{t('trip.supportDesc', 'Priority line for platform incidents')}</Text>
                </View>
                <Icon name="chevron-forward" size={20} color="#0f172a" />
              </TouchableOpacity>

            </View>
          </Animated.View>
        </View>
      </Modal>

      {/* Trip Info Card (Bottom) */}
      <View
        style={styles.bottomCard}
        onLayout={(event) => setBottomCardHeight(event.nativeEvent.layout.height)}
      >
        <View style={styles.riderRow}>
          <View style={styles.riderInfo}>
            <View style={styles.avatar}>
              <Icon name="person" size={20} color={C.textSecond} />
            </View>
            <View>
              <Text style={[T.label, styles.riderLabel]}>{t('trip.passenger', 'Passenger')}</Text>
              <Text style={[T.h3, styles.riderName]}>{order.passengerUsername || t('trip.userFallback', 'User')}</Text>
            </View>
          </View>
          <View style={styles.contactButtonWrap}>
            <TouchableOpacity
              style={styles.contactButton}
              onPress={handleContact}
              accessibilityRole="button"
              accessibilityLabel={t('trip.contactPassenger', 'Contact passenger')}
              accessibilityHint={t('trip.contactPassengerHint', 'Open chat with the passenger')}
            >
              <Icon name="chatbubble-ellipses" size={24} color={C.gold} accessible={false} />
            </TouchableOpacity>
            {unreadCount > 0 && (
              <View style={styles.badge}>
                <Text style={styles.badgeText}>
                  {unreadCount > 9 ? '9+' : unreadCount}
                </Text>
              </View>
            )}
          </View>
        </View>

        <View style={styles.tripPlanCard}>
          <View style={styles.tripPlanRow}>
            <View style={[styles.tripDot, styles.pickupDot]} />
            <View style={styles.tripPlanTextWrap}>
              <Text style={styles.tripPlanLabel}>{t('trip.pickup', 'Pickup')}</Text>
              <Text style={styles.tripPlanText} numberOfLines={1}>{order.originAddress || t('trip.pickupPoint', 'Pickup point')}</Text>
            </View>
          </View>
          <View style={styles.tripConnector} />
          <View style={styles.tripPlanRow}>
            <View style={[styles.tripDot, styles.destinationDot]} />
            <View style={styles.tripPlanTextWrap}>
              <Text style={styles.tripPlanLabel}>{t('trip.destination', 'Destination')}</Text>
              <Text style={styles.tripPlanText} numberOfLines={1}>{order.destAddress || t('trip.destination', 'Destination')}</Text>
            </View>
          </View>
        </View>

        <View style={styles.actions}>
          <TouchableOpacity
            style={styles.navActionButton}
            onPress={onNavigate}
            accessibilityRole="button"
            accessibilityLabel={t('trip.navigateLabel', 'Navigate')}
            accessibilityHint={t('trip.navigateHint', 'Open Google Maps navigation to the destination')}
          >
            <Icon name="navigate-circle-outline" size={24} color="white" accessible={false} />
            <Text style={styles.navActionText} accessible={false}>{t('trip.navigate', 'NAVIGATE')}</Text>
          </TouchableOpacity>

          {renderMainButton()}
        </View>

        {canCancelTrip && (
          <TouchableOpacity
            style={styles.cancelTripButton}
            onPress={onCancel}
            accessibilityRole="button"
            accessibilityLabel={t('trip.cancelTrip', 'Cancel trip')}
          >
            <Icon name="close-circle-outline" size={18} color="#DC2626" />
            <Text style={styles.cancelTripText}>{t('trip.cancelTrip', 'Cancel trip')}</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  navCard: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    backgroundColor: '#1C1C1E',
    paddingTop: 12, // Minimal padding now that it's not translucent
    paddingBottom: 14,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomLeftRadius: 20,
    borderBottomRightRadius: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 10,
    zIndex: 100,
  },
  menuButton: {
    width: 44,
    height: 44,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10,
    marginLeft: -10,
  },
  menuIcon: {
    color: '#FFFFFF',
    fontSize: 28,
    fontWeight: '300',
  },
  iconContainer: {
    width: 52,
    height: 52,
    borderRadius: 12,
    backgroundColor: '#34C759', // Green for action/go
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 16,
  },
  iconContainerTrip: {
    backgroundColor: '#2563eb',
  },
  navTextContainer: {
    flex: 1,
  },
  navMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 3,
  },
  phasePill: {
    backgroundColor: 'rgba(255,255,255,0.14)',
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    textTransform: 'uppercase',
  },
  navDistance: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '900',
  },
  navTitle: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  navDestination: {
    color: '#A1A1AA',
    fontSize: 13,
    fontWeight: '600',
    marginTop: 2,
  },
  bottomCard: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: 'white',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: L.spacing.lg,
    paddingBottom: Platform.OS === 'ios' ? 34 : 18, // Extra padding for home indicator
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.1,
    shadowRadius: 10,
    elevation: 10,
  },
  riderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: L.spacing.md,
  },
  riderInfo: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: C.bgSecondary,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: L.spacing.md,
  },
  riderLabel: {
    color: C.textSecond,
    textTransform: 'uppercase',
    fontSize: 10,
  },
  riderName: {
    color: C.textPrimary,
  },
  contactButtonWrap: {
    position: 'relative',
  },
  contactButton: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: C.goldMuted,
    justifyContent: 'center',
    alignItems: 'center',
  },
  badge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#FF3B30',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 4,
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
    lineHeight: 12,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: L.spacing.md,
  },
  tripPlanCard: {
    backgroundColor: '#F8FAFC',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    padding: 12,
    marginBottom: 14,
  },
  tripPlanRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  tripDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginRight: 10,
  },
  pickupDot: {
    backgroundColor: '#22C55E',
  },
  destinationDot: {
    backgroundColor: '#111827',
  },
  tripConnector: {
    width: 1.5,
    height: 14,
    backgroundColor: '#CBD5E1',
    marginLeft: 4,
    marginVertical: 3,
  },
  tripPlanTextWrap: {
    flex: 1,
  },
  tripPlanLabel: {
    color: '#94A3B8',
    fontSize: 10,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  tripPlanText: {
    color: '#0F172A',
    fontSize: 14,
    fontWeight: '700',
    marginTop: 1,
  },
  cancelButton: {
    width: 56,
    height: 56,
    borderRadius: 16,
    backgroundColor: C.bgSecondary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  navActionButton: {
    flex: 1,
    height: 56,
    borderRadius: 16,
    backgroundColor: '#2563eb', // Blue navigation color
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  navActionText: {
    color: 'white',
    fontWeight: '800',
    fontSize: 14,
  },
  mainButton: {
    flex: 1.2,
    height: 56,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 6,
    elevation: 4,
  },
  mainButtonDisabled: {
    opacity: 0.6,
  },
  arrivedButton: {
    backgroundColor: C.gold,
    shadowColor: C.gold,
  },
  startButton: {
    backgroundColor: '#111111',
    shadowColor: '#111111',
  },
  completeButton: {
    backgroundColor: '#111111',
    shadowColor: '#111111',
  },
  buttonText: {
    color: 'white',
    fontWeight: '800',
  },
  cancelTripButton: {
    height: 40,
    marginTop: 12,
    borderRadius: 16,
    backgroundColor: '#FEF2F2',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  cancelTripText: {
    color: '#DC2626',
    fontSize: 13,
    fontWeight: '800',
  },

  floatingCircleBtnGPS: {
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
    elevation: 20,
    zIndex: 20,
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
    elevation: 20,
    zIndex: 20,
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
    elevation: 20,
    zIndex: 20,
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
  supportBadgeText: {
    color: '#ffffff',
    fontSize: 9,
    fontWeight: '800',
  },
});
