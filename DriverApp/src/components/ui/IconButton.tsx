import React from 'react';
import { Pressable, PressableProps, StyleProp, StyleSheet, ViewStyle } from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { C } from '../../theme/colors';

type Props = Omit<PressableProps, 'style'> & {
  name: string;
  color?: string;
  backgroundColor?: string;
  size?: number;
  iconSize?: number;
  style?: StyleProp<ViewStyle>;
};

export function IconButton({
  name,
  color = C.textPrimary,
  backgroundColor = C.surface,
  size = 44,
  iconSize = 22,
  disabled,
  style,
  ...pressableProps
}: Props) {
  return (
    <Pressable
      {...pressableProps}
      accessibilityRole="button"
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      style={({ pressed }) => [
        styles.base,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor,
          opacity: disabled ? 0.45 : 1,
        },
        pressed && !disabled && styles.pressed,
        style,
      ]}
    >
      <Icon name={name} size={iconSize} color={color} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    transform: [{ scale: 0.96 }],
  },
});

export default IconButton;
