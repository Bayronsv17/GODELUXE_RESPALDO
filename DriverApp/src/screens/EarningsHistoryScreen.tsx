import React, { useEffect, useState, useMemo, memo } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, FlatList, RefreshControl } from 'react-native';
import { useTranslation } from 'react-i18next';
import Icon from 'react-native-vector-icons/Ionicons';
import { T } from '../theme/typography';
import { C } from '../theme/colors';
import { Order } from '../types';
import { estimateFareFromCoords } from '../utils/fareUtils';
import { useDriverStore } from '../store/useDriverStore';
import { useOrderStore } from '../store/useOrderStore';
import { fetchAllOrdersByCar } from '../services/amplifyDataService';
import { reverseGeocode } from '../utils/geocodingUtils';

function getDayLabel(d: Date): string {
  return d.toLocaleDateString('es-ES', { month: 'short', day: 'numeric' }).replace('.', '');
}

function getWeekLabel(start: Date): string {
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  return `${getDayLabel(start)} - ${getDayLabel(end)}`;
}

function getMonthLabel(d: Date): string {
  return d.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
}

const EarningsItem = memo(({ item, t }: { item: Order, t: any }) => {
  const date = item.createdAt ? new Date(item.createdAt) : new Date();
  const dateString = date.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });

  return (
    <View style={styles.historyCard}>
      <View style={styles.cardHeader}>
        <View style={{ flex: 1, marginRight: 8 }}>
          <Text style={styles.cardDate}>{dateString}</Text>
          
          {/* Nombre real del usuario pasajero */}
          <View style={styles.passengerRow}>
            <Icon name="person-outline" size={13} color="#6B7280" />
            <Text style={styles.passengerName}>
              {item.passengerUsername || 'Usuario'}
            </Text>
          </View>

          <View style={styles.routeTimeline}>
            <View style={styles.routeNode}>
              <View style={styles.originDot} />
              <Text style={styles.routeText} numberOfLines={2}>
                {item.originAddress || 'Origen'}
              </Text>
            </View>
            <View style={styles.routeConnectorLine} />
            <View style={styles.routeNode}>
              <View style={styles.destSquare} />
              <Text style={styles.routeText} numberOfLines={2}>
                {item.destAddress || 'Destino'}
              </Text>
            </View>
          </View>
        </View>
        <Text style={styles.cardFare}>${item.fareTotal?.toFixed(2)}</Text>
      </View>
      <View style={styles.cardFooter}>
        <View style={styles.statusBadge}>
          <Icon name="checkmark-circle" size={14} color="#22c55e" />
          <Text style={styles.cardStatus}>{t('history.completed', 'Completado')}</Text>
        </View>
        {item.providerRating != null ? (
          <View style={styles.ratingRow}>
            {[1, 2, 3, 4, 5].map(i => (
              <Icon
                key={i}
                name={i <= item.providerRating! ? 'star' : 'star-outline'}
                size={12}
                color={i <= item.providerRating! ? C.gold : '#C7C7CC'}
              />
            ))}
          </View>
        ) : (
          <Text style={styles.cardId}>#{item.id.slice(-6).toUpperCase()}</Text>
        )}
      </View>
    </View>
  );
});

interface Props {
  onClose: () => void;
}

export default function EarningsHistoryScreen({ onClose }: Props) {
  const { driverAccount: user, carId } = useDriverStore();
  const { allOrdersCache, lastOrdersFetchTime, setAllOrdersCache } = useOrderStore();
  const { t } = useTranslation();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [allOrders, setAllOrders] = useState<Order[]>([]);
  const [activeTab, setActiveTab] = useState<'day' | 'week' | 'month' | 'year'>('day');
  const [currentDate, setCurrentDate] = useState<Date>(new Date());

  useEffect(() => {
    if (carId || user?.userId) {
      void fetchAllHistory(true); // Siempre forzar descarga fresca en segundo plano al montar para ver calificaciones
    }
  }, [carId, user?.userId]);

  const fetchAllHistory = async (force = false) => {
    setLoading(allOrdersCache.length === 0);
    let allOrders = allOrdersCache;
    if (carId) {
      const now = Date.now();
      if (force || allOrders.length === 0 || !lastOrdersFetchTime || (now - lastOrdersFetchTime > 300000)) {
        try {
          console.log('[EarningsHistory] Descargando de AWS AppSync...');
          allOrders = await fetchAllOrdersByCar(carId);
          setAllOrdersCache(allOrders);
        } catch (e) {
          console.warn('[EarningsHistory] Error AppSync:', e);
        }
      } else {
        console.log('[EarningsHistory] Usando caché local instantánea (Zustand).');
      }
    }
    const completedOrders = allOrders.filter(o => o.status === 'COMPLETED');
    try {
      const parsedOrders = completedOrders.map((o) => {
        const fare = o.fareTotal || estimateFareFromCoords(
          o.originLatitude, o.originLongitude, o.destLatitude, o.destLongitude,
          user?.earningsMultiplier || 1,
        );
        return { ...o, fareTotal: fare };
      });
      setAllOrders(parsedOrders);

      // Enriquecimiento de direcciones en segundo plano
      const needsGeocoding = parsedOrders.some(o => !o.originAddress || o.originAddress === 'Origen' || !o.destAddress || o.destAddress === 'Destino');
      if (needsGeocoding) {
        void (async () => {
          try {
            const enriched = await Promise.all(parsedOrders.map(async (o) => {
              const hasOrigin = o.originAddress && o.originAddress !== 'Origen';
              const hasDest = o.destAddress && o.destAddress !== 'Destino';
              if (hasOrigin && hasDest) return o;

              const [originAddr, destAddr] = await Promise.all([
                hasOrigin ? Promise.resolve(o.originAddress) : reverseGeocode(o.originLatitude, o.originLongitude),
                hasDest ? Promise.resolve(o.destAddress) : reverseGeocode(o.destLatitude, o.destLongitude)
              ]);

              return { ...o, originAddress: originAddr, destAddress: destAddr };
            }));
            setAllOrders(enriched);
          } catch (err) {
            console.warn('[EarningsHistory] background geocoding error:', err);
          }
        })();
      }
    } catch (e) {
      console.error('Error processing history', e);
    } finally {
      setLoading(false);
    }
  };

  const handleRefresh = async () => {
    if (!carId) return;
    setRefreshing(true);
    try {
      console.log('[EarningsHistory] Pull-to-refresh: recargando viajes y calificaciones...');
      const allOrders = await fetchAllOrdersByCar(carId);
      setAllOrdersCache(allOrders);
      const completedOrders = allOrders.filter(o => o.status === 'COMPLETED');
      const parsedOrders = completedOrders.map((o) => {
        const fare = o.fareTotal || estimateFareFromCoords(
          o.originLatitude, o.originLongitude, o.destLatitude, o.destLongitude,
          user?.earningsMultiplier || 1,
        );
        return { ...o, fareTotal: fare };
      });
      setAllOrders(parsedOrders);
    } catch (err) {
      console.warn('[EarningsHistory] Error en refresh:', err);
    } finally {
      setRefreshing(false);
    }
  };

  const filteredData = useMemo(() => {
    const target = new Date(currentDate);
    return allOrders.filter(o => {
      if (!o.createdAt) return false;
      const d = new Date(o.createdAt);
      if (activeTab === 'day') {
        return d.getDate() === target.getDate() && d.getMonth() === target.getMonth() && d.getFullYear() === target.getFullYear();
      } else if (activeTab === 'week') {
        const start = new Date(target);
        start.setDate(target.getDate() - target.getDay());
        start.setHours(0, 0, 0, 0);
        const end = new Date(start);
        end.setDate(start.getDate() + 6);
        end.setHours(23, 59, 59, 999);
        return d >= start && d <= end;
      } else if (activeTab === 'month') {
        return d.getMonth() === target.getMonth() && d.getFullYear() === target.getFullYear();
      } else {
        return d.getFullYear() === target.getFullYear();
      }
    }).sort((a, b) => new Date(b.createdAt!).getTime() - new Date(a.createdAt!).getTime());
  }, [allOrders, activeTab, currentDate]);

  const periodEarnings = useMemo(() => {
    return filteredData.reduce((sum, o) => sum + (o.fareTotal ?? 0), 0);
  }, [filteredData]);

  const handlePrev = () => {
    const next = new Date(currentDate);
    if (activeTab === 'day') next.setDate(next.getDate() - 1);
    else if (activeTab === 'week') next.setDate(next.getDate() - 7);
    else if (activeTab === 'month') next.setMonth(next.getMonth() - 1);
    else next.setFullYear(next.getFullYear() - 1);
    setCurrentDate(next);
  };

  const handleNext = () => {
    const next = new Date(currentDate);
    if (activeTab === 'day') next.setDate(next.getDate() + 1);
    else if (activeTab === 'week') next.setDate(next.getDate() + 7);
    else if (activeTab === 'month') next.setMonth(next.getMonth() + 1);
    else next.setFullYear(next.getFullYear() + 1);
    setCurrentDate(next);
  };

  const navLabels = useMemo(() => {
    const cur = new Date(currentDate);
    const prev = new Date(currentDate);
    const next = new Date(currentDate);

    if (activeTab === 'day') {
      prev.setDate(cur.getDate() - 1);
      next.setDate(cur.getDate() + 1);
      return {
        prev: `< ${getDayLabel(prev)}`,
        cur: getDayLabel(cur),
        next: `${getDayLabel(next)} >`,
      };
    } else if (activeTab === 'week') {
      const startCur = new Date(cur); startCur.setDate(cur.getDate() - cur.getDay());
      const startPrev = new Date(startCur); startPrev.setDate(startCur.getDate() - 7);
      const startNext = new Date(startCur); startNext.setDate(startCur.getDate() + 7);
      return {
        prev: `< ${getDayLabel(startPrev)}`,
        cur: getWeekLabel(startCur),
        next: `${getDayLabel(startNext)} >`,
      };
    } else if (activeTab === 'month') {
      prev.setMonth(cur.getMonth() - 1);
      next.setMonth(cur.getMonth() + 1);
      return {
        prev: `< ${prev.toLocaleDateString('es-ES', { month: 'short' })}`,
        cur: getMonthLabel(cur),
        next: `${next.toLocaleDateString('es-ES', { month: 'short' })} >`,
      };
    } else {
      prev.setFullYear(cur.getFullYear() - 1);
      next.setFullYear(cur.getFullYear() + 1);
      return {
        prev: `< ${prev.getFullYear()}`,
        cur: `${cur.getFullYear()}`,
        next: `${next.getFullYear()} >`,
      };
    }
  }, [currentDate, activeTab]);

  return (
    <View style={styles.container}>
      {/* Header con botón X */}
      <View style={styles.header}>
        <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
          <Icon name="close" size={26} color={C.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.title}>{t('history.title', 'Historial de Ganancias')}</Text>
        <View style={{ width: 36 }} />
      </View>

      {/* Pestañas Segmentadas (Diario, Semana, Mes, Año) */}
      <View style={styles.tabsContainer}>
        <View style={styles.tabsWrapper}>
          {(['day', 'week', 'month', 'year'] as const).map((tab) => {
            const isActive = activeTab === tab;
            const label = tab === 'day' ? 'Diario' : tab === 'week' ? 'Semana' : tab === 'month' ? 'Mes' : 'Año';
            return (
              <TouchableOpacity
                key={tab}
                style={[styles.tabButton, isActive && styles.tabButtonActive]}
                onPress={() => { setActiveTab(tab); setCurrentDate(new Date()); }}
                activeOpacity={0.8}
              >
                <Text style={[styles.tabText, isActive && styles.tabTextActive]}>{label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* Navegación por fechas (< may 14 | may 15 | may 16 >) */}
      <View style={styles.dateNavRow}>
        <TouchableOpacity onPress={handlePrev} style={styles.dateNavBtn}>
          <Text style={styles.dateNavSideText}>{navLabels.prev}</Text>
        </TouchableOpacity>
        <Text style={styles.dateNavCenterText}>{navLabels.cur}</Text>
        <TouchableOpacity onPress={handleNext} style={styles.dateNavBtn}>
          <Text style={styles.dateNavSideText}>{navLabels.next}</Text>
        </TouchableOpacity>
      </View>

      {/* Gran Display de Ganancias */}
      <View style={styles.earningsDisplay}>
        <Text style={styles.earningsAmount}>${periodEarnings.toFixed(2)}</Text>
      </View>

      {/* Lista de Viajes */}
      {loading ? (
        <View style={styles.loadingWrap}>
          <ActivityIndicator size="large" color={C.textPrimary} />
          <Text style={styles.loadingText}>{t('history.loading', 'Cargando historial...')}</Text>
        </View>
      ) : (
        <FlatList
          data={filteredData}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => <EarningsItem item={item} t={t} />}
          contentContainerStyle={styles.listContainer}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              colors={['#581C87']}
              tintColor="#581C87"
            />
          }
          ListEmptyComponent={
            <Text style={styles.emptyText}>
              {t('history.empty', 'No hay viajes completados en este período.')}
            </Text>
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#FAF9F6' }, // Fondo limpio y cálido estilo Lyft
  header: {
    paddingTop: 52,
    paddingBottom: 16,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FAF9F6',
  },
  closeBtn: { padding: 4 },
  title: { ...T.h3, color: C.textPrimary, fontSize: 18 },
  
  // Tabs
  tabsContainer: { paddingHorizontal: 20, marginVertical: 12 },
  tabsWrapper: {
    flexDirection: 'row',
    backgroundColor: '#EFEEDD', // Fondo suave de la pastilla
    borderRadius: 24,
    padding: 4,
  },
  tabButton: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
    borderRadius: 20,
  },
  tabButtonActive: {
    backgroundColor: '#581C87', // Púrpura de lujo (Lyft VIP style) o #111827
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 4,
  },
  tabText: { color: '#78716C', fontSize: 13, fontWeight: '600' },
  tabTextActive: { color: '#FFFFFF', fontWeight: '800' },

  // Date Nav
  dateNavRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 24,
    marginVertical: 16,
  },
  dateNavBtn: { paddingVertical: 6, paddingHorizontal: 10 },
  dateNavSideText: { color: '#78716C', fontSize: 13, fontWeight: '600' },
  dateNavCenterText: { color: C.textPrimary, fontSize: 15, fontWeight: '700', textTransform: 'capitalize' },

  // Earnings Display
  earningsDisplay: { alignItems: 'center', marginVertical: 20 },
  earningsAmount: { color: C.textPrimary, fontSize: 56, fontWeight: '900', letterSpacing: -1.5 },

  // List
  listContainer: { paddingHorizontal: 20, paddingBottom: 40 },
  historyCard: { backgroundColor: C.bgCard, padding: 18, borderRadius: 16, marginBottom: 14, borderWidth: 1, borderColor: C.border },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 },
  cardDate: { color: C.textSecond, fontSize: 12, fontWeight: '600', marginBottom: 4 },
  cardFare: { color: C.textPrimary, fontSize: 18, fontWeight: '900', textAlign: 'right' },
  cardFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 12, borderTopWidth: 1, borderTopColor: C.border },
  statusBadge: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(34,197,94,0.1)', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, gap: 6 },
  cardStatus: { color: C.success, fontSize: 11, fontWeight: '700' },
  cardId: { color: C.bgCardLight, fontSize: 10, fontWeight: '600' },
  ratingRow: { flexDirection: 'row', gap: 2, alignItems: 'center' },
  routeTimeline: { marginTop: 8, gap: 4 },
  routeNode: { flexDirection: 'row', alignItems: 'center', paddingRight: 8 },
  originDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#10B981', marginRight: 10 },
  routeConnectorLine: { width: 2, height: 10, backgroundColor: '#E5E5EA', marginLeft: 3, marginVertical: -2 },
  destSquare: { width: 8, height: 8, backgroundColor: '#EF4444', marginRight: 10 },
  routeText: { color: C.textPrimary, fontSize: 13, fontWeight: '600', flex: 1, lineHeight: 18 },

  loadingWrap: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  loadingText: { marginTop: 12, color: C.textSecond, fontWeight: '500' },
  emptyText: { textAlign: 'center', color: C.textSecond, marginTop: 48, fontSize: 14, fontWeight: '500' },
  passengerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
    marginBottom: 2,
  },
  passengerName: {
    color: '#4B5563',
    fontSize: 13,
    fontWeight: '700',
  },
});
