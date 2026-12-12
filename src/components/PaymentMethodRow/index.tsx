/**
 * PaymentMethodRow — Fila compacta de método de pago activo.
 *
 * Aparece justo arriba del botón de confirmar viaje en SearchResults.
 * Al tocarlo abre el PaymentSheet de Stripe para cambiar / ingresar tarjeta.
 *
 * Visual DNA:
 *  - Superficie #F7F7F7, radio 14, borde #E5E5EA.
 *  - Ícono de tarjeta a la izquierda + label central + chevron derecha.
 *  - Badge de estado (configurado / pendiente).
 */

import React from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

interface PaymentMethodRowProps {
  isConfigured: boolean;
  isLoading: boolean;
  label?: string;
  subtitle?: string;
  badgeLabel?: string;
  onPress: () => void;
}

const CardIcon = () => (
  <View style={styles.iconWrap}>
    <View style={styles.cardChip} />
    <View style={styles.cardStripe} />
  </View>
);

export const PaymentMethodRow = ({
  isConfigured,
  isLoading,
  label,
  subtitle,
  badgeLabel,
  onPress,
}: PaymentMethodRowProps) => {
  const displayLabel = label ?? (isConfigured ? 'Tarjeta configurada' : 'Agregar método de pago');
  const displaySubtitle = subtitle ?? (!isConfigured ? 'Requerido para pagar' : undefined);
  const displayBadge = badgeLabel ?? (isConfigured ? 'Activo' : null);

  return (
    <TouchableOpacity
      activeOpacity={0.72}
      onPress={onPress}
      disabled={isLoading}
      style={styles.row}
      accessibilityRole="button"
      accessibilityLabel={displayLabel}
    >
      {/* Ícono izquierdo */}
      <View style={styles.iconContainer}>
        {isLoading ? (
          <ActivityIndicator size="small" color="#111111" />
        ) : (
          <CardIcon />
        )}
      </View>

      {/* Label central */}
      <View style={styles.labelContainer}>
        <Text style={styles.label} numberOfLines={1}>
          {displayLabel}
        </Text>
        {displaySubtitle && !isLoading && (
          <Text style={styles.sublabel} numberOfLines={1}>
            {displaySubtitle}
          </Text>
        )}
      </View>

      {/* Badge de estado + chevron */}
      <View style={styles.trailingContainer}>
        {displayBadge && !isLoading && (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{displayBadge}</Text>
          </View>
        )}
        <Text style={styles.chevron}>›</Text>
      </View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E6E6EA',
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 12,
    marginBottom: 10,
  },
  iconContainer: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E5EA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconWrap: {
    width: 24,
    height: 16,
    borderRadius: 3,
    backgroundColor: '#1C1C1E',
    justifyContent: 'flex-end',
    paddingBottom: 3,
    paddingHorizontal: 3,
  },
  cardChip: {
    position: 'absolute',
    top: 4,
    left: 4,
    width: 8,
    height: 6,
    borderRadius: 2,
    backgroundColor: '#FFD84D',
  },
  cardStripe: {
    height: 3,
    backgroundColor: '#636366',
    borderRadius: 2,
  },
  labelContainer: {
    flex: 1,
    gap: 2,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: '#111111',
  },
  sublabel: {
    fontSize: 12,
    fontWeight: '400',
    color: '#8E8E93',
  },
  trailingContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  badge: {
    backgroundColor: '#F3F4F6',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#111111',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  chevron: {
    fontSize: 20,
    fontWeight: '300',
    color: '#8E8E93',
    lineHeight: 22,
  },
});

export default PaymentMethodRow;
