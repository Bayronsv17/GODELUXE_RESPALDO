import React, { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { AppIcon } from '../ui/AppIcon';
import { DRIVER_UI as P } from '../ui/driverUiTheme';

interface SafetyCenterSheetProps {
  visible: boolean;
  onClose: () => void;
  onConfirmSOS?: () => void;
  onOpenSupport?: () => void;
  unreadSupportCount?: number;
}

export const SafetyCenterSheet = React.memo(function SafetyCenterSheet({
  visible,
  onClose,
  onConfirmSOS,
  onOpenSupport,
  unreadSupportCount = 0,
}: SafetyCenterSheetProps) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const translateY = useRef(new Animated.Value(420)).current;
  const confirmScale = useRef(new Animated.Value(0.96)).current;
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  const reduceMotionRef = useRef(false);
  const closingRef = useRef(false);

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
      confirmScale.stopAnimation();
    };
  }, [confirmScale, translateY]);

  useEffect(() => {
    reduceMotionRef.current = reduceMotion;
  }, [reduceMotion]);

  useEffect(() => {
    if (!visible) {
      setConfirmVisible(false);
      closingRef.current = false;
      translateY.setValue(420);
      return;
    }

    closingRef.current = false;
    translateY.setValue(reduceMotion ? 0 : 420);
    if (!reduceMotion) {
      Animated.timing(translateY, {
        toValue: 0,
        duration: 260,
        easing: Easing.bezier(0.2, 0.8, 0.2, 1),
        useNativeDriver: true,
      }).start();
    }
  }, [reduceMotion, translateY, visible]);

  const dismissSheet = (afterClose?: () => void) => {
    if (closingRef.current) return;
    closingRef.current = true;
    const finish = () => {
      setConfirmVisible(false);
      onClose();
      afterClose?.();
    };

    if (reduceMotionRef.current) {
      finish();
      return;
    }

    Animated.timing(translateY, {
      toValue: 420,
      duration: 200,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => {
      closingRef.current = false;
      if (finished) finish();
    });
  };

  const openSOSConfirmation = () => {
    confirmScale.setValue(reduceMotionRef.current ? 1 : 0.96);
    setConfirmVisible(true);
    if (!reduceMotionRef.current) {
      Animated.timing(confirmScale, {
        toValue: 1,
        duration: 180,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    }
  };

  const closeSOSConfirmation = () => setConfirmVisible(false);
  const supportTitle = t('safetyCenter.supportTitle', 'GO DELUXE Support 24/7');

  return (
    <>
      <Modal visible={visible} transparent animationType="fade" onRequestClose={() => dismissSheet()}>
        <View style={styles.overlay} testID="safety-center-overlay">
          <Animated.View
            testID="safety-center-sheet"
            style={[
              styles.sheet,
              {
                maxHeight: Math.max(360, height - insets.top - 24),
                paddingBottom: Math.max(insets.bottom, 20),
                transform: [{ translateY }],
              },
            ]}
            accessibilityViewIsModal
          >
            <View style={styles.handle} />
            <ScrollView
              style={styles.scroll}
              contentContainerStyle={styles.scrollContent}
              showsVerticalScrollIndicator={false}
              bounces={false}
            >

            <View style={styles.header}>
              <View style={styles.headerCopy}>
                <View style={styles.eyebrowRow}>
                  <View style={styles.goldDot} />
                  <Text style={styles.eyebrow}>{t('safetyCenter.eyebrow', 'GO DELUXE · PROTECTION 24/7')}</Text>
                </View>
                <Text style={styles.title}>{t('safetyCenter.title', 'Safety center')}</Text>
              </View>
              <TouchableOpacity
                testID="safety-center-close"
                style={styles.closeButton}
                onPress={() => dismissSheet()}
                activeOpacity={0.72}
                accessibilityRole="button"
                accessibilityLabel={t('safetyCenter.close', 'Close safety center')}
              >
                <AppIcon name="close" size={24} color={P.text} testID="safety-icon-close" />
              </TouchableOpacity>
            </View>

            <Text style={styles.subtitle}>{t('safetyCenter.subtitle', 'Immediate help and priority support whenever you need it.')}</Text>

            <View style={styles.actionList}>
              <TouchableOpacity
                testID="safety-center-sos"
                style={[styles.actionRow, styles.emergencyRow]}
                onPress={openSOSConfirmation}
                activeOpacity={0.78}
                accessibilityRole="button"
                accessibilityLabel={t('safetyCenter.sosTitle', 'Activate SOS 911')}
                accessibilityHint={t('safetyCenter.sosHint', 'Opens an emergency confirmation')}
              >
                <View style={[styles.actionIcon, styles.emergencyIcon]}>
                  <AppIcon name="call" size={23} color={P.error} testID="safety-icon-call" />
                </View>
                <View style={styles.actionCopy}>
                  <Text style={[styles.actionTitle, styles.emergencyTitle]}>{t('safetyCenter.sosTitle', 'Activate SOS 911')}</Text>
                  <Text style={styles.actionDescription}>{t('safetyCenter.sosDescription', 'Share your location and alert the emergency team.')}</Text>
                </View>
                <AppIcon name="chevron-right" size={24} color={P.error} testID="safety-icon-sos-chevron" />
              </TouchableOpacity>

              <View style={styles.divider} />

              <TouchableOpacity
                testID="safety-center-support"
                style={styles.actionRow}
                onPress={() => dismissSheet(onOpenSupport)}
                activeOpacity={0.78}
                accessibilityRole="button"
                accessibilityLabel={unreadSupportCount > 0 ? `${supportTitle}, ${unreadSupportCount}` : supportTitle}
              >
                <View style={[styles.actionIcon, styles.supportIcon]}>
                  <AppIcon name="support-agent" size={24} color="#FFFFFF" testID="safety-icon-support" />
                  {unreadSupportCount > 0 && (
                    <View style={styles.unreadBadge} testID="safety-support-badge">
                      <Text style={styles.unreadBadgeText}>{Math.min(unreadSupportCount, 99)}</Text>
                    </View>
                  )}
                </View>
                <View style={styles.actionCopy}>
                  <Text style={styles.actionTitle}>{supportTitle}</Text>
                  <Text style={styles.actionDescription}>{t('safetyCenter.supportDescription', 'Priority help for incidents on the platform.')}</Text>
                </View>
                <AppIcon name="chevron-right" size={24} color={P.textSecondary} testID="safety-icon-support-chevron" />
              </TouchableOpacity>
            </View>
            </ScrollView>
          </Animated.View>
        </View>
      </Modal>

      <Modal visible={visible && confirmVisible} transparent animationType="fade" onRequestClose={closeSOSConfirmation}>
        <View style={styles.confirmOverlay} testID="sos-confirm-overlay">
          <Animated.View
            testID="sos-confirm-card"
            style={[styles.confirmCard, { transform: [{ scale: confirmScale }] }]}
            accessibilityViewIsModal
          >
            <View style={styles.confirmIcon}>
              <AppIcon name="health-and-safety" size={30} color={P.error} testID="safety-icon-confirm" />
            </View>
            <Text style={styles.confirmTitle}>{t('safetyCenter.confirmTitle', 'Activate emergency SOS?')}</Text>
            <Text style={styles.confirmMessage}>{t('safetyCenter.confirmMessage', 'Your live location and emergency details will be sent to the GO DELUXE safety team.')}</Text>
            <View style={styles.confirmActions}>
              <TouchableOpacity
                testID="sos-confirm-cancel"
                style={styles.cancelButton}
                onPress={closeSOSConfirmation}
                activeOpacity={0.78}
                accessibilityRole="button"
              >
                <Text style={styles.cancelText}>{t('safetyCenter.cancel', 'Cancel')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                testID="sos-confirm-activate"
                style={styles.activateButton}
                onPress={() => dismissSheet(onConfirmSOS)}
                activeOpacity={0.82}
                accessibilityRole="button"
              >
                <AppIcon name="call" size={19} color="#FFFFFF" testID="safety-icon-activate" />
                <Text style={styles.activateText}>{t('safetyCenter.activate', 'Activate SOS')}</Text>
              </TouchableOpacity>
            </View>
          </Animated.View>
        </View>
      </Modal>
    </>
  );
});

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(17, 17, 17, 0.52)',
  },
  sheet: {
    backgroundColor: P.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 8,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.1,
    shadowRadius: 18,
    elevation: 24,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: P.outline,
    alignSelf: 'center',
    marginBottom: 18,
  },
  scroll: {
    flexShrink: 1,
  },
  scrollContent: {
    paddingBottom: 4,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  headerCopy: {
    flex: 1,
    paddingRight: 12,
  },
  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 5,
  },
  goldDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#D4AF37',
    marginRight: 7,
  },
  eyebrow: {
    color: P.textSecondary,
    fontSize: 10,
    lineHeight: 14,
    fontWeight: '800',
    letterSpacing: 0.85,
  },
  title: {
    color: P.text,
    fontSize: 24,
    lineHeight: 30,
    fontWeight: '800',
    letterSpacing: -0.55,
  },
  closeButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: P.surfaceVariant,
  },
  subtitle: {
    color: P.textSecondary,
    fontSize: 14,
    lineHeight: 20,
    marginTop: 10,
    marginBottom: 20,
    maxWidth: 360,
  },
  actionList: {
    borderWidth: 1,
    borderColor: P.outlineVariant,
    borderRadius: 18,
    overflow: 'hidden',
    marginBottom: 4,
  },
  actionRow: {
    minHeight: 88,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 14,
    backgroundColor: P.surface,
  },
  emergencyRow: {
    backgroundColor: P.errorContainer,
  },
  actionIcon: {
    width: 46,
    height: 46,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 13,
  },
  emergencyIcon: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#F4C7C3',
  },
  supportIcon: {
    backgroundColor: P.primary,
  },
  actionCopy: {
    flex: 1,
    minWidth: 0,
    marginRight: 8,
  },
  actionTitle: {
    color: P.text,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '800',
    marginBottom: 3,
  },
  emergencyTitle: {
    color: P.error,
  },
  actionDescription: {
    color: P.textSecondary,
    fontSize: 12,
    lineHeight: 16,
  },
  divider: {
    height: 1,
    backgroundColor: P.outlineVariant,
    marginLeft: 73,
  },
  unreadBadge: {
    position: 'absolute',
    top: -5,
    right: -5,
    minWidth: 19,
    height: 19,
    borderRadius: 10,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: P.error,
    borderWidth: 2,
    borderColor: P.surface,
  },
  unreadBadgeText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '800',
  },
  confirmOverlay: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 22,
    backgroundColor: 'rgba(17, 17, 17, 0.7)',
  },
  confirmCard: {
    width: '100%',
    maxWidth: 420,
    borderRadius: 24,
    backgroundColor: P.surface,
    padding: 22,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.22,
    shadowRadius: 24,
    elevation: 28,
  },
  confirmIcon: {
    width: 56,
    height: 56,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: P.errorContainer,
    marginBottom: 18,
  },
  confirmTitle: {
    color: P.text,
    fontSize: 21,
    lineHeight: 27,
    fontWeight: '800',
    letterSpacing: -0.35,
  },
  confirmMessage: {
    color: P.textSecondary,
    fontSize: 14,
    lineHeight: 20,
    marginTop: 8,
    marginBottom: 22,
  },
  confirmActions: {
    flexDirection: 'row',
    gap: 10,
  },
  cancelButton: {
    minHeight: 50,
    flex: 1,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: P.outline,
    backgroundColor: P.surface,
  },
  cancelText: {
    color: P.text,
    fontSize: 14,
    fontWeight: '800',
  },
  activateButton: {
    minHeight: 50,
    flex: 1.35,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: P.error,
  },
  activateText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
});
