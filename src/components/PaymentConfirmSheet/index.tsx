/**
 * PaymentConfirmSheet — Modal de estado de pago.
 *
 * Aparece después de que el usuario pasa por el PaymentSheet de Stripe.
 * Muestra: éxito / error / cargando, con monto y opción de continuar.
 *
 * Visual DNA:
 *  - Card blanco, radio 24, sombra suave.
 *  - Overlay oscuro semitransparente.
 *  - Verde #10B981 para éxito, rojo #FF3B30 para error.
 */

import React from 'react';
import {
  ActivityIndicator,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import type { PaymentSheetStatus } from '../../hooks/usePaymentSheet';

interface PaymentConfirmSheetProps {
  visible: boolean;
  status: PaymentSheetStatus;
  amountCents: number;
  currency?: string;
  error: string | null;
  mode?: 'payment' | 'setup';
  onContinue: () => void;
  onRetry: () => void;
  onDismiss: () => void;
}

const formatAmount = (cents: number, currency: string): string => {
  const amount = cents / 100;
  return new Intl.NumberFormat('es-MX', {
    style: 'currency',
    currency: currency.toUpperCase(),
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(amount);
};

export const PaymentConfirmSheet = ({
  visible,
  status,
  amountCents,
  currency = 'MXN',
  error,
  mode = 'payment',
  onContinue,
  onRetry,
  onDismiss,
}: PaymentConfirmSheetProps) => {
  const isLoading = status === 'loading' || status === 'presenting';
  const isSuccess = status === 'completed';
  const isError = status === 'error';
  const isSetupMode = mode === 'setup';
  const isPreparing = status === 'loading';
  const isAwaitingConfirmation = status === 'presenting';

  if (!visible) return null;
  // Durante 'presenting' el PaymentSheet nativo de Stripe debe tener el foco;
  // si dejamos este Modal montado por encima, bloquea los TextInputs de la tarjeta.
  if (status === 'presenting') return null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onDismiss}
    >
      <View style={styles.overlay}>
        <View style={styles.card}>
          {/* Ícono de estado */}
          <View style={styles.iconArea}>
            {isLoading && (
              <View style={[styles.iconCircle, styles.iconCircleNeutral]}>
                <ActivityIndicator size="large" color="#111111" />
              </View>
            )}
            {isSuccess && (
              <View style={[styles.iconCircle, styles.iconCircleSuccess]}>
                <Text style={styles.iconEmoji}>✓</Text>
              </View>
            )}
            {isError && (
              <View style={[styles.iconCircle, styles.iconCircleError]}>
                <Text style={styles.iconEmoji}>✕</Text>
              </View>
            )}
          </View>

          {/* Título */}
          <Text style={styles.title}>
            {isLoading && (
              isSetupMode
                ? (isPreparing ? 'Preparando método…' : 'Confirma tu método')
                : 'Procesando pago…'
            )}
            {isSuccess && (isSetupMode ? 'Método guardado' : 'Pago autorizado')}
            {isError && 'No se pudo completar'}
          </Text>

          {/* Subtítulo */}
          <Text style={styles.subtitle}>
            {isLoading && (
              isSetupMode
                ? (
                  isPreparing
                    ? 'Estamos preparando la configuración de tu método de pago.'
                    : 'Revisa y confirma tu método en la ventana segura para finalizar.'
                )
                : 'Espera un momento mientras confirmamos tu método de pago.'
            )}
            {isSuccess && (isSetupMode
              ? 'Tu tarjeta quedó lista para usarse en futuros viajes.'
              : `Se autorizó ${formatAmount(amountCents, currency)} en tu tarjeta. El cobro final será al terminar el viaje.`)}
            {isError && (error ?? 'Revisa los datos de tu tarjeta e intenta de nuevo.')}
          </Text>

          {/* Acciones */}
          <View style={styles.actions}>
            {isLoading && (
              <TouchableOpacity
                style={styles.btnSecondary}
                activeOpacity={0.72}
                onPress={onDismiss}
              >
                <Text style={styles.btnSecondaryText}>Cancelar</Text>
              </TouchableOpacity>
            )}
            {!isLoading && isSuccess && (
              <TouchableOpacity
                style={styles.btnPrimary}
                activeOpacity={0.82}
                onPress={onContinue}
              >
                <Text style={styles.btnPrimaryText}>{isSetupMode ? 'Listo' : 'Buscar conductor'}</Text>
              </TouchableOpacity>
            )}

            {!isLoading && isError && (
              <>
                <TouchableOpacity
                  style={styles.btnPrimary}
                  activeOpacity={0.82}
                  onPress={onRetry}
                >
                  <Text style={styles.btnPrimaryText}>Reintentar</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.btnSecondary}
                  activeOpacity={0.72}
                  onPress={onDismiss}
                >
                  <Text style={styles.btnSecondaryText}>Cancelar</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'center',
    paddingHorizontal: 22,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    paddingHorizontal: 22,
    paddingTop: 24,
    paddingBottom: 20,
    alignItems: 'center',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.18,
    shadowRadius: 24,
    elevation: 16,
  },
  iconArea: {
    marginBottom: 18,
  },
  iconCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconCircleNeutral: {
    backgroundColor: '#F7F7F7',
    borderWidth: 1,
    borderColor: '#E5E5EA',
  },
  iconCircleSuccess: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1.5,
    borderColor: '#A7F3D0',
  },
  iconCircleError: {
    backgroundColor: '#FFF5F5',
    borderWidth: 1.5,
    borderColor: '#FECACA',
  },
  iconEmoji: {
    fontSize: 28,
    fontWeight: '800',
    color: '#111111',
    lineHeight: 32,
  },
  title: {
    fontSize: 20,
    fontWeight: '800',
    color: '#111111',
    textAlign: 'center',
    marginBottom: 8,
    letterSpacing: -0.4,
  },
  subtitle: {
    fontSize: 14,
    fontWeight: '400',
    color: '#6E6E73',
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 24,
    paddingHorizontal: 8,
  },
  actions: {
    width: '100%',
    gap: 10,
  },
  btnPrimary: {
    backgroundColor: '#111111',
    borderRadius: 14,
    paddingVertical: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnPrimaryText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: -0.2,
  },
  btnSecondary: {
    backgroundColor: '#F4F4F5',
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnSecondaryText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#111111',
  },
});

export default PaymentConfirmSheet;
