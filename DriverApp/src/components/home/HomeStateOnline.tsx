import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator } from 'react-native';
import { T } from '../../theme/typography';
import { C } from '../../theme/colors';
import { L } from '../../theme/layout';
import Icon from 'react-native-vector-icons/Ionicons';

interface Props {
  onDisconnect: () => void;
  loading?: boolean;
}

export const HomeStateOnline: React.FC<Props> = ({ onDisconnect, loading }) => {
  return (
    <View style={styles.container}>
      <View style={styles.statusBar}>
        <View style={styles.statusBadge}>
          <View style={styles.dot} />
          <Text style={[T.label, styles.statusText]}>BUSCANDO VIAJES...</Text>
        </View>
        <ActivityIndicator size="small" color={C.success} style={styles.loader} />
      </View>

      <TouchableOpacity
        style={styles.disconnectButton}
        onPress={onDisconnect}
        disabled={loading}
      >
        <Icon name="power-outline" size={20} color={C.error} />
        <Text style={[T.label, styles.disconnectText]}>DESCONECTARME</Text>
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'space-between',
    padding: L.spacing.lg,
    paddingBottom: L.spacing.xl * 2,
  },
  statusBar: {
    marginTop: 60,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'white',
    paddingHorizontal: L.spacing.md,
    paddingVertical: L.spacing.sm,
    borderRadius: 30,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 4,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: C.success,
    marginRight: 8,
  },
  statusText: {
    color: C.textPrimary,
    fontWeight: '700',
  },
  loader: {
    marginLeft: 10,
  },
  disconnectButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'white',
    paddingVertical: L.spacing.md,
    paddingHorizontal: L.spacing.lg,
    borderRadius: 30,
    borderWidth: 1.5,
    borderColor: C.error,
    alignSelf: 'center',
    width: '70%',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 4,
  },
  disconnectText: {
    color: C.error,
    marginLeft: 8,
    fontWeight: '800',
  },
});
