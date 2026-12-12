import React, { memo, useCallback, useMemo } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  Text,
  View,
} from 'react-native';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';
import Header from '../../components/Header';
import { useRecentTrips } from '../../hooks/useRecentTrips';
import { useTripInsightsContext } from '../../providers/TripInsightsProvider';
import { STATUS_FALLBACK, STATUS_THEME } from './constants';
import styles from './styles';

const SummaryChip = memo(({ label, value }) => (
  <View style={styles.summaryChip}>
    <Text style={styles.summaryValue}>{value}</Text>
    <Text style={styles.summaryLabel}>{label}</Text>
  </View>
));

const RouteStop = memo(({ label, coords }) => (
  <View style={styles.routeStopBlock}>
    <Text style={styles.routeLabel}>{label}</Text>
    <Text style={styles.routeTitle} numberOfLines={1}>{coords.displayName}</Text>
    <Text style={styles.routeSubtitle} numberOfLines={1}>{coords.formattedAddress}</Text>
  </View>
));

const TripFooter = memo(({ item }) => {
  const hasTip = item.tipAmount > 0;
  const hasRating = Boolean(item.passengerRating);

  return (
    <View style={styles.cardFooter}>
      <View style={styles.cardFooterMeta}>
        <MaterialIcons name="history" size={16} color="#6E6E73" />
        <Text style={styles.cardFooterText}>Servicio guardado</Text>
        {hasTip && (
          <View style={styles.tipPill}>
            <MaterialIcons name="volunteer-activism" size={14} color="#0f766e" />
            <Text style={styles.tipPillText}>Propina ${item.tipAmount}</Text>
          </View>
        )}
      </View>

      {hasRating ? (
        <View style={styles.ratingPill}>
          <MaterialIcons name="star" size={14} color="#A15C00" />
          <Text style={styles.ratingText}>{item.passengerRating.toFixed(1)}</Text>
        </View>
      ) : (
        <View style={styles.rebookPill}>
          <Text style={styles.rebookPillText}>Repetir ruta</Text>
        </View>
      )}
    </View>
  );
});

const TripCard = memo(({ item, onPress }) => {
  const statusTheme = STATUS_THEME[item.status] ?? STATUS_FALLBACK;

  return (
    <Pressable
      style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
      onPress={() => onPress(item)}
      accessibilityRole="button"
      accessibilityLabel={`Servicio ${item.statusLabel} del ${item.dateLabel}`}
    >
      <View style={styles.cardHeader}>
        <View style={[styles.statusPill, { backgroundColor: statusTheme.bg }]}>
          <MaterialIcons name={statusTheme.icon} size={14} color={statusTheme.fg} />
          <Text style={[styles.statusPillText, { color: statusTheme.fg }]}>{item.statusLabel}</Text>
        </View>
        <Text style={styles.dateText}>{item.dateLabel}</Text>
      </View>

      <View style={styles.routeBlock}>
        <View style={styles.routeRail}>
          <View style={styles.routeOriginDot} />
          <View style={styles.routeLine} />
          <View style={styles.routeDestinationDot} />
        </View>

        <View style={styles.routeTextColumn}>
          <RouteStop label="Origen" coords={item.originCoords} />
          <RouteStop label="Destino" coords={item.destCoords} />
        </View>
      </View>

      <TripFooter item={item} />
    </Pressable>
  );
});

const ServiceHistoryScreen = ({ onBack, onSelectTrip }) => {
  const { recentItems, isLoading, isLoadingMore, hasMore, errorMessage, reload, loadMore } = useRecentTrips();
  const { insights } = useTripInsightsContext();

  const dedupedItems = useMemo(() => {
    if (recentItems.length < 2) return recentItems;
    const seen = new Set();
    const unique = [];
    for (const item of recentItems) {
      if (!item?.id || seen.has(item.id)) continue;
      seen.add(item.id);
      unique.push(item);
    }
    return unique.length === recentItems.length ? recentItems : unique;
  }, [recentItems]);

  const isRefreshing = isLoading && dedupedItems.length > 0;

  const summary = useMemo(() => ({
    total: insights.totalTrips,
    completed: insights.completedTrips,
    inProgress: insights.inProgressTrips,
    rated: insights.ratedTrips,
  }), [insights.totalTrips, insights.completedTrips, insights.inProgressTrips, insights.ratedTrips]);

  const handleSelectTrip = useCallback((item) => {
    onSelectTrip?.(item);
  }, [onSelectTrip]);

  const renderItem = useCallback(({ item }) => (
    <TripCard item={item} onPress={handleSelectTrip} />
  ), [handleSelectTrip]);

  const keyExtractor = useCallback((item) => item?.id, []);

  const listHeader = useMemo(() => (
    <View style={styles.heroSection}>
      <View style={styles.heroCard}>
        <Text style={styles.heroEyebrow}>Historial</Text>
        <Text style={styles.heroTitle}>Tus servicios recientes, en un solo lugar</Text>
        <Text style={styles.heroSubtitle}>
          Consulta rutas anteriores y vuelve a pedirlas sin reescribir direcciones.
        </Text>
      </View>

      <View style={styles.summaryRow}>
        <SummaryChip label="Totales" value={summary.total} />
        <SummaryChip label="Finalizados" value={summary.completed} />
        <SummaryChip label="Activos" value={summary.inProgress} />
        <SummaryChip label="Calificados" value={summary.rated} />
      </View>

      <Text style={styles.sectionTitle}>Últimos movimientos</Text>
    </View>
  ), [summary.completed, summary.inProgress, summary.rated, summary.total]);

  const emptyState = !isLoading && dedupedItems.length === 0;

  return (
    <View style={styles.container}>
      <Header title="Historial de servicios" onBack={onBack} style={styles.header} />

      {isLoading && dedupedItems.length === 0 ? (
        <View style={styles.centerState}>
          <ActivityIndicator size="large" color="#1C1C1E" />
          <Text style={styles.stateTitle}>Cargando tus servicios</Text>
          <Text style={styles.stateSubtitle}>Estamos recuperando tus últimos viajes.</Text>
        </View>
      ) : emptyState ? (
        <View style={styles.centerState}>
          <View style={styles.emptyIconWrap}>
            <MaterialIcons name="history-toggle-off" size={34} color="#1C1C1E" />
          </View>
          <Text style={styles.stateTitle}>Aún no hay servicios guardados</Text>
          <Text style={styles.stateSubtitle}>
            {errorMessage ?? 'Cuando completes tus viajes, aparecerán aquí para repetirlos más rápido.'}
          </Text>
          <Pressable
            style={({ pressed }) => [styles.primaryButton, pressed && styles.primaryButtonPressed]}
            onPress={errorMessage ? reload : onBack}
            accessibilityRole="button"
            accessibilityLabel={errorMessage ? 'Reintentar' : 'Pedir un viaje'}
          >
            <Text style={styles.primaryButtonText}>{errorMessage ? 'Reintentar' : 'Pedir un viaje'}</Text>
          </Pressable>
        </View>
      ) : (
        <FlatList
          data={dedupedItems}
          renderItem={renderItem}
          keyExtractor={keyExtractor}
          refreshControl={(
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={reload}
              tintColor="#1C1C1E"
            />
          )}
          ListHeaderComponent={listHeader}
          ListFooterComponent={
            hasMore ? (
              <Pressable
                style={({ pressed }) => [styles.loadMoreButton, pressed && styles.loadMoreButtonPressed]}
                onPress={loadMore}
                disabled={isLoadingMore}
                accessibilityRole="button"
                accessibilityLabel="Cargar más viajes"
              >
                {isLoadingMore ? (
                  <ActivityIndicator size="small" color="#1C1C1E" />
                ) : (
                  <Text style={styles.loadMoreText}>Cargar más viajes</Text>
                )}
              </Pressable>
            ) : null
          }
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          initialNumToRender={6}
          maxToRenderPerBatch={8}
          windowSize={5}
        />
      )}
    </View>
  );
};

export default ServiceHistoryScreen;
