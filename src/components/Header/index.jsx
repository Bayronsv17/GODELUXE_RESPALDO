import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';
import styles from './styles';

const Header = ({ title, onBack, style, children }) => {
  const insets = useSafeAreaInsets();

  if (!title) {
    return onBack ? (
      <TouchableOpacity
        onPress={onBack}
        style={[styles.fabBackButton, { top: insets.top + 16 }]}
        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        activeOpacity={0.7}
      >
        <MaterialIcons name="arrow-back" size={28} color="#222" />
      </TouchableOpacity>
    ) : null;
  }
  return (
    <SafeAreaView edges={["top"]} style={[styles.safeArea, style]}>
      <View style={styles.headerContainer}>
        {onBack && (
          <TouchableOpacity onPress={onBack} style={styles.backButton} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <MaterialIcons name="arrow-back" size={28} color="#222" />
          </TouchableOpacity>
        )}
        <Text style={styles.title} numberOfLines={1}>{title}</Text>
        {children}
      </View>
    </SafeAreaView>
  );
};

export default Header;
