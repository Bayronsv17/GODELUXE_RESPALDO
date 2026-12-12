import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';
import Header from '../../components/Header';
import { PaymentMethodRow } from '../../components/PaymentMethodRow';
import PaymentConfirmSheet from '../../components/PaymentConfirmSheet';
import { useSetupPaymentSheet } from '../../hooks/useSetupPaymentSheet';
import { useAuthStore } from '../../store/useAuthStore';
import {
  getStoredStripeCustomerId,
  clearStoredStripeCustomerId,
} from '../../services/stripeCustomerStore';
import {
  listStripePaymentMethods,
  invalidateStripeMethodsCache,
  prefetchSetupPaymentMethod,
} from '../../services/paymentIntentService';
import styles from './styles';

const formatExpiry = (expMonth, expYear) => {
  if (!expMonth || !expYear) return 'Sin vencimiento disponible';
  const month = String(expMonth).padStart(2, '0');
  const year = String(expYear).slice(-2);
  return `Expira ${month}/${year}`;
};

const formatMethodTitle = (method) => {
  const brand = method.brand?.trim() || 'Tarjeta';
  const capitalizedBrand = brand.charAt(0).toUpperCase() + brand.slice(1);
  return method.last4 ? `${capitalizedBrand} •••• ${method.last4}` : capitalizedBrand;
};

const PaymentsScreen = ({ onBack }) => {
  const [showConfirm, setShowConfirm] = useState(false);
  const [storedCustomerId, setStoredCustomerId] = useState(null);
  const [paymentMethods, setPaymentMethods] = useState([]);
  const [methodsLoading, setMethodsLoading] = useState(false);
  const [methodsError, setMethodsError] = useState(null);
  const [retryCount, setRetryCount] = useState(0);
  const isClearingRef = useRef(false);
  const listAbortRef = useRef(null);
  const user = useAuthStore((state) => state.user);

  const {
    status: setupStatus,
    error: setupError,
    isLoading: isSetupLoading,
    initAndPresent,
    reset: resetSetup,
  } = useSetupPaymentSheet();

  const isConfigured = Boolean(storedCustomerId) || setupStatus === 'completed';

  const loadPaymentMethods = useCallback(async (customerId, opts = {}) => {
    const trimmedCustomerId = customerId?.trim();
    if (!trimmedCustomerId) {
      setPaymentMethods([]);
      setMethodsError(null);
      setMethodsLoading(false);
      return;
    }

    // Abort previo para evitar carreras
    listAbortRef.current?.abort();
    const ac = new AbortController();
    listAbortRef.current = ac;
    if (opts.signal) {
      opts.signal.addEventListener('abort', () => ac.abort(), { once: true });
    }

    // Solo muestra spinner si no hay datos cacheados (evita flash)
    const hasData = paymentMethods.length > 0;
    if (!hasData) setMethodsLoading(true);
    setMethodsError(null);

    try {
      const result = await listStripePaymentMethods(
        { customerId: trimmedCustomerId },
        { signal: ac.signal, forceRefresh: Boolean(opts.forceRefresh) },
      );
      if (ac.signal.aborted) return;
      setPaymentMethods(result.methods);

      if (!result.customerExists && user?.userId && !isClearingRef.current) {
        isClearingRef.current = true;
        await clearStoredStripeCustomerId(user.userId).catch(() => undefined);
        invalidateStripeMethodsCache(trimmedCustomerId);
        setStoredCustomerId(null);
        isClearingRef.current = false;
      }
    } catch (error) {
      if (ac.signal.aborted) return;
      setPaymentMethods([]);
      setMethodsError(error instanceof Error ? error.message : 'No se pudieron cargar los métodos guardados');
    } finally {
      if (!ac.signal.aborted) setMethodsLoading(false);
    }
  }, [user?.userId, paymentMethods.length]);

  useEffect(() => {
    let mounted = true;

    const hydrateCustomer = async () => {
      if (!user?.userId) return;
      const savedCustomerId = await getStoredStripeCustomerId(user.userId);
      if (!mounted) return;
      setStoredCustomerId(savedCustomerId);
      // Carga con cache: si hay memoria/persistente es instantánea (<1ms)
      await loadPaymentMethods(savedCustomerId);
    };

    hydrateCustomer();

    return () => {
      mounted = false;
      listAbortRef.current?.abort();
    };
  }, [loadPaymentMethods, user?.userId, retryCount]);

  // Prefetch SetupIntent en background para que el tap sea instantáneo (cache 5min)
  // Dispara inmediato al montar y cada vez que cambia storedCustomerId, sin esperar, para 3G.
  useEffect(() => {
    if (!user?.userId) return;
    // Prefetch inmediato sin delay — inicia red mientras la animación de entrada corre
    prefetchSetupPaymentMethod({
      userId: user.userId,
      customerId: storedCustomerId ?? undefined,
      customerEmail: user.email ?? undefined,
      customerName: user.username ?? undefined,
    });
  }, [user?.userId, user?.email, user?.username, storedCustomerId]);

  useEffect(() => {
    if (setupStatus !== 'cancelled') return;

    setShowConfirm(false);
    resetSetup();
  }, [resetSetup, setupStatus]);

  const handleOpenPayment = useCallback(async () => {
    // Abre modal instantáneo: PaymentConfirmSheet ya muestra "Preparando…" sin bloquear JS
    setShowConfirm(true);
    // Deja que la animación del Modal termine antes de disparar red (evita jank)
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    const didComplete = await initAndPresent({
      userId: user?.userId ?? 'unknown',
      customerId: storedCustomerId,
      customerEmail: user?.email ?? undefined,
      customerName: user?.username ?? undefined,
    });

    if (didComplete && user?.userId) {
      const savedCustomerId = await getStoredStripeCustomerId(user.userId);
      setStoredCustomerId(savedCustomerId);
      invalidateStripeMethodsCache(savedCustomerId ?? undefined);
      await loadPaymentMethods(savedCustomerId, { forceRefresh: true });
    } else if (!didComplete) {
      // Si fue cancelado/error, asegúrate de no quedar pegado en loading
      // reset ya lo maneja el hook, solo cierra si no hay error para mostrar
      if (setupStatus === 'error') {
        // deja el sheet visible con el error y botones Reintentar/Cancelar
      }
    }
  }, [initAndPresent, loadPaymentMethods, setupStatus, storedCustomerId, user?.email, user?.userId, user?.username]);

  const handleContinue = useCallback(() => {
    resetSetup();
    setShowConfirm(false);
  }, [resetSetup]);

  const handleRetry = useCallback(async () => {
    resetSetup();
    setShowConfirm(false);
    // pequeño delay para que el reset libere isInFlightRef antes del nuevo tap
    await new Promise((r) => setTimeout(r, 80));
    await handleOpenPayment();
  }, [handleOpenPayment, resetSetup]);

  const handleDismiss = useCallback(() => {
    // Abort inmediato: evita ventana pegada en "Preparando método…"
    resetSetup();
    setShowConfirm(false);
    listAbortRef.current?.abort();
  }, [resetSetup]);

  const handleRetryLoad = useCallback(() => {
    if (storedCustomerId) invalidateStripeMethodsCache(storedCustomerId);
    setRetryCount((prev) => prev + 1);
  }, [storedCustomerId]);

  return (
    <View style={styles.container}>
      <Header title="Métodos de pago" onBack={onBack} style={styles.header} />

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {/* Hero */}
        <View style={styles.heroCard}>
          <Text style={styles.heroEyebrow}>Pagos</Text>
          <Text style={styles.heroTitle}>Tus métodos de pago</Text>
          <Text style={styles.heroSubtitle}>
            Gestiona tus tarjetas guardadas y mantén tu método activo listo para viajar.
          </Text>
          <Text style={styles.heroSubtitle}>
            Aquí no se realiza ningún cobro: solo gestionas tus métodos para futuros viajes.
          </Text>
        </View>

        {/* Método activo */}
        <View style={styles.section}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>Métodos guardados</Text>
            <View style={styles.sectionBadge}>
              <Text style={styles.sectionBadgeText}>{paymentMethods.length}</Text>
            </View>
          </View>

          {methodsLoading && (
            <View style={styles.loadingRow}>
              <ActivityIndicator size="small" color="#111111" />
              <Text style={styles.loadingText}>Cargando métodos de pago…</Text>
            </View>
          )}

          {!methodsLoading && paymentMethods.length === 0 && (
            <View style={styles.emptyState}>
              <Text style={styles.emptyStateTitle}>Sin métodos guardados</Text>
              <Text style={styles.emptyStateSubtitle}>
                Agrega tu primera tarjeta para verla aquí con marca, terminación y vencimiento.
              </Text>
            </View>
          )}

          {!methodsLoading && paymentMethods.map((method) => (
            <PaymentMethodRow
              key={method.id}
              isConfigured
              isLoading={false}
              label={formatMethodTitle(method)}
              subtitle={`${formatExpiry(method.expMonth, method.expYear)}${method.billingName ? ` · ${method.billingName}` : ''}`}
              badgeLabel={method.isDefault ? 'Principal' : 'Guardado'}
              onPress={handleOpenPayment}
            />
          ))}

          <View style={styles.addNewMethodCard}>
            <Text style={styles.addNewMethodTitle}>Agregar nuevo método</Text>
            <Text style={styles.addNewMethodSubtitle}>
              {isConfigured
                ? 'Añade una nueva tarjeta y elige cuál usar en tu próximo viaje.'
                : 'Configura tu primer método para pagar tus viajes de forma rápida.'}
            </Text>

            <PaymentMethodRow
              isConfigured={isConfigured}
              isLoading={isSetupLoading}
              label={isConfigured ? 'Agregar nuevo método' : 'Agregar método de pago'}
              subtitle={isConfigured ? 'Nueva tarjeta' : 'Configurar ahora'}
              badgeLabel={isConfigured ? 'Agregar' : 'Nuevo'}
              onPress={handleOpenPayment}
            />
          </View>

          {methodsError && (
            <View style={styles.errorCard}>
              <Text style={styles.errorText}>{methodsError}</Text>
              <TouchableOpacity
                style={styles.retryButton}
                activeOpacity={0.8}
                onPress={handleRetryLoad}
              >
                <Text style={styles.retryButtonText}>Reintentar</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>

        {/* Seguridad */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Seguridad</Text>
          {SECURITY_ITEMS.map((item) => (
            <View key={item.id} style={styles.infoRow}>
              <View style={styles.infoIconWrap}>
                <MaterialIcons name={item.icon} size={20} color="#1C1C1E" />
              </View>
              <View style={styles.infoTextWrap}>
                <Text style={styles.infoLabel}>{item.label}</Text>
                <Text style={styles.infoSubtitle}>{item.subtitle}</Text>
              </View>
            </View>
          ))}
        </View>
      </ScrollView>

      <PaymentConfirmSheet
        visible={showConfirm}
        status={setupStatus}
        amountCents={0}
        currency="MXN"
        error={setupError}
        mode="setup"
        onContinue={handleContinue}
        onRetry={handleRetry}
        onDismiss={handleDismiss}
      />
    </View>
  );
};

const SECURITY_ITEMS = [
  {
    id: 'encryption',
    icon: 'lock',
    label: 'Datos cifrados',
    subtitle: 'Tu información de pago viaja encriptada con TLS.',
  },
  {
    id: 'stripe',
    icon: 'verified-user',
    label: 'Pago seguro',
    subtitle: 'Nunca almacenamos los datos completos de tu tarjeta.',
  },
  {
    id: 'charge',
    icon: 'receipt-long',
    label: 'Cobro solo al finalizar',
    subtitle: 'Se autoriza al pedir y se cobra al completar el viaje.',
  },
];

export default PaymentsScreen;
