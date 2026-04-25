import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { T } from '../../theme/typography';
import { C } from '../../theme/colors';
import { L } from '../../theme/layout';

interface Props {
  onConnect: () => void;
  loading?: boolean;
}

export const HomeStateOffline: React.FC<Props> = ({ onConnect, loading }) => {
  return (
    <View style={styles.container}>
      <View style={styles.content}>
        <Text style={[T.h3, styles.title]}>Estás desconectado</Text>
        <Text style={[T.small, styles.subtitle]}>
          Actívate para recibir viajes cercanos.
        </Text>
      </View>

      <View style={styles.bottomSection}>
        <TouchableOpacity
          style={styles.connectButton}
          onPress={onConnect}
          disabled={loading}
          activeOpacity={0.8}
        >
          <View style={styles.buttonInner}>
            <Text style={[T.h3, styles.buttonText]}>
              {loading ? 'CONECTANDO...' : 'CONECTARME'}
            </Text>
          </View>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: L.spacing.lg,
  },
  content: {
    marginTop: 50, // Subido ligeramente
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.85)', // Glassmorphism ligero
    paddingHorizontal: L.spacing.lg,
    paddingVertical: L.spacing.md,
    borderRadius: 20,
    alignSelf: 'center',
    width: '90%',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1, // Sombra más suave
    shadowRadius: 10,
    elevation: 3,
  },
  title: {
    color: C.textPrimary,
    textAlign: 'center',
    fontWeight: '800',
  },
  subtitle: {
    color: C.textSecond,
    textAlign: 'center',
    marginTop: 4,
    lineHeight: 18,
  },
  bottomSection: {
    position: 'absolute',
    bottom: L.spacing.lg + 10, 
    left: L.spacing.xl,
    right: L.spacing.xl,
  },
  connectButton: {
    backgroundColor: C.gold,
    borderRadius: 16, // Radio más moderno y compacto
    height: 56, // Altura estándar de botón premium
    width: '100%',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 6,
  },
  buttonInner: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  buttonText: {
    color: C.textOnGold,
    fontWeight: '700',
    letterSpacing: 1,
    fontSize: 16,
  },
});
