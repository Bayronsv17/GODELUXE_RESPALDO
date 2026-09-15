import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  PressableProps,
  StyleProp,
  StyleSheet,
  Text,
  TextStyle,
  ViewStyle,
} from 'react-native';
import { C } from '../../theme/colors';

type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';
type ButtonSize = 'sm' | 'md' | 'lg';

type Props = Omit<PressableProps, 'style'> & {
  title: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  fullWidth?: boolean;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  multiline?: boolean;
};

const variantStyles: Record<ButtonVariant, { base: ViewStyle; pressed: ViewStyle; text: TextStyle; disabled: ViewStyle }> = {
  primary: {
    base: { backgroundColor: C.primary },
    pressed: { backgroundColor: C.primaryPressed, transform: [{ scale: 0.99 }] },
    text: { color: C.textOnGold },
    disabled: { backgroundColor: '#C7C7CC' },
  },
  secondary: {
    base: { backgroundColor: C.surfaceMuted },
    pressed: { backgroundColor: '#E5E5EA', transform: [{ scale: 0.99 }] },
    text: { color: C.textPrimary },
    disabled: { opacity: 0.55 },
  },
  danger: {
    base: { backgroundColor: C.danger },
    pressed: { backgroundColor: C.dangerPressed, transform: [{ scale: 0.99 }] },
    text: { color: C.textOnDanger },
    disabled: { backgroundColor: '#FFB3AE' },
  },
  ghost: {
    base: { backgroundColor: 'transparent' },
    pressed: { backgroundColor: C.surfaceMuted },
    text: { color: C.textPrimary },
    disabled: { opacity: 0.45 },
  },
};

const sizeStyles: Record<ButtonSize, ViewStyle> = {
  sm: { minHeight: 40, paddingHorizontal: 14, borderRadius: 12 },
  md: { minHeight: 48, paddingHorizontal: 18, borderRadius: 14 },
  lg: { minHeight: 54, paddingHorizontal: 22, borderRadius: 16 },
};

export function AppButton({
  title,
  variant = 'primary',
  size = 'md',
  loading = false,
  fullWidth = false,
  disabled,
  style,
  textStyle,
  multiline = false,
  ...pressableProps
}: Props) {
  const isDisabled = Boolean(disabled || loading);
  const palette = variantStyles[variant];

  return (
    <Pressable
      {...pressableProps}
      accessibilityRole="button"
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      style={({ pressed }) => [
        styles.base,
        sizeStyles[size],
        palette.base,
        fullWidth && styles.fullWidth,
        pressed && !isDisabled && palette.pressed,
        isDisabled && palette.disabled,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={palette.text.color} size="small" />
      ) : (
        <Text
          style={[styles.text, palette.text, textStyle]}
          numberOfLines={multiline ? undefined : 1}
          adjustsFontSizeToFit={!multiline}
          minimumFontScale={0.82}
        >
          {title}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
  },
  fullWidth: {
    width: '100%',
  },
  text: {
    fontSize: 15,
    fontWeight: '800',
    flexShrink: 1,
    textAlign: 'center',
  },
});

export default AppButton;
