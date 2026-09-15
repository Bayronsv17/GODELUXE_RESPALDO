import { AppAlert as Alert } from '../../store/useAppDialogStore';
import React, { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Linking,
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
  onOpenSupport?: () => void;
  unreadSupportCount?: number;
}

export const SafetyCenterSheet = React.memo(function SafetyCenterSheet({
  visible,
  onClose,
  onOpenSupport,
  unreadSupportCount = 0,
}: SafetyCenterSheetProps) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const translateY = useRef(new Animated.Value(420)).current;
  const dialingRef = useRef(false);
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
    };
  }, [translateY]);

  useEffect(() => {
    reduceMotionRef.current = reduceMotion;
  }, [reduceMotion]);

  useEffect(() => {
    if (!visible) {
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

  const callEmergency = async () => {
    if (dialingRef.current) return;
    dialingRef.current = true;
    try {
      await Linking.openURL('tel:911');
    } catch {
      dismissSheet(() => Alert.alert(
        t('safetyCenter.callErrorTitle', 'Could not open the dialer'),
        t('safetyCenter.callErrorMessage', 'Open your phone app and dial 911.'),
      ));
    } finally {
      dialingRef.current = false;
    }
  };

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
            <ScrollView
              style={styles.scroll}
              contentContainerStyle={styles.scrollContent}
              showsVerticalScrollIndicator={false}
              bounces={false}
            >

            <View style={styles.header}>
              <View style={styles.headerCopy}>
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
                onPress={callEmergency}
                activeOpacity={0.78}
                accessibilityRole="button"
                accessibilityLabel={t('safetyCenter.sosTitle', 'Call 911')}
                accessibilityHint={t('safetyCenter.sosHint', 'Opens the phone dialer with 911 ready to call')}
              >
                <View style={[styles.actionIcon, styles.emergencyIcon]}>
                  <AppIcon name="call" size={23} color={P.error} testID="safety-icon-call" />
                </View>
                <View style={styles.actionCopy}>
                  <Text style={[styles.actionTitle, styles.emergencyTitle]}>{t('safetyCenter.sosTitle', 'Call 911')}</Text>
                  <Text style={styles.actionDescription}>{t('safetyCenter.sosDescription', 'Open the dialer to call emergency services.')}</Text>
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

    </>
  );
});

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(12,14,16,0.45)',
  },
  sheet: {
    backgroundColor: P.background,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 20,
    overflow: 'hidden',
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.1,
    shadowRadius: 18,
    elevation: 24,
  },
  scroll: {
    flexShrink: 1,
  },
  scrollContent: {
    paddingBottom: 4,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerCopy: {
    flex: 1,
    paddingRight: 12,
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
});
