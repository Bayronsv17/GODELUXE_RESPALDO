import React, { useRef } from 'react';
import { Text, TextInput, TouchableOpacity, View } from 'react-native';
import { OTP_LENGTH } from '../constants';
import { styles } from '../styles';

type OtpCodeInputProps = {
  value: string;
  onChangeText: (value: string) => void;
};

export function OtpCodeInput({ value, onChangeText }: OtpCodeInputProps) {
  const inputRef = useRef<TextInput>(null);

  return (
    <TouchableOpacity
      activeOpacity={0.85}
      style={styles.otpContainer}
      onPress={() => inputRef.current?.focus()}
    >
      <View style={styles.otpSlots}>
        {Array.from({ length: OTP_LENGTH }, (_, index) => {
          const digit = value[index];
          const isActive = index === Math.min(value.length, OTP_LENGTH - 1);

          return (
            <View key={index} style={[styles.otpSlot, isActive && styles.otpSlotActive]}>
              <Text style={[styles.otpDigit, !digit && styles.otpDigitPlaceholder]}>
                {digit || '0'}
              </Text>
            </View>
          );
        })}
      </View>
      <TextInput
        ref={inputRef}
        style={styles.otpHiddenInput}
        value={value}
        onChangeText={onChangeText}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="sms-otp"
        maxLength={OTP_LENGTH}
        autoFocus
        caretHidden
      />
    </TouchableOpacity>
  );
}
