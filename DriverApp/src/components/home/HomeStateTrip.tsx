import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { T } from '../../theme/typography';
import { C } from '../../theme/colors';
import { L } from '../../theme/layout';
import Icon from 'react-native-vector-icons/Ionicons';
import { Order } from '../../types';

interface Props {
  order: Order;
  instructionTitle: string;
  instructionDistance: string;
  instructionIcon: string;
  onComplete: () => void;
  onArrived: () => void;
  onStart: () => void;
  onContact: () => void;
  onCancel: () => void;
  onNavigate: () => void;
  status: string;
}

export const HomeStateTrip: React.FC<Props> = ({
  order,
  instructionTitle,
  instructionDistance,
  instructionIcon,
  onComplete,
  onArrived,
  onStart,
  onContact,
  onCancel,
  onNavigate,
  status,
}) => {
  const renderMainButton = () => {
    switch (status) {
      case 'PICKING_UP_CLIENT':
      case 'ACCEPTED':
        return (
          <TouchableOpacity
            style={[styles.mainButton, styles.arrivedButton]}
            onPress={onArrived}
            accessibilityRole="button"
            accessibilityLabel="Marcar llegada"
          >
            <Text style={[T.h3, styles.buttonText]}>YA LLEGUÉ</Text>
          </TouchableOpacity>
        );
      case 'ARRIVED':
        return (
          <TouchableOpacity
            style={[styles.mainButton, styles.startButton]}
            onPress={onStart}
            accessibilityRole="button"
            accessibilityLabel="Iniciar viaje"
          >
            <Text style={[T.h3, styles.buttonText]}>INICIAR VIAJE</Text>
          </TouchableOpacity>
        );
      case 'STARTED':
      default:
        return (
          <TouchableOpacity
            style={[styles.mainButton, styles.completeButton]}
            onPress={onComplete}
            accessibilityRole="button"
            accessibilityLabel="Finalizar viaje"
          >
            <Text style={[T.h3, styles.buttonText]}>FINALIZAR</Text>
          </TouchableOpacity>
        );
    }
  };

  return (
    <View style={styles.container}>
      {/* Navigation Card (Top) */}
      <View
        style={styles.navCard}
        accessible={true}
        accessibilityRole="text"
        accessibilityLabel={`${instructionTitle}, en ${instructionDistance}`}
      >
        <View style={styles.iconContainer} accessible={false}>
          <Icon name={instructionIcon} size={32} color="white" accessible={false} />
        </View>
        <View style={styles.navTextContainer} accessible={false}>
          <Text style={[T.h3, styles.navDistance]} accessible={false}>{instructionDistance}</Text>
          <Text style={[T.body, styles.navTitle]} numberOfLines={2} accessible={false}>{instructionTitle}</Text>
        </View>
      </View>

      {/* Trip Info Card (Bottom) */}
      <View style={styles.bottomCard}>
        <View style={styles.riderRow}>
          <View style={styles.riderInfo}>
            <View style={styles.avatar}>
              <Icon name="person" size={20} color={C.textSecond} />
            </View>
            <View>
              <Text style={[T.label, styles.riderLabel]}>Pasajero</Text>
              <Text style={[T.h3, styles.riderName]}>{order.passengerUsername || 'Usuario'}</Text>
            </View>
          </View>
          <TouchableOpacity
            style={styles.contactButton}
            onPress={onContact}
            accessibilityRole="button"
            accessibilityLabel="Contactar pasajero"
            accessibilityHint="Abre el chat con el pasajero"
          >
            <Icon name="chatbubble-ellipses" size={24} color={C.gold} accessible={false} />
          </TouchableOpacity>
        </View>

        <View style={styles.actions}>
          <TouchableOpacity
            style={styles.navActionButton}
            onPress={onNavigate}
            accessibilityRole="button"
            accessibilityLabel="Navegar"
            accessibilityHint="Abre la navegación en Google Maps hacia el destino"
          >
            <Icon name="navigate-circle-outline" size={24} color="white" accessible={false} />
            <Text style={styles.navActionText} accessible={false}>NAVEGAR</Text>
          </TouchableOpacity>
          
          {renderMainButton()}
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: L.spacing.md,
    justifyContent: 'space-between',
  },
  navCard: {
    marginTop: 50,
    backgroundColor: C.gold,
    borderRadius: 16,
    padding: L.spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 6,
  },
  iconContainer: {
    width: 60,
    height: 60,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.1)',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: L.spacing.md,
  },
  navTextContainer: {
    flex: 1,
  },
  navDistance: {
    color: 'white',
    fontWeight: '800',
  },
  navTitle: {
    color: 'rgba(255,255,255,0.9)',
  },
  bottomCard: {
    backgroundColor: 'white',
    borderRadius: 24,
    padding: L.spacing.lg,
    paddingBottom: L.spacing.xl,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.1,
    shadowRadius: 10,
    elevation: 10,
  },
  riderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: L.spacing.lg,
  },
  riderInfo: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: C.bgSecondary,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: L.spacing.md,
  },
  riderLabel: {
    color: C.textSecond,
    textTransform: 'uppercase',
    fontSize: 10,
  },
  riderName: {
    color: C.textPrimary,
  },
  contactButton: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: C.goldMuted,
    justifyContent: 'center',
    alignItems: 'center',
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: L.spacing.md,
  },
  cancelButton: {
    width: 56,
    height: 56,
    borderRadius: 16,
    backgroundColor: C.bgSecondary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  navActionButton: {
    flex: 1,
    height: 56,
    borderRadius: 16,
    backgroundColor: '#2563eb', // Blue navigation color
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  navActionText: {
    color: 'white',
    fontWeight: '800',
    fontSize: 14,
  },
  mainButton: {
    flex: 1.2,
    height: 56,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 6,
    elevation: 4,
  },
  arrivedButton: {
    backgroundColor: C.gold,
    shadowColor: C.gold,
  },
  startButton: {
    backgroundColor: '#34C759', // Green for starting
    shadowColor: '#34C759',
  },
  completeButton: {
    backgroundColor: C.error,
    shadowColor: C.error,
  },
  buttonText: {
    color: 'white',
    fontWeight: '800',
  },
});
