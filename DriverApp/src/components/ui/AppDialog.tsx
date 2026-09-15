import React from 'react';
import { Modal, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppButton } from './AppButton';
import { AppIcon } from './AppIcon';
import { DRIVER_UI as P } from './driverUiTheme';

export type DialogTone = 'neutral' | 'success' | 'warning' | 'danger';
export type DialogAction = {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'danger';
  disabled?: boolean;
  loading?: boolean;
  testID?: string;
  accessibilityLabel?: string;
  accessibilityHint?: string;
};

const tones = {
  neutral: { icon: 'info-outline', color: P.textSecondary },
  success: { icon: 'check-circle-outline', color: P.success },
  warning: { icon: 'warning-amber', color: P.warning },
  danger: { icon: 'error-outline', color: P.error },
};

type Props = {
  visible: boolean;
  title?: string;
  message?: string;
  icon?: string;
  tone?: DialogTone;
  actions?: DialogAction[];
  onDismiss?: () => void;
  children?: React.ReactNode;
  testID?: string;
  overlayTestID?: string;
  // Stripe owns its native presentation; its progress surface stays in the React tree.
  presentation?: 'modal' | 'overlay';
};

export function AppDialog({ visible, title, message, icon, tone = 'neutral', actions = [], onDismiss,
  children, testID, overlayTestID, presentation = 'modal' }: Props) {
  const insets = useSafeAreaInsets();
  const { height, width, fontScale = 1 } = useWindowDimensions();
  const buttonWidth = (Math.min(width - 48, 340) - 48) / 2;
  const inlineActions = actions.length === 2 && fontScale <= 1.25
    && actions.every(action => action.label.length * 7 * fontScale < buttonWidth - 16);
  if (!visible) return null;
  const content = (
    <View testID={overlayTestID} style={[
      styles.backdrop,
      presentation === 'overlay' && styles.inlineOverlay,
      { paddingTop: (insets.top || 0) + 16, paddingBottom: (insets.bottom || 0) + 16,
        paddingHorizontal: width < 360 ? 16 : 24 },
    ]}>
      <View testID={testID} style={[styles.card, { maxHeight: height - (insets.top || 0) - (insets.bottom || 0) - 32 }]}
        accessibilityViewIsModal accessibilityLabel={title}>
        <ScrollView bounces={false} style={styles.scroll} contentContainerStyle={styles.scrollContent}>
          <View style={styles.body}>
            {!!title && <View style={styles.heading}>
              <AppIcon name={icon || tones[tone].icon} size={22} color={tones[tone].color} />
              <Text accessibilityRole="header" style={styles.title}>{title}</Text>
            </View>}
            {!!message && <Text style={styles.message}>{message}</Text>}
            {children}
          </View>
          {actions.length > 0 && <View style={[styles.actions, inlineActions && styles.actionsInline]}>
            {actions.map((action, index) => (
              <AppButton key={`${index}:${action.label}`} title={action.label} onPress={action.onPress}
                variant={action.variant || 'primary'} disabled={action.disabled} loading={action.loading}
                testID={action.testID} fullWidth multiline
                accessibilityLabel={action.accessibilityLabel}
                accessibilityHint={action.accessibilityHint}
                style={[
                  styles.button,
                  inlineActions && styles.buttonInline,
                  action.variant === 'secondary' && styles.secondary,
                  action.variant === 'danger' && !action.disabled && styles.danger,
                ]}
                textStyle={[styles.buttonText, action.variant === 'danger' && styles.dangerText]} />
            ))}
          </View>}
        </ScrollView>
      </View>
    </View>
  );
  if (presentation === 'overlay') return content;
  return <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={onDismiss || (() => {})}>{content}</Modal>;
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: 'rgba(12,14,16,0.45)' },
  inlineOverlay: { ...StyleSheet.absoluteFillObject, zIndex: 20 },
  card: { width: '100%', maxWidth: 340, backgroundColor: P.surface, borderRadius: 18, overflow: 'hidden',
    elevation: 8, shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.14, shadowRadius: 14 },
  scroll: { flexShrink: 1 },
  scrollContent: { flexGrow: 0 },
  body: { padding: 20, gap: 12 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { flex: 1, color: P.text, fontSize: 19, fontWeight: '700', letterSpacing: -0.3 },
  message: { color: P.textSecondary, fontSize: 14, lineHeight: 20 },
  actions: { paddingHorizontal: 20, paddingBottom: 18, gap: 8 },
  actionsInline: { flexDirection: 'row-reverse' },
  button: { minHeight: 44, paddingVertical: 11, paddingHorizontal: 8, borderRadius: 10 },
  buttonInline: { flex: 1, width: undefined },
  buttonText: { fontSize: 14, fontWeight: '700' },
  secondary: { backgroundColor: '#F3F3F3' },
  danger: { backgroundColor: '#FBEDEC' },
  dangerText: { color: P.error },
});
