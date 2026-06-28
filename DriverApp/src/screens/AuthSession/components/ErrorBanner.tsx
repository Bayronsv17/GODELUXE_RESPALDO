import React from 'react';
import { Text, View } from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { C } from '../../../theme/colors';
import { styles } from '../styles';

type ErrorBannerProps = {
  message: string;
};

export function ErrorBanner({ message }: ErrorBannerProps) {
  if (!message) return null;

  return (
    <View style={styles.errorBanner}>
      <Icon name="alert-circle-outline" size={20} color={C.error} style={styles.errorIcon} />
      <Text style={styles.errorBannerText}>{message}</Text>
    </View>
  );
}
