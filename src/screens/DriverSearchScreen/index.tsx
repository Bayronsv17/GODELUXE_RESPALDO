/**
 * DriverSearchScreen — Pantalla dedicada para la búsqueda de conductor.
 *
 * Patrón visual: igual que SearchResults/HomeScreen
 *  - mapa arriba con altura controlada
 *  - BottomSheet visible debajo
 *  - estado de búsqueda en el sheet, no como modal flotante
 */
import React, { useEffect, useCallback, useRef, useMemo } from 'react';
import { Alert, View, Text, TouchableOpacity, ActivityIndicator, StyleSheet, useWindowDimensions } from 'react-native';
import BottomSheet, { BottomSheetScrollView } from '@gorhom/bottom-sheet';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  Easing,
} from 'react-native-reanimated';
import IonIcons from 'react-native-vector-icons/Ionicons';
import HomeMap from '../../components/HomeMap';
import S3Image from '../../components/S3Image';
import DriverRating from '../../components/DriverRating';
import { useDriverSearch } from '../../hooks/useDriverSearch';
import { useDriverRating } from '../../hooks/useDriverRating';
import { useCars } from '../../hooks/useCars';
import type { NearbyDriverMapCar } from '../../services/nearbyDriversService';
import { getStoredStripeCustomerId } from '../../services/stripeCustomerStore';
import { listStripePaymentMethods, type StripePaymentMethodSummary } from '../../services/paymentIntentService';
import styles from './styles';

// ─── Tipos ────────────────────────────────────────────────────────────────────

interface Coords {
  latitude: number;
  longitude: number;
  displayName?: string;
  formattedAddress?: string;
}

interface DriverSearchScreenProps {
  origin: Coords;
  destination: Coords;
  originAddress: string;
  destAddress: string;
  price: number;
  distanceKm: number;
  preferences?: string[];
  serviceType: string;
  userId: string;
  passengerUsername: string;
  scheduledFor?: string | null;
  onCancel: () => void;
  onTripCreated: (
    orderId: string,
    driver: import('../../types/driver').DriverInfo,
    agreedFare: number | null,
    paymentSummary?: {
      provider: 'STRIPE' | 'CASH';
      label: string;
      methodId: string | null;
      amountCents: number;
    },
  ) => void;
}

type PaymentChoice = {
  provider: 'STRIPE' | 'CASH';
  label: string;
  methodId: string | null;
  subtitle: string;
};

type HomeMapDriverMarker = {
  latitude: number;
  longitude: number;
  name: string;
  description: string;
  vehicleType: string;
  licensePlate: string;
  heading?: number | null;
} | null;

const TypedHomeMap = HomeMap as React.ComponentType<{
  origin?: Coords | null;
  destination?: Coords | null;
  showRoute?: boolean;
  routeBottomPadding?: number;
  driverMarker?: HomeMapDriverMarker;
  cars?: NearbyDriverMapCar[];
}>;

// ─── Componente ───────────────────────────────────────────────────────────────

const DriverSearchScreen: React.FC<DriverSearchScreenProps> = ({
  origin,
  destination,
  originAddress,
  destAddress,
  price,
  distanceKm,
  preferences,
  serviceType,
  userId,
  passengerUsername,
  scheduledFor = null,
  onCancel,
  onTripCreated,
}) => {
  const bottomSheetRef = useRef<BottomSheet>(null);
  const { status, driver, orderId, trip, agreedFare, error, isReleasePending, startSearch, cancelSearch, retrySearch } = useDriverSearch();
  // Conductores reales a <= 5 km del punto de recogida (sin mock)
  const { cars } = useCars(origin);
  const driverRating = useDriverRating(orderId, { enabled: status === 'driver_found' });
  const [savedStripeMethods, setSavedStripeMethods] = React.useState<StripePaymentMethodSummary[]>([]);
  const [paymentMethodsLoading, setPaymentMethodsLoading] = React.useState(true);
  const [stripeCustomerId, setStripeCustomerId] = React.useState<string | null>(null);
  const [selectedPaymentChoice, setSelectedPaymentChoice] = React.useState<PaymentChoice | null>(null);
  const [searchHasStarted, setSearchHasStarted] = React.useState(false);
  const userSelectedPaymentRef = useRef(false);
  const tripReference = trip?.tripId ? trip.tripId.slice(0, 8).toUpperCase() : null;
  const tripAmountCents = useMemo(
    () => Math.max(1, Math.round((typeof agreedFare === 'number' && Number.isFinite(agreedFare) ? agreedFare : price) * 100)),
    [agreedFare, price],
  );
  const { height } = useWindowDimensions();
  // Padding inferior para que la ruta quede centrada en el área visible por encima del BottomSheet.
  // El sheet ocupa 45% (65% con conductor), usamos altura proporcional + margen para que no quede tapada.
  const routeBottomPadding = useMemo(
    () => height * (status === 'driver_found' ? 0.65 : 0.48),
    [height, status],
  );

  // Snap points: 45% mientras busca, 65% cuando encuentra conductor
  const snapPoints = useMemo(
    () => (status === 'driver_found' ? ['65%'] : ['45%']),
    [status],
  );

  // Shared value para animaciones cuando se encuentra el conductor
  const cardScaleValue = useSharedValue(0.95);
  const cardOpacityValue = useSharedValue(0);

  useEffect(() => {
    let cancelled = false;
    const ac = new AbortController();

    const loadSavedMethods = async () => {
      // No mostrar spinner si ya hay cache (listStripePaymentMethods usa memoria)
      setPaymentMethodsLoading(true);
      try {
        const storedCustomerId = await getStoredStripeCustomerId(userId);
        if (cancelled || ac.signal.aborted) return;
        if (!cancelled) setStripeCustomerId(storedCustomerId);
        if (!storedCustomerId) {
          if (!cancelled) setSavedStripeMethods([]);
          return;
        }

        const result = await listStripePaymentMethods({ customerId: storedCustomerId }, { signal: ac.signal });
        if (cancelled || ac.signal.aborted) return;
        if (!cancelled) setSavedStripeMethods(result.methods);
      } catch {
        if (!cancelled && !ac.signal.aborted) setSavedStripeMethods([]);
      } finally {
        if (!cancelled && !ac.signal.aborted) setPaymentMethodsLoading(false);
      }
    };

    loadSavedMethods();

    return () => {
      cancelled = true;
      ac.abort();
    };
  }, [userId]);

  useEffect(() => {
    if (paymentMethodsLoading) return;
    if (userSelectedPaymentRef.current) return;
    if (selectedPaymentChoice) return;

    const defaultStripeMethod = savedStripeMethods.find((method) => method.isDefault) ?? savedStripeMethods[0];

    if (defaultStripeMethod) {
      setSelectedPaymentChoice({
        provider: 'STRIPE',
        label: `${defaultStripeMethod.brand} •••• ${defaultStripeMethod.last4}`,
        methodId: defaultStripeMethod.id,
        subtitle: defaultStripeMethod.isDefault ? 'Tarjeta guardada en Stripe' : 'Tarjeta disponible en Stripe',
      });
      return;
    }

    setSelectedPaymentChoice({
      provider: 'CASH',
      label: 'Efectivo',
      methodId: null,
      subtitle: 'Pago en efectivo al finalizar el viaje',
    });
  }, [paymentMethodsLoading, savedStripeMethods, selectedPaymentChoice]);

  // ── Estabilizar params con ref para que startSearch solo se llame una vez ──
  const searchParamsRef = useRef({
    userId,
    originLatitude: origin.latitude,
    originLongitude: origin.longitude,
    destLatitude: destination.latitude,
    destLongitude: destination.longitude,
    originAddress,
    destAddress,
    originDisplayName: origin.displayName,
    destDisplayName: destination.displayName,
    price,
    distanceKm,
    preferences,
    serviceType,
    passengerUsername,
    scheduledFor,
  });

  useEffect(() => {
    requestAnimationFrame(() => {
      bottomSheetRef.current?.snapToIndex(0);
    });
  }, [status]);

  // ── Animación card al encontrar conductor (sin auto-dismiss: el usuario
  // decide cuándo continuar con "Ver en mapa") ───────────────────────────
  useEffect(() => {
    if (status !== 'driver_found') return;

    cardScaleValue.value = withTiming(1, { duration: 350, easing: Easing.out(Easing.cubic) });
    cardOpacityValue.value = withTiming(1, { duration: 250 });
  }, [status, cardScaleValue, cardOpacityValue]);

  // ── Handlers ──────────────────────────────────────────────────────────────
  const executeCancel = useCallback(async () => {
    const result = await cancelSearch();

    if (!result.success && result.holdReleaseStatus === 'pending') {
      Alert.alert('Verificación pendiente', 'Seguimos verificando la solicitud y su retención. Reintentaremos automáticamente.');
      return;
    }

    if (result.success && result.holdReleaseStatus === 'pending') {
      Alert.alert(
        'Cancelación registrada',
        'La búsqueda se canceló, pero Stripe todavía puede tardar unos minutos en liberar la retención. Si no se libera pronto, revisa el estado del pago.',
        [{ text: 'Entendido', onPress: onCancel }],
      );
      return;
    }

    onCancel();
  }, [cancelSearch, onCancel]);

  const handleCancel = useCallback(() => {
    Alert.alert(
      'Confirmar cancelación',
      'Si cancelas ahora, se detendrá la búsqueda del conductor. ¿Deseas continuar?',
      [
        { text: 'No, volver', style: 'cancel' },
        { text: 'Sí, cancelar', style: 'destructive', onPress: () => { executeCancel(); } },
      ],
    );
  }, [executeCancel]);

  const handleStartSearch = useCallback(() => {
    const effectivePaymentChoice = selectedPaymentChoice ?? {
      provider: 'CASH' as const,
      label: 'Efectivo',
      methodId: null,
      subtitle: 'Pago en efectivo al finalizar el viaje',
    };

    setSearchHasStarted(true);
    startSearch({
      ...searchParamsRef.current,
      paymentProvider: effectivePaymentChoice.provider,
      paymentMethodId: effectivePaymentChoice.methodId,
      customerId: stripeCustomerId,
      paymentMethodLabel: effectivePaymentChoice.label,
      amountAuthorizedCents: tripAmountCents,
      currency: 'MXN',
    });
  }, [selectedPaymentChoice, startSearch, stripeCustomerId, tripAmountCents]);

  const handleRetrySearch = useCallback(() => {
    if (isReleasePending) {
      void cancelSearch();
      return;
    }
    if (error === 'Error de conexión temporal') {
      void retrySearch();
      return;
    }
    handleStartSearch();
  }, [handleStartSearch, retrySearch, error, isReleasePending, cancelSearch]);

  const handleBackToPaymentSelection = useCallback(() => {
    // El viaje no se creó (el hold falló y la orden se canceló).
    // Volver a la selección para elegir otra tarjeta o efectivo.
    void cancelSearch().catch(() => undefined);
    setSearchHasStarted(false);
  }, [cancelSearch]);

  const handleRetryWithCash = useCallback(() => {
    const cashChoice: PaymentChoice = {
      provider: 'CASH',
      label: 'Efectivo',
      methodId: null,
      subtitle: 'Pago en efectivo al finalizar el viaje',
    };
    userSelectedPaymentRef.current = true;
    setSelectedPaymentChoice(cashChoice);
    setSearchHasStarted(true);
    startSearch({
      ...searchParamsRef.current,
      paymentProvider: cashChoice.provider,
      paymentMethodId: cashChoice.methodId,
      customerId: stripeCustomerId,
      paymentMethodLabel: cashChoice.label,
      amountAuthorizedCents: tripAmountCents,
      currency: 'MXN',
    });
  }, [startSearch, stripeCustomerId, tripAmountCents]);

  const handleSelectPaymentChoice = useCallback((choice: PaymentChoice) => {
    userSelectedPaymentRef.current = true;
    setSelectedPaymentChoice(choice);
  }, []);

  // ── Estilos animados ──────────────────────────────────────────────────────
  const cardAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: cardScaleValue.value }],
    opacity: cardOpacityValue.value,
  }));

  const avatarInitial = driver?.name?.charAt(0)?.toUpperCase() ?? '?';
  const vehicleSummary = [driver?.vehicleType, driver?.vehicleModel, driver?.licensePlate]
    .filter(Boolean)
    .join(' • ');
  const normalizedError = (error ?? '').toLowerCase();
  const isPaymentError =
    normalizedError.includes('autorizar') ||
    normalizedError.includes('tarjeta') ||
    normalizedError.includes('stripe') ||
    normalizedError.includes('método de pago') ||
    normalizedError.includes('metodo de pago') ||
    normalizedError.includes('pago pendiente') ||
    normalizedError.includes('cvv') ||
    normalizedError.includes('cvc') ||
    normalizedError.includes('dinámico') ||
    normalizedError.includes('dinamico') ||
    normalizedError.includes('3ds');
  const isTechnicalError =
    !isPaymentError && (
      normalizedError.includes('createorder') ||
      normalizedError.includes('graphql') ||
      normalizedError.includes('network') ||
      normalizedError.includes('timeout') ||
      normalizedError.includes('appsync') ||
      normalizedError.includes('trip api')
    );

  // ─── Contenido del BottomSheet ───────────────────────────────────────────
  const renderSheetContent = () => {
    if (status === 'idle' && !searchHasStarted) {
      return (
        <View style={styles.sheetContent}>
          <View style={styles.sheetHeader}>
            <Text style={styles.sheetKicker}>Antes de buscar</Text>
            <Text style={styles.sheetTitle}>Elige cómo quieres pagar</Text>
            <Text style={styles.sheetSubtitle}>
              Selecciona una tarjeta guardada de Stripe o usa efectivo. Guardaremos la elección con tu viaje.
            </Text>
          </View>

          <View style={styles.paymentSummaryCard}>
            <Text style={styles.paymentSummaryLabel}>Tarifa estimada</Text>
            <Text style={styles.paymentSummaryAmount}>${(tripAmountCents / 100).toFixed(2)}</Text>
          </View>

          <View style={styles.paymentMethodList}>
            {paymentMethodsLoading ? (
              <View style={styles.paymentMethodLoadingRow}>
                <ActivityIndicator size="small" color="#111111" />
                <Text style={styles.paymentMethodLoadingText}>Cargando tarjetas guardadas...</Text>
              </View>
            ) : null}

            {!paymentMethodsLoading && savedStripeMethods.map((method) => {
              const isSelected = selectedPaymentChoice?.methodId === method.id && selectedPaymentChoice?.provider === 'STRIPE';
              return (
                <TouchableOpacity
                  key={method.id}
                  style={[styles.paymentChoiceRow, isSelected && styles.paymentChoiceRowSelected]}
                  onPress={() => handleSelectPaymentChoice({
                    provider: 'STRIPE',
                    label: `${method.brand} •••• ${method.last4}`,
                    methodId: method.id,
                    subtitle: method.isDefault ? 'Tarjeta principal de Stripe' : 'Tarjeta guardada en Stripe',
                  })}
                  activeOpacity={0.85}
                >
                  <View style={styles.paymentChoiceTextWrap}>
                    <Text style={styles.paymentChoiceLabel}>{`${method.brand} •••• ${method.last4}`}</Text>
                    <Text style={styles.paymentChoiceSubtitle}>{method.isDefault ? 'Tarjeta principal de Stripe' : 'Tarjeta guardada en Stripe'}</Text>
                  </View>
                  <View style={[styles.paymentChoiceBadge, isSelected && styles.paymentChoiceBadgeSelected]}>
                    <Text style={[styles.paymentChoiceBadgeText, isSelected && styles.paymentChoiceBadgeTextSelected]}>
                      Stripe
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            })}

            <TouchableOpacity
              style={[
                styles.paymentChoiceRow,
                selectedPaymentChoice?.provider === 'CASH' && styles.paymentChoiceRowSelected,
              ]}
              onPress={() => handleSelectPaymentChoice({
                provider: 'CASH',
                label: 'Efectivo',
                methodId: null,
                subtitle: 'Pago en efectivo al finalizar el viaje',
              })}
              activeOpacity={0.85}
            >
              <View style={styles.paymentChoiceTextWrap}>
                <Text style={styles.paymentChoiceLabel}>Efectivo</Text>
                <Text style={styles.paymentChoiceSubtitle}>Pago en efectivo al finalizar el viaje</Text>
              </View>
              <View style={[
                styles.paymentChoiceBadge,
                selectedPaymentChoice?.provider === 'CASH' && styles.paymentChoiceBadgeSelected,
              ]}>
                <Text style={[
                  styles.paymentChoiceBadgeText,
                  selectedPaymentChoice?.provider === 'CASH' && styles.paymentChoiceBadgeTextSelected,
                ]}>
                  Cash
                </Text>
              </View>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            style={styles.actionButton}
            onPress={handleStartSearch}
            activeOpacity={0.8}
          >
            <Text style={styles.actionButtonText}>Confirmar y buscar conductor</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.cancelButton}
            onPress={handleCancel}
            activeOpacity={0.8}
          >
            <Text style={styles.cancelButtonText}>Cancelar</Text>
          </TouchableOpacity>
        </View>
      );
    }

    // Estado: BUSCANDO, RESOLVIENDO DATOS DEL CONDUCTOR, o IDLE (inicial)
    if (status === 'searching' || status === 'idle' || status === 'resolving_driver') {
      const isResolving = status === 'resolving_driver';
      return (
        <View style={styles.sheetContent}>
          <View style={styles.sheetHeader}>
            <Text style={styles.sheetKicker}>{isResolving ? 'Conductor encontrado' : 'Viaje en curso'}</Text>
            <Text style={styles.sheetTitle}>{isResolving ? 'Cargando datos del conductor' : 'Buscando conductor'}</Text>
            <Text style={styles.sheetSubtitle}>
              {isResolving
                ? 'Ya hay un conductor asignado. Estamos consultando su perfil.'
                : 'Estamos asignando al conductor más cercano para tu viaje.'}
            </Text>
          </View>

          {selectedPaymentChoice && (
            <View style={styles.paymentSummaryCard}>
              <Text style={styles.paymentSummaryLabel}>Método elegido</Text>
              <Text style={styles.paymentSummaryAmount}>{selectedPaymentChoice.label}</Text>
              <Text style={styles.paymentSummaryMeta}>
                {selectedPaymentChoice.subtitle} · ${ (tripAmountCents / 100).toFixed(2) }
              </Text>
            </View>
          )}

          <View style={styles.statusCard}>
            <View style={styles.loaderContainer}>
              <ActivityIndicator size="large" color="#111111" />
            </View>
            <Text style={styles.statusCardTitle}>
              {isResolving ? 'Cargando perfil' : 'Buscando en tiempo real'}
            </Text>
            <Text style={styles.statusCardText}>
              {isResolving
                ? 'Solo unos segundos más.'
                : 'Puedes cancelar mientras el sistema encuentra un conductor disponible.'}
            </Text>
            {tripReference && (
              <Text style={styles.tripReferenceText}>
                Referencia del viaje: {tripReference}
              </Text>
            )}
          </View>

          <TouchableOpacity
            style={styles.cancelButton}
            onPress={handleCancel}
            activeOpacity={0.8}
          >
            <Text style={styles.cancelButtonText}>Cancelar búsqueda</Text>
          </TouchableOpacity>
        </View>
      );
    }

    // Estado: CONDUCTOR ENCONTRADO
    if (status === 'driver_found' && driver) {
      return (
        <Animated.View style={[styles.sheetContent, cardAnimStyle]}>
          <View style={styles.sheetHeader}>
            <Text style={styles.sheetKicker}>Conductor encontrado</Text>
            <Text style={styles.sheetTitle}>Tu viaje está listo</Text>
            <Text style={styles.sheetSubtitle}>
              El conductor ya aceptó y va en camino.
            </Text>
          </View>

          <View style={styles.winBanner}>
            <View style={styles.winBannerIcon}>
              <IonIcons name="checkmark-circle" size={24} color="#111111" />
            </View>
            <View style={styles.winBannerTextWrap}>
              <Text style={styles.winBannerTitle}>¡Viaje asignado!</Text>
              <Text style={styles.winBannerText}>
                El conductor ya aceptó tu viaje y está en camino.
              </Text>
              <Text style={styles.winBannerText}>
                Tarifa acordada: ${agreedFare ?? price}
              </Text>
            </View>
            <View style={styles.winBannerPill}>
              <Text style={styles.winBannerPillText}>{driver.eta != null ? `${driver.eta} min` : '--'}</Text>
            </View>
          </View>

          {/* Header con ícono de éxito */}
          <View style={styles.foundHeader}>
            <View style={styles.successIcon}>
              <IonIcons name="checkmark" size={18} color="#ffffff" />
            </View>
            <View style={styles.foundHeaderText}>
              <Text style={styles.foundTitle}>Conductor asignado</Text>
              <Text style={styles.foundSubtitle}>
                Llegando en {driver.vehicleType || 'tu categoría seleccionada'}
              </Text>
            </View>
          </View>

          {/* Card principal del conductor */}
          <View style={styles.driverMainCard}>
            {/* Fila: Avatar + Nombre/Vehículo + ETA */}
            <View style={styles.driverRow}>
              <View style={styles.driverAvatar}>
                {(() => {
                  if (__DEV__) console.log('[GDX][DriverSearchScreen] S3Image path =', driver.profilePhotoUri);
                  return null;
                })()}
                <S3Image
                  path={driver.profilePhotoUri}
                  style={styles.driverAvatarImage}
                  accessibilityLabel={`Foto de ${driver.name}`}
                  fallback={<Text style={styles.avatarInitial}>{avatarInitial}</Text>}
                />
              </View>

              <View style={styles.driverHeading}>
                <Text style={styles.driverName} numberOfLines={2}>{driver.name}</Text>
                <Text style={styles.driverVehicle} numberOfLines={2} ellipsizeMode="tail">{vehicleSummary || 'Vehículo asignado'}</Text>
                <DriverRating
                  status={driverRating.status}
                  rating={driverRating.rating}
                  ratingCount={driverRating.ratingCount}
                />
              </View>

              {/* ETA badge en amarillo */}
              <View style={styles.etaBadgeContainer}>
                <Text style={styles.etaTime}>{driver.eta ?? '--'}</Text>
                <Text style={styles.etaLabel}>MIN</Text>
              </View>
            </View>

            {/* Detalles secundarios */}
            <View style={styles.detailsRow}>
              <View style={styles.detailItem}>
                <Text style={styles.detailLabel}>🚗 Vehículo</Text>
                <Text style={styles.detailValue} numberOfLines={1} ellipsizeMode="tail">{vehicleSummary || 'Asignado'}</Text>
              </View>
              <View style={styles.detailItem}>
                <Text style={styles.detailLabel}>📍 Estado</Text>
                <Text style={styles.detailValue}>En camino</Text>
              </View>
            </View>
          </View>

          {/* Botón de acción */}
          <View style={styles.actionRow}>
            <TouchableOpacity
              style={styles.actionButton}
              onPress={() => {
                if (driver && orderId) {
                  onTripCreated(orderId, driver, agreedFare, {
                    provider: selectedPaymentChoice?.provider ?? 'CASH',
                    label: selectedPaymentChoice?.label ?? 'Efectivo',
                    methodId: selectedPaymentChoice?.methodId ?? null,
                    amountCents: tripAmountCents,
                  });
                }
              }}
              activeOpacity={0.8}
            >
              <Text style={styles.actionButtonText}>Ver en mapa</Text>
            </TouchableOpacity>
          </View>
        </Animated.View>
      );
    }

    // Estado: ERROR
    if (status === 'error') {
      return (
        <View style={styles.sheetContent}>
          <View style={styles.sheetHeader}>
            <Text style={styles.sheetKicker}>{isReleasePending ? 'Retención temporal' : isPaymentError ? 'Pago no autorizado' : 'Problema temporal'}</Text>
            <Text style={styles.sheetTitle}>
              {isReleasePending
                ? 'Estamos liberando tu retención'
                : isPaymentError
                ? 'La tarjeta no pasó, el viaje no se creó'
                : isTechnicalError
                  ? 'No pudimos procesar tu solicitud'
                  : 'No encontramos conductores'}
            </Text>
            <Text style={styles.sheetSubtitle}>
              {isReleasePending
                ? 'La solicitud venció. Seguimos verificando la liberación del importe y reintentaremos automáticamente.'
                : isPaymentError
                ? 'Primero debe autorizarse el cargo. Selecciona otro método de pago o usa efectivo para buscar de nuevo.'
                : isTechnicalError
                  ? 'Estamos teniendo una intermitencia de conexión. Intenta nuevamente.'
                  : 'Intenta de nuevo en unos segundos o cambia de zona.'}
            </Text>
          </View>

          <View style={styles.errorContent}>
            <View style={styles.errorIcon}>
              <IonIcons name="alert-circle" size={32} color="#ef4444" />
            </View>
            <Text style={styles.errorTitle}>
              {isReleasePending ? 'Liberación en proceso' : isPaymentError ? 'Selecciona otro método de pago' : isTechnicalError ? 'Error de conexión temporal' : 'Sin conductores disponibles'}
            </Text>
            <Text style={styles.errorMessage}>
              {error || 'Intenta en otro momento o en una zona diferente'}
            </Text>
          </View>
          {isPaymentError ? (
            <>
              <TouchableOpacity
                style={styles.actionButton}
                onPress={handleBackToPaymentSelection}
                activeOpacity={0.8}
              >
                <Text style={styles.actionButtonText}>Elegir otro método</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.actionButton, { marginTop: 10, backgroundColor: '#10b981' }]}
                onPress={handleRetryWithCash}
                activeOpacity={0.8}
              >
                <Text style={styles.actionButtonText}>Buscar con efectivo</Text>
              </TouchableOpacity>
            </>
          ) : (
            <TouchableOpacity
              style={styles.actionButton}
              onPress={handleRetrySearch}
              activeOpacity={0.8}
            >
              <Text style={styles.actionButtonText}>{isReleasePending ? 'Reintentar liberación' : 'Reintentar'}</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity
            style={styles.cancelButton}
            onPress={handleCancel}
            activeOpacity={0.8}
          >
            <Text style={styles.cancelButtonText}>Cancelar</Text>
          </TouchableOpacity>
        </View>
      );
    }

    // Fallback: mostrar loader (no debería llegar aquí)
      return (
        <View style={styles.sheetContent}>
          <View style={styles.sheetHeader}>
            <Text style={styles.sheetKicker}>Viaje en curso</Text>
            <Text style={styles.sheetTitle}>Buscando conductor</Text>
            <Text style={styles.sheetSubtitle}>
              Estamos asignando al conductor más cercano para tu viaje.
            </Text>
          </View>

          <View style={styles.statusCard}>
            <View style={styles.loaderContainer}>
              <ActivityIndicator size="large" color="#111111" />
            </View>
            <Text style={styles.statusCardTitle}>Buscando en tiempo real</Text>
            <Text style={styles.statusCardText}>
              Puedes cancelar mientras el sistema encuentra un conductor disponible.
            </Text>
          </View>

          <TouchableOpacity
            style={styles.cancelButton}
            onPress={handleCancel}
            activeOpacity={0.8}
          >
            <Text style={styles.cancelButtonText}>Cancelar búsqueda</Text>
          </TouchableOpacity>
        </View>
      );
  };

  // ─── Render ──────────────────────────────────────────────────────────────
  return (
    <View style={styles.container}>
      <View style={[styles.mapContainer, StyleSheet.absoluteFillObject]}>
        <TypedHomeMap
          origin={origin}
          destination={destination}
          showRoute
          cars={cars}
          routeBottomPadding={routeBottomPadding}
          driverMarker={
            driver?.latitude != null && driver?.longitude != null
              ? {
                  latitude: driver.latitude,
                  longitude: driver.longitude,
                  name: driver.name,
                  description: vehicleSummary || 'Conductor asignado',
                  vehicleType: driver.vehicleType,
                  licensePlate: driver.licensePlate,
                  heading: driver.heading,
                }
              : null
          }
        />
      </View>

      <BottomSheet
        ref={bottomSheetRef}
        snapPoints={snapPoints}
        index={0}
        enablePanDownToClose={false}
        style={styles.bottomSheet}
        handleIndicatorStyle={styles.indicator}
        backgroundStyle={styles.sheetBackground}
        animateOnMount
      >
        <BottomSheetScrollView contentContainerStyle={styles.contentContainer}>
          {renderSheetContent()}
        </BottomSheetScrollView>
      </BottomSheet>
    </View>
  );
};

export default DriverSearchScreen;
