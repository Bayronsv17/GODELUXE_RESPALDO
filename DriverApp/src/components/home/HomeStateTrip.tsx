import React, { useState, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Pressable,
  ActivityIndicator,
  ScrollView,
  useWindowDimensions,
} from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  cancelAnimation,
  Easing,
  runOnJS,
  ReduceMotion,
} from 'react-native-reanimated';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { T } from '../../theme/typography';
import { C } from '../../theme/colors';
import { L } from '../../theme/layout';
import Icon from 'react-native-vector-icons/Ionicons';
import { useTranslation } from 'react-i18next';
import { Order } from '../../types';
import { useChatStore } from '../../store/useChatStore';
import { useAuthStore } from '../../store/useAuthStore';
import { AppIcon } from '../ui/AppIcon';
import { SafetyCenterSheet } from './SafetyCenterSheet';

interface Props {
  order: Order;
  instructionTitle: string;
  remainingDistance: string;
  nextManeuverDistance?: string | null;
  isRouteUpdating?: boolean;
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
}

export const HomeStateTrip: React.FC<Props> = React.memo(
  ({
    order,
    instructionTitle,
    remainingDistance,
    nextManeuverDistance,
    isRouteUpdating = false,
    instructionIcon,
    onComplete,
    onArrived,
    onStart,
    onContact,
    onCancel,
    onNavigate,
    onCenterMap,
    status,
    onOpenSupportChat,
  }) => {
    const { t } = useTranslation();
    const insets = useSafeAreaInsets();
    const { width, height, fontScale } = useWindowDimensions();
    const [showSafetyModal, setShowSafetyModal] = useState(false);
    const [isProcessing, setIsProcessing] = useState(false);
    const [detailsExpanded, setDetailsExpanded] = useState(true);
    const detailsHeight = useSharedValue(0);
    const measuredDetails = useSharedValue(0);
    const dragStart = useSharedValue(0);
    const expanded = useSharedValue(true);
    const dragging = useSharedValue(false);
    const detailsStyle = useAnimatedStyle(() => ({
      height: detailsHeight.value,
      overflow: 'hidden',
    }));
    const snapDetails = useCallback(
      (open: boolean) => {
        expanded.value = open;
        setDetailsExpanded(open);
        detailsHeight.value = withTiming(open ? measuredDetails.value : 0, {
          duration: 180,
          easing: Easing.out(Easing.cubic),
          reduceMotion: ReduceMotion.System,
        });
      },
      [detailsHeight, measuredDetails, expanded],
    );
    const detailsGesture = useMemo(() => {
      const pan = Gesture.Pan().withTestId('trip-panel-pan')
        .minDistance(4)
        .onStart(() => {
          cancelAnimation(detailsHeight);
          dragging.value = true;
          dragStart.value = detailsHeight.value;
        })
        .onUpdate(event => {
          detailsHeight.value = Math.max(
            0,
            Math.min(
              measuredDetails.value,
              dragStart.value - event.translationY,
            ),
          );
        })
        .onEnd(event => {
          const open =
            Math.abs(event.velocityY) > 300
              ? event.velocityY < 0
              : detailsHeight.value > measuredDetails.value / 2;
          expanded.value = open;
          detailsHeight.value = withTiming(open ? measuredDetails.value : 0, {
            duration: 180,
            easing: Easing.out(Easing.cubic),
            reduceMotion: ReduceMotion.System,
          });
          runOnJS(setDetailsExpanded)(open);
        })
        .onFinalize(() => {
          dragging.value = false;
          detailsHeight.value = withTiming(
            expanded.value ? measuredDetails.value : 0,
            {
              duration: 180,
              easing: Easing.out(Easing.cubic),
              reduceMotion: ReduceMotion.System,
            },
          );
        });
      const tap = Gesture.Tap().onEnd((_, success) => {
        if (success) runOnJS(snapDetails)(!expanded.value);
      });
      return Gesture.Race(pan, tap);
    }, [
      detailsHeight,
      measuredDetails,
      dragStart,
      expanded,
      dragging,
      snapDetails,
    ]);
    const isNarrowScreen = width < 360 || fontScale > 1.3;
    const shouldStackNavigationMeta =
      width < 360 || fontScale > 1.1 || status === 'ARRIVED';

    const handleAction = async (actionFn: () => Promise<void> | void) => {
      if (isProcessing) return;
      setIsProcessing(true);
      try {
        await actionFn();
      } finally {
        setIsProcessing(false);
      }
    };

    const unreadCount = useChatStore(
      state => state.unreadByOrder[order.id] ?? 0,
    );
    const markRead = useChatStore(state => state.markRead);
    const authUser = useAuthStore(state => state.authUser);
    const supportChannelId = authUser?.userId
      ? `support-${authUser.userId}`
      : '';
    const unreadSupportCount = useChatStore(state =>
      supportChannelId ? state.unreadByOrder[supportChannelId] ?? 0 : 0,
    );
    const isPickupPhase =
      status === 'PICKING_UP_CLIENT' || status === 'ACCEPTED';
    const canCancelTrip = status !== 'STARTED';
    const phaseLabel = isPickupPhase
      ? t('trip.pickupPassenger', 'Pick up passenger')
      : status === 'ARRIVED'
      ? t('trip.passengerBoarding', 'Passenger boarding')
      : t('trip.onTrip', 'On trip');
    const nextActionLabel = isPickupPhase
      ? t('trip.goToPickup', 'Head to the pickup point')
      : status === 'ARRIVED'
      ? t('trip.confirmBoarded', 'Confirm when the passenger boards')
      : t('trip.takeToDestination', 'Take the passenger to destination');
    const navigationTitle =
      status === 'ARRIVED'
        ? t('trip.confirmBoarded', 'Confirm when the passenger boards')
        : isRouteUpdating
        ? t('trip.routeUpdating', 'Route updating...')
        : instructionTitle || nextActionLabel;
    const nextManeuverLabel =
      status !== 'ARRIVED' && nextManeuverDistance
        ? `${t('trip.nextManeuver', 'Next maneuver')}: ${nextManeuverDistance}`
        : null;

    const handleContact = () => {
      markRead(order.id); // limpiar badge al abrir el chat
      onContact();
    };

    const mainAction = isPickupPhase
      ? {
          onPress: onArrived,
          icon: 'location-outline',
          label: t('trip.arrived', 'I ARRIVED'),
          accessibilityLabel: t('trip.markArrived', 'Mark arrival'),
        }
      : status === 'ARRIVED'
      ? {
          onPress: onStart,
          icon: 'arrow-forward-outline',
          label: t('trip.startTrip', 'START TRIP'),
          accessibilityLabel: t('trip.startTripLabel', 'Start trip'),
        }
      : {
          onPress: onComplete,
          icon: 'flag-outline',
          label: t('trip.finish', 'FINISH'),
          accessibilityLabel: t('trip.finishTripLabel', 'Finish trip'),
        };

    const renderMainButton = () => (
      <Pressable
        style={({ pressed }) => [
          styles.mainButton,
          isNarrowScreen && styles.fullWidthActionButton,
          pressed && styles.mainButtonPressed,
          isProcessing && styles.mainButtonDisabled,
        ]}
        onPress={() => handleAction(mainAction.onPress)}
        disabled={isProcessing}
        accessibilityRole="button"
        accessibilityLabel={mainAction.accessibilityLabel}
        accessibilityState={{ disabled: isProcessing, busy: isProcessing }}
      >
        {isProcessing ? (
          <ActivityIndicator color="#17191C" />
        ) : (
          <Icon
            name={mainAction.icon}
            size={22}
            color="#17191C"
            accessible={false}
          />
        )}
        <Text style={styles.buttonText} numberOfLines={2}>
          {mainAction.label}
        </Text>
      </Pressable>
    );

    return (
      <View style={styles.container}>
        <View
          style={[
            styles.navCard,
            shouldStackNavigationMeta && styles.navCardCompact,
            { top: insets.top + 4 },
          ]}
        >
          <View style={styles.navigationBody}>
            <View style={styles.iconContainer}>
              <Icon
                name={status === 'ARRIVED' ? 'person-outline' : instructionIcon}
                size={28}
                color="#F5C542"
              />
            </View>
            <View style={styles.navTextContainer} accessible={false}>
              <View
                testID="trip-navigation-meta"
                style={[
                  styles.navMetaRow,
                  shouldStackNavigationMeta && styles.navMetaRowStacked,
                ]}
              >
                <Text
                  style={styles.phasePill}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.82}
                  accessible={false}
                >
                  {phaseLabel}
                </Text>
                <Text
                  testID="trip-navigation-distance"
                  style={styles.navDistance}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.82}
                  accessible={false}
                >
                  {remainingDistance}
                </Text>
              </View>
              <Text
                style={styles.navTitle}
                numberOfLines={2}
                accessible={false}
              >
                {navigationTitle}
              </Text>
              {nextManeuverLabel && (
                <Text
                  style={styles.navManeuver}
                  numberOfLines={1}
                  accessible={false}
                >
                  {nextManeuverLabel}
                </Text>
              )}
            </View>
          </View>
        </View>

        {/* BOTÓN RECENTRAR GPS ("Mi ubicación" - Solo ícono en viaje) */}
        <SafetyCenterSheet
          visible={showSafetyModal}
          onClose={() => setShowSafetyModal(false)}
          onOpenSupport={onOpenSupportChat}
          unreadSupportCount={unreadSupportCount}
        />

        <Animated.View
          testID="trip-panel-group"
          pointerEvents="box-none"
          style={styles.panelGroup}
        >
          <TouchableOpacity
            style={[styles.floatingCircleBtnGPS, { top: -116 }]}
            onPress={onCenterMap}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={t('trip.myLocation', 'My location')}
          >
            <Icon
              name="navigate"
              size={20}
              color="#111111"
              style={{ transform: [{ rotate: '45deg' }] }}
            />
          </TouchableOpacity>

          {/* BOTÓN ESCUDO DE SEGURIDAD (Solo ícono) */}
          <TouchableOpacity
            style={[styles.floatingCircleBtn, { top: -58 }]}
            onPress={() => setShowSafetyModal(true)}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={t('safetyCenter.title', 'Safety center')}
          >
            <AppIcon
              name="health-and-safety"
              size={22}
              color="#111111"
              testID="trip-safety-icon"
            />
            {unreadSupportCount > 0 && (
              <View style={styles.badgeContainer}>
                <Text style={styles.supportBadgeText}>
                  {unreadSupportCount}
                </Text>
              </View>
            )}
          </TouchableOpacity>

          {/* Trip Info Card (Bottom) */}
          <View style={[styles.bottomCard, { maxHeight: height * 0.53 }]}>
            <GestureDetector gesture={detailsGesture}>
              <View
                collapsable={false}
                testID="trip-details-toggle"
                style={styles.detailsToggle}
                onAccessibilityTap={() => snapDetails(!expanded.value)}
                accessibilityRole="button"
                accessibilityLabel={
                  detailsExpanded
                    ? t('trip.collapseDetails', 'Ocultar detalles')
                    : t('trip.expandDetails', 'Ver detalles del viaje')
                }
                accessibilityState={{ expanded: detailsExpanded }}
              >
                <View style={styles.dragHandle} />
              </View>
            </GestureDetector>
            <ScrollView
              bounces={false}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={[
                styles.cardContent,
                { paddingBottom: insets.bottom },
              ]}
            >
              <View style={styles.riderRow}>
                <View style={styles.riderInfo}>
                  <View style={styles.avatar}>
                    <Text style={styles.avatarInitial}>
                      {(
                        order.passengerUsername ||
                        t('trip.userFallback', 'User')
                      )
                        .trim()
                        .charAt(0)
                        .toUpperCase()}
                    </Text>
                  </View>
                  <View style={styles.riderTextWrap}>
                    <Text style={[T.label, styles.riderLabel]}>
                      {t('trip.passenger', 'Passenger')}
                    </Text>
                    <Text
                      style={[T.h3, styles.riderName]}
                      numberOfLines={1}
                      ellipsizeMode="tail"
                    >
                      {order.passengerUsername ||
                        t('trip.userFallback', 'User')}
                    </Text>
                  </View>
                </View>
                <View style={styles.contactButtonWrap}>
                  <TouchableOpacity
                    activeOpacity={0.65}
                    style={styles.contactButton}
                    onPress={handleContact}
                    accessibilityRole="button"
                    accessibilityLabel={t(
                      'trip.contactPassenger',
                      'Contact passenger',
                    )}
                    accessibilityHint={t(
                      'trip.contactPassengerHint',
                      'Open chat with the passenger',
                    )}
                  >
                    <Icon
                      name="chatbubble-ellipses"
                      size={24}
                      color={C.gold}
                      accessible={false}
                    />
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

              <Animated.View
                testID="trip-details-viewport"
                style={detailsStyle}
                pointerEvents={detailsExpanded ? 'auto' : 'none'}
                accessibilityElementsHidden={!detailsExpanded}
                importantForAccessibility={
                  detailsExpanded ? 'auto' : 'no-hide-descendants'
                }
              >
                <View
                  style={{ position: 'absolute', left: 0, right: 0 }}
                  onLayout={event => {
                    const nextHeight = event.nativeEvent.layout.height;
                    if (Math.abs(nextHeight - measuredDetails.value) < 1)
                      return;
                    measuredDetails.value = nextHeight;
                    if (expanded.value && !dragging.value)
                      detailsHeight.value = nextHeight;
                  }}
                >
                  <View testID="trip-details" style={styles.tripPlanCard}>
                    <View style={styles.tripPlanRow}>
                      <View style={[styles.tripDot, styles.pickupDot]} />
                      <View style={styles.tripPlanTextWrap}>
                        <Text style={styles.tripPlanLabel}>
                          {t('trip.pickup', 'Pickup')}
                        </Text>
                        <Text style={styles.tripPlanText} numberOfLines={2}>
                          {order.originAddress ||
                            t('trip.pickupPoint', 'Pickup point')}
                        </Text>
                      </View>
                    </View>
                    <View style={styles.tripConnector} />
                    <View style={styles.tripPlanRow}>
                      <View style={[styles.tripDot, styles.destinationDot]} />
                      <View style={styles.tripPlanTextWrap}>
                        <Text style={styles.tripPlanLabel}>
                          {t('trip.destination', 'Destination')}
                        </Text>
                        <Text style={styles.tripPlanText} numberOfLines={2}>
                          {order.destAddress ||
                            t('trip.destination', 'Destination')}
                        </Text>
                      </View>
                    </View>
                  </View>
                </View>
              </Animated.View>

              <View
                testID="trip-actions"
                style={[styles.actions, isNarrowScreen && styles.actionsNarrow]}
              >
                <Pressable
                  style={({ pressed }) => [
                    styles.navActionButton,
                    isNarrowScreen && styles.fullWidthActionButton,
                    pressed && styles.secondaryButtonPressed,
                  ]}
                  onPress={onNavigate}
                  accessibilityRole="button"
                  accessibilityLabel={t('trip.navigateLabel', 'Navigate')}
                  accessibilityHint={t(
                    'trip.navigateHint',
                    'Choose a GPS app to open the destination',
                  )}
                >
                  <Icon
                    name="navigate-outline"
                    size={21}
                    color="#17191C"
                    accessible={false}
                  />
                  <Text
                    style={styles.navActionText}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.82}
                    accessible={false}
                  >
                    {t('trip.navigate', 'NAVIGATE')}
                  </Text>
                </Pressable>

                {renderMainButton()}
              </View>

              {canCancelTrip && (
                <TouchableOpacity
                  activeOpacity={0.6}
                  style={[
                    styles.cancelTripButton,
                    isProcessing && styles.mainButtonDisabled,
                  ]}
                  disabled={isProcessing}
                  accessibilityState={{ disabled: isProcessing }}
                  onPress={onCancel}
                  accessibilityRole="button"
                  accessibilityLabel={t('trip.cancelTrip', 'Cancel trip')}
                >
                  <Icon name="close-circle-outline" size={18} color="#DC2626" />
                  <Text style={styles.cancelTripText}>
                    {t('trip.cancelTrip', 'Cancel trip')}
                  </Text>
                </TouchableOpacity>
              )}
            </ScrollView>
          </View>
        </Animated.View>
      </View>
    );
  },
);

const styles = StyleSheet.create({
  navigationBody: { flexDirection: 'row', alignItems: 'center' },
  cardContent: { paddingHorizontal: 16, paddingTop: 0 },
  detailsToggle: {
    minHeight: 32,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
  },
  dragHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#D4D5D1',
  },
  avatarInitial: { color: '#F5C542', fontSize: 22, fontWeight: '800' },
  container: {
    flex: 1,
  },
  navCard: {
    position: 'absolute',
    left: 12,
    right: 12,
    backgroundColor: '#17191C',
    borderRadius: 22,
    padding: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.24,
    shadowRadius: 10,
    elevation: 10,
    zIndex: 100,
  },
  navCardCompact: {
    paddingHorizontal: 14,
  },
  iconContainer: {
    width: 44,
    height: 48,
    borderRadius: 16,
    backgroundColor: '#292B2D',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10,
  },
  iconContainerTrip: {
    backgroundColor: '#2563eb',
  },
  iconContainerCompact: {
    width: 36,
    height: 36,
    marginRight: 8,
  },
  navTextContainer: {
    flex: 1,
    minWidth: 0,
  },
  navMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 3,
  },
  navMetaRowStacked: {
    alignItems: 'flex-start',
    flexDirection: 'column',
    gap: 3,
  },
  phasePill: {
    color: '#F5C542',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
    textTransform: 'uppercase',
    maxWidth: '100%',
  },
  navDistance: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '900',
    letterSpacing: -0.7,
    maxWidth: '100%',
  },
  navTitle: {
    color: '#FFFFFF',
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '700',
  },
  navManeuver: {
    color: '#BFC1C5',
    fontSize: 12,
    fontWeight: '500',
    marginTop: 5,
  },
  navDestination: {
    color: '#A1A1AA',
    fontSize: 13,
    fontWeight: '600',
    marginTop: 2,
  },
  panelGroup: { position: 'absolute', bottom: 0, left: 0, right: 0 },
  bottomCard: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    overflow: 'hidden',
    borderTopWidth: 3,
    borderColor: '#F5C542',
    elevation: 10,
  },
  riderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  riderInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    minWidth: 0,
    marginRight: L.spacing.md,
  },
  avatar: {
    width: 46,
    height: 46,
    borderRadius: 15,
    backgroundColor: '#17191C',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  riderLabel: {
    color: '#696C72',
    textTransform: 'uppercase',
    fontSize: 10,
    letterSpacing: 1.2,
  },
  riderName: {
    color: '#17191C',
    fontSize: 20,
    letterSpacing: -0.4,
  },
  riderTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  contactButtonWrap: {
    position: 'relative',
    flexShrink: 0,
  },
  contactButton: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: '#F5F4F0',
    borderWidth: 1,
    borderColor: '#E7E5DE',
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
  actionsNarrow: {
    flexDirection: 'column',
    alignItems: 'stretch',
  },
  tripPlanCard: {
    backgroundColor: '#F7F7F4',
    borderRadius: 18,
    padding: 14,
    marginBottom: 16,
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
    backgroundColor: '#F5C542',
    borderWidth: 2,
    borderColor: '#8A6914',
  },
  destinationDot: {
    backgroundColor: '#17191C',
    borderRadius: 2,
  },
  tripConnector: {
    width: 1,
    height: 10,
    backgroundColor: '#C9CBC7',
    marginLeft: 4,
    marginVertical: 3,
  },
  tripPlanTextWrap: {
    flex: 1,
  },
  tripPlanLabel: {
    color: '#686B70',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  tripPlanText: {
    color: '#202226',
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '600',
    marginTop: 3,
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
    minWidth: 0,
    minHeight: 48,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 16,
    backgroundColor: '#F5F5F2',
    borderWidth: 1,
    borderColor: '#DADBD6',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  fullWidthActionButton: {
    width: '100%',
    flex: 0,
  },
  navActionText: {
    color: '#17191C',
    fontWeight: '800',
    fontSize: 13,
    textAlign: 'center',
    flexShrink: 1,
  },
  mainButton: {
    flex: 1.2,
    minWidth: 0,
    minHeight: 48,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 16,
    backgroundColor: '#F5C542',
    flexDirection: 'row',
    gap: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  mainButtonPressed: {
    backgroundColor: '#DFB02E',
    transform: [{ scale: 0.98 }],
  },
  secondaryButtonPressed: { backgroundColor: '#E5E6E0' },
  mainButtonDisabled: {
    opacity: 0.5,
  },
  arrivedButton: {
    backgroundColor: '#F5C542',
    shadowColor: '#A07B18',
  },
  startButton: {
    backgroundColor: '#F5C542',
    shadowColor: '#A07B18',
  },
  completeButton: {
    backgroundColor: '#F5C542',
    shadowColor: '#A07B18',
  },
  buttonText: {
    color: '#17191C',
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '800',
    textAlign: 'center',
    flexShrink: 1,
  },
  cancelTripButton: {
    minHeight: 44,
    alignSelf: 'center',
    paddingHorizontal: 20,
    marginTop: 0,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  cancelTripText: {
    color: '#B42332',
    fontSize: 12,
    fontWeight: '600',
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
