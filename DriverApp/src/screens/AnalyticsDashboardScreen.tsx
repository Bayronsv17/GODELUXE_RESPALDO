import React, { useEffect, useState, useMemo, memo } from 'react';
import { useTranslation } from 'react-i18next';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, ActivityIndicator, RefreshControl, Modal } from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { T } from '../theme/typography';
import { C } from '../theme/colors';
import { fetchAllOrdersByCar } from '../services/amplifyDataService';
import { useDriverStore } from '../store/useDriverStore';
import { useOrderStore } from '../store/useOrderStore';
import { haversineDistanceKm } from '../utils/locationUtils';
import { estimateFareFromCoords } from '../utils/fareUtils';
import { reverseGeocode } from '../utils/geocodingUtils';
import { Order } from '../types';
import TripSummaryScreen from './TripSummaryScreen';
import { getAppLocale } from '../i18n';

interface ChartBarStats {
  label: string;
  count: number;
}

interface Props {
  onClose: () => void;
}

function getDayLabel(d: Date, locale = getAppLocale()): string {
  return d.toLocaleDateString(locale, { month: 'short', day: 'numeric' }).replace('.', '');
}

function getWeekLabel(start: Date, locale = getAppLocale()): string {
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  return `${getDayLabel(start, locale)} - ${getDayLabel(end, locale)}`;
}

function getMonthLabel(d: Date, locale = getAppLocale()): string {
  return d.toLocaleDateString(locale, { month: 'long', year: 'numeric' }).replace(' de ', ' ');
}

function formatMXNAmount(value: number, locale = getAppLocale()): string {
  return `$${value.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// ─── Chart Data Builders ───────────────────────────────────────────────────────

function buildWeekStats(orders: Order[], targetDate: Date, locale = getAppLocale()): ChartBarStats[] {
  const days = Array.from({ length: 7 }, (_, index) => {
    const d = new Date(2024, 0, 7 + index);
    return d.toLocaleDateString(locale, { weekday: 'short' }).replace('.', '');
  });
  const stats = days.map(label => ({ label, count: 0 }));

  const start = new Date(targetDate);
  start.setDate(targetDate.getDate() - targetDate.getDay());
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  end.setHours(23, 59, 59, 999);

  for (const o of orders) {
    if (!o.createdAt) continue;
    const d = new Date(o.createdAt);
    if (d >= start && d <= end) {
      const dayOfWeek = d.getDay();
      stats[dayOfWeek].count += 1;
    }
  }
  return stats;
}

function buildMonthStats(orders: Order[], targetDate: Date, weekLabel: (count: number) => string): ChartBarStats[] {
  const stats = [
    { label: weekLabel(1), count: 0 },
    { label: weekLabel(2), count: 0 },
    { label: weekLabel(3), count: 0 },
    { label: weekLabel(4), count: 0 },
    { label: weekLabel(5), count: 0 },
  ];
  const month = targetDate.getMonth();
  const year = targetDate.getFullYear();

  for (const o of orders) {
    if (!o.createdAt) continue;
    const d = new Date(o.createdAt);
    if (d.getMonth() === month && d.getFullYear() === year) {
      const day = d.getDate();
      if (day <= 7) stats[0].count += 1;
      else if (day <= 14) stats[1].count += 1;
      else if (day <= 21) stats[2].count += 1;
      else if (day <= 28) stats[3].count += 1;
      else stats[4].count += 1;
    }
  }
  return stats;
}

function buildYearStats(orders: Order[], targetDate: Date, locale = getAppLocale()): ChartBarStats[] {
  const months = Array.from({ length: 12 }, (_, index) => (
    new Date(targetDate.getFullYear(), index, 1).toLocaleDateString(locale, { month: 'short' }).replace('.', '')
  ));
  const stats = months.map(label => ({ label, count: 0 }));
  const year = targetDate.getFullYear();

  for (const o of orders) {
    if (!o.createdAt) continue;
    const d = new Date(o.createdAt);
    if (d.getFullYear() === year) {
      const m = d.getMonth();
      stats[m].count += 1;
    }
  }
  return stats;
}

// ─── EarningsItem / TripItem Component ─────────────────────────────────────────
const TripItem = memo(({ item, onPress }: { item: Order; onPress?: () => void }) => {
  const { t } = useTranslation();
  const date = item.createdAt ? new Date(item.createdAt) : new Date();
  const locale = getAppLocale();
  const dateString = date.toLocaleDateString(locale, { day: 'numeric', month: 'short' });
  const timeString = date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });

  return (
    <TouchableOpacity style={styles.tripCard} onPress={onPress} activeOpacity={0.8}>
      <View style={styles.cardHeader}>
        <View style={{ flex: 1, marginRight: 8 }}>
          <Text style={styles.cardDate}>{dateString}, {timeString}</Text>
          
          {/* Nombre real del usuario pasajero */}
          <View style={styles.passengerRow}>
            <Icon name="person-outline" size={13} color="#6B7280" />
            <Text style={styles.passengerName}>
              {item.passengerUsername || t('performance.userFallback', 'User')}
            </Text>
          </View>

          <View style={styles.routeTimeline}>
            <View style={styles.routeNode}>
              <View style={styles.originDot} />
              <Text style={styles.routeText} numberOfLines={2}>
                {item.originAddress || t('performance.originFallback', 'Origin')}
              </Text>
            </View>
            <View style={styles.routeConnectorLine} />
            <View style={styles.routeNode}>
              <View style={styles.destSquare} />
              <Text style={styles.routeText} numberOfLines={2}>
                {item.destAddress || t('performance.destinationFallback', 'Destination')}
              </Text>
            </View>
          </View>
        </View>
        <Text style={styles.cardFare}>${item.fareTotal?.toFixed(2)}</Text>
      </View>
      <View style={styles.cardFooter}>
        <View style={styles.statusBadge}>
          <Icon name="checkmark-circle" size={14} color="#22c55e" />
          <Text style={styles.cardStatus}>{t('performance.completed', 'Completed')}</Text>
        </View>
        {item.providerRating != null && item.providerRating > 0 ? (
          <View style={styles.ratingRow}>
            {[1, 2, 3, 4, 5].map(i => (
              <Icon
                key={i}
                name={i <= item.providerRating! ? 'star' : 'star-outline'}
                size={12}
                color={i <= item.providerRating! ? '#D4AF37' : '#C7C7CC'}
              />
            ))}
          </View>
        ) : (
          <Text style={styles.cardId}>#{item.id.slice(-6).toUpperCase()}</Text>
        )}
      </View>
    </TouchableOpacity>
  );
});

export default function AnalyticsDashboardScreen({ onClose }: Props) {
    const { t } = useTranslation();
  const locale = getAppLocale();
  const [selectedTrip, setSelectedTrip] = useState<Order | null>(null);
  const { driverAccount: user, carId, car } = useDriverStore();
  const { allOrdersCache, lastOrdersFetchTime, setAllOrdersCache } = useOrderStore();

  const resolvedCarId = carId ?? car?.id ?? null;
  const multiplier = user?.earningsMultiplier ?? 1.0;

  // ─── State Management ────────────────────────────────────────────────────────
  const [loading, setLoading] = useState(allOrdersCache.length === 0);
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState<'day' | 'week' | 'month'>('day');
  const [currentDate, setCurrentDate] = useState<Date>(new Date());
  
  const [allOrders, setAllOrders] = useState<Order[]>(() => {
    const completedOrders = allOrdersCache.filter(o => o.status === 'COMPLETED');
    return completedOrders.map((o) => {
      const fare = o.fareTotal || estimateFareFromCoords(
        o.originLatitude, o.originLongitude, o.destLatitude, o.destLongitude,
        multiplier
      );
      return { ...o, fareTotal: fare };
    });
  });
  const [selectedDayIndex, setSelectedDayIndex] = useState<number | null>(new Date().getDay());

  // ─── Carga de datos inicial e interactiva ────────────────────────────────────
  useEffect(() => {
    if (resolvedCarId) {
      void fetchData(true); // Siempre forzar descarga fresca en segundo plano al montar para ver ratings
    }
  }, [resolvedCarId]);

  useEffect(() => {
    if (allOrdersCache.length > 0) {
      processOrders(allOrdersCache);
    }
  }, [allOrdersCache]);

  const processOrders = (ordersList: Order[]) => {
    const completedOrders = ordersList.filter(o => o.status === 'COMPLETED');
    const parsedOrders = completedOrders.map((o) => {
      const fare = o.fareTotal || estimateFareFromCoords(
        o.originLatitude, o.originLongitude, o.destLatitude, o.destLongitude,
        multiplier
      );
      return { ...o, fareTotal: fare };
    });
    setAllOrders(parsedOrders);
  };

  const fetchData = async (force = false) => {
    if (!resolvedCarId) return;
    try {
      let currentOrders = allOrdersCache;
      const now = Date.now();
      
      // Si forzamos (ej: al montar o refrescar) o la caché venció, descargar
      if (force || currentOrders.length === 0 || !lastOrdersFetchTime || (now - lastOrdersFetchTime > 300000)) {
        void 0;
        currentOrders = await fetchAllOrdersByCar(resolvedCarId);
        setAllOrdersCache(currentOrders);
      } else {
        void 0;
      }

      processOrders(currentOrders);
      setLoading(false);
    } catch (e) {
      void 0;
      setLoading(false);
    }
  };

  const handleRefresh = async () => {
    if (!resolvedCarId) return;
    setRefreshing(true);
    try {
      void 0;
      const currentOrders = await fetchAllOrdersByCar(resolvedCarId);
      setAllOrdersCache(currentOrders);
      processOrders(currentOrders);
    } catch (err) {
      void 0;
    } finally {
      setRefreshing(false);
    }
  };

  // ─── Filtrado por Período y Fecha Seleccionada ───────────────────────────────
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
      }
      return false;
    }).sort((a, b) => new Date(b.createdAt!).getTime() - new Date(a.createdAt!).getTime());
  }, [allOrders, activeTab, currentDate]);

  // ─── Enriquecimiento de direcciones en background ───────────────────────────
  useEffect(() => {
    if (filteredData.length === 0) return;

    // Solo geocodificamos los primeros 15 viajes de la vista actual para máxima velocidad
    const visibleData = filteredData.slice(0, 15);

    const needsGeocoding = visibleData.some(
      o => !o.originAddress || o.originAddress === 'Origen' || o.originAddress === 'Origin' || !o.destAddress || o.destAddress === 'Destino' || o.destAddress === 'Destination'
    );

    if (needsGeocoding) {
      const runGeocoding = async () => {
        try {
          const enriched = await Promise.all(
            visibleData.map(async (o) => {
              const hasOrigin = o.originAddress && o.originAddress !== 'Origen' && o.originAddress !== 'Origin';
              const hasDest = o.destAddress && o.destAddress !== 'Destino' && o.destAddress !== 'Destination';
              if (hasOrigin && hasDest) return o;

              const [originAddr, destAddr] = await Promise.all([
                hasOrigin ? Promise.resolve(o.originAddress) : reverseGeocode(o.originLatitude, o.originLongitude),
                hasDest ? Promise.resolve(o.destAddress) : reverseGeocode(o.destLatitude, o.destLongitude)
              ]);

              return { ...o, originAddress: originAddr, destAddress: destAddr };
            })
          );

          setAllOrders(prev => {
            return prev.map(o => {
              const match = enriched.find(e => e.id === o.id);
              return match ? match : o;
            });
          });
        } catch (err) {
          void 0;
        }
      };
      void runGeocoding();
    }
  }, [filteredData]);

  // ─── Cálculos y Métricas ─────────────────────────────────────────────────────
  
  const periodEarnings = useMemo(() => {
    return filteredData.reduce((sum, o) => sum + (o.fareTotal ?? 0), 0);
  }, [filteredData]);

  const periodTripsCount = filteredData.length;
  const periodAverageFare = periodTripsCount > 0 ? periodEarnings / periodTripsCount : 0;

  const globalMetrics = useMemo(() => {
    const totalAssigned = allOrdersCache.length;
    const completed = allOrdersCache.filter(o => o.status === 'COMPLETED');
    const cancelled = allOrdersCache.filter(o => o.status === 'CANCELLED');

    const acceptanceRate = totalAssigned > 0 ? (completed.length / totalAssigned) * 100 : 100;
    const cancellationRate = totalAssigned > 0 ? (cancelled.length / totalAssigned) * 100 : 0;

    let realKm = 0;
    for (const o of filteredData) {
      if (o.distance && o.distance > 0) {
        realKm += o.distance;
      } else {
        const hasCoords =
          o.originLatitude && o.originLongitude && o.destLatitude && o.destLongitude &&
          (o.originLatitude !== 0 || o.originLongitude !== 0);
        if (hasCoords) {
          const dist = haversineDistanceKm(o.originLatitude, o.originLongitude, o.destLatitude, o.destLongitude);
          if (dist > 0.1) realKm += dist;
        }
      }
    }
    const avgPerKm = realKm > 0 && periodEarnings > 0 ? periodEarnings / realKm : 0;

    const hourBuckets: Record<number, number> = {};
    for (const o of allOrders) {
      if (!o.createdAt) continue;
      const h = new Date(o.createdAt).getHours();
      hourBuckets[h] = (hourBuckets[h] ?? 0) + 1;
    }
    let peakHour: string | null = null;
    if (Object.keys(hourBuckets).length > 0) {
      const peakH = Number(Object.entries(hourBuckets).sort((a, b) => b[1] - a[1])[0][0]);
      const ampm = peakH >= 12 ? 'pm' : 'am';
      const h12 = peakH % 12 === 0 ? 12 : peakH % 12;
      peakHour = `${h12}:00 ${ampm}`;
    }

    return {
      acceptanceRate,
      cancellationRate,
      avgPerKm,
      peakHour,
    };
  }, [allOrdersCache, allOrders, filteredData, periodEarnings]);

  const chartStats: { label: string; count: number }[] = [];

  const chartTitle = useMemo(() => {
    if (activeTab === 'day' || activeTab === 'week') {
      return t('performance.weekTripChart', 'TRIPS COMPLETED THIS WEEK');
    } else if (activeTab === 'month') {
      return t('performance.monthTripChart', 'TRIPS COMPLETED THIS MONTH (BY WEEK)');
    } else {
      return t('performance.yearTripChart', 'TRIPS COMPLETED THIS YEAR (BY MONTH)');
    }
  }, [activeTab, t]);

  const levelLabel = useMemo(() => {
    return globalMetrics.acceptanceRate >= 90 ? t('performance.diamondLevel', 'DIAMOND LEVEL')
      : globalMetrics.acceptanceRate >= 80 ? t('performance.goldLevel', 'GOLD LEVEL')
      : t('performance.level', 'STANDARD LEVEL');
  }, [globalMetrics.acceptanceRate, t]);

  // ─── Validación de Fechas Futuras ───────────────────────────────────────────
  const isFuture = useMemo(() => {
    const today = new Date();
    if (activeTab === 'day') {
      return currentDate >= today || (
        currentDate.getDate() === today.getDate() &&
        currentDate.getMonth() === today.getMonth() &&
        currentDate.getFullYear() === today.getFullYear()
      );
    } else if (activeTab === 'week') {
      const startCur = new Date(currentDate);
      startCur.setDate(currentDate.getDate() - currentDate.getDay());
      startCur.setHours(0, 0, 0, 0);
      
      const startToday = new Date(today);
      startToday.setDate(today.getDate() - today.getDay());
      startToday.setHours(0, 0, 0, 0);
      
      return startCur >= startToday;
    } else if (activeTab === 'month') {
      return currentDate.getFullYear() > today.getFullYear() || (
        currentDate.getFullYear() === today.getFullYear() &&
        currentDate.getMonth() >= today.getMonth()
      );
    }
    return false;
  }, [currentDate, activeTab]);

  // ─── Manejo de Fechas Seguro (Evita desbordamiento de meses/años) ───────────
  const handlePrev = () => {
    const next = new Date(currentDate);
    if (activeTab === 'day') {
      next.setDate(next.getDate() - 1);
    } else if (activeTab === 'week') {
      next.setDate(next.getDate() - 7);
    } else if (activeTab === 'month') {
      next.setDate(1); // Mover al primer día del mes primero
      next.setMonth(next.getMonth() - 1);
    } else {
      next.setDate(1); // Mover al primer día del año primero
    }
    setCurrentDate(next);
  };

  const handleNext = () => {
    if (isFuture) return;
    const next = new Date(currentDate);
    if (activeTab === 'day') {
      next.setDate(next.getDate() + 1);
    } else if (activeTab === 'week') {
      next.setDate(next.getDate() + 7);
    } else if (activeTab === 'month') {
      next.setDate(1);
      next.setMonth(next.getMonth() + 1);
    } else {
      next.setDate(1);
    }
    setCurrentDate(next);
  };

  const navLabels = useMemo(() => {
    const cur = new Date(currentDate);

    if (activeTab === 'day') {
      const prev = new Date(cur);
      prev.setDate(cur.getDate() - 1);
      const next = new Date(cur);
      next.setDate(cur.getDate() + 1);
      return {
        prev: getDayLabel(prev, locale),
        cur: getDayLabel(cur, locale),
        next: getDayLabel(next, locale),
      };
    } else if (activeTab === 'week') {
      const startCur = new Date(cur); startCur.setDate(cur.getDate() - cur.getDay());
      const startPrev = new Date(startCur); startPrev.setDate(startCur.getDate() - 7);
      const startNext = new Date(startCur); startNext.setDate(startCur.getDate() + 7);
      return {
        prev: getDayLabel(startPrev, locale),
        cur: getWeekLabel(startCur, locale),
        next: getDayLabel(startNext, locale),
      };
    } else if (activeTab === 'month') {
      const prev = new Date(cur.getFullYear(), cur.getMonth() - 1, 1);
      const next = new Date(cur.getFullYear(), cur.getMonth() + 1, 1);
      return {
        prev: prev.toLocaleDateString(locale, { month: 'short' }),
        cur: getMonthLabel(cur, locale),
        next: next.toLocaleDateString(locale, { month: 'short' }),
      };
    }
    return {
      prev: '',
      cur: getMonthLabel(cur, locale),
      next: '',
    };
  }, [currentDate, activeTab, locale]);

  const today = new Date().getDay();
  const acceptanceIsHealthy = globalMetrics.acceptanceRate >= 80;
  const cancellationIsHigh = globalMetrics.cancellationRate > 15;
  const acceptanceWidth = `${Math.min(Math.max(globalMetrics.acceptanceRate, 0), 100)}%` as `${number}%`;
  const cancellationWidth = `${Math.min(Math.max(globalMetrics.cancellationRate * 3.333, 0), 100)}%` as `${number}%`;

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={onClose} style={styles.backBtn}>
          <Icon name="chevron-back" size={24} color="#071426" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{t('performance.title', 'My Performance')}</Text>
        <View style={styles.headerGhost} />
      </View>

      {loading ? (
        <View style={styles.loadingWrap}>
          <ActivityIndicator size="large" color={C.textPrimary} />
          <Text style={styles.loadingText}>{t('performance.loading', 'Analyzing real driving metrics...')}</Text>
        </View>
      ) : (
        <ScrollView 
          contentContainerStyle={styles.scroll} 
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              colors={['#581C87']}
              tintColor="#581C87"
            />
          }
        >
          
          <View style={styles.tabsContainer}>
            <View style={styles.tabsWrapper}>
              {(['day', 'week', 'month'] as const).map((tab) => {
                const isActive = activeTab === tab;
                const label = tab === 'day' ? t('performance.daily', 'Daily') : tab === 'week' ? t('performance.weekly', 'Week') : t('performance.monthly', 'Month');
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

          <View style={styles.dateNavRow}>
            <TouchableOpacity onPress={handlePrev} style={styles.dateNavBtn}>
              <Icon name="chevron-back" size={16} color="#6B778C" />
              <Text style={styles.dateNavSideText}>{navLabels.prev}</Text>
            </TouchableOpacity>
            <View style={styles.dateCenterPill}>
              <Icon name="calendar-clear-outline" size={15} color="#071426" />
              <Text
                style={styles.dateNavCenterText}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.78}
              >
                {navLabels.cur}
              </Text>
            </View>
            <TouchableOpacity
              onPress={handleNext}
              style={styles.dateNavBtn}
              disabled={isFuture}
            >
              <Text style={[styles.dateNavSideText, isFuture && styles.dateNavSideTextDisabled]}>{navLabels.next}</Text>
              <Icon name="chevron-forward" size={16} color={isFuture ? '#C7C7CC' : '#6B778C'} />
            </TouchableOpacity>
          </View>

          <View style={styles.earningsDisplay}>
            <View style={styles.earningsHalo} />
            <Text style={styles.earningsKicker}>{t('performance.periodEarnings', 'PERIOD EARNINGS')}</Text>
            <Text
              style={styles.earningsAmount}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.56}
            >
              {formatMXNAmount(periodEarnings, locale)}
            </Text>
            <Text style={styles.earningsPeriodLabel}>
              {periodTripsCount} {periodTripsCount === 1 ? t('performance.tripsCompletedSingular', 'trip completed in this period') : t('performance.tripsCompletedPlural', 'trips completed in this period')}
            </Text>
          </View>

          <View style={styles.eliteCard}>
            <View style={styles.eliteHeader}>
              <View style={styles.eliteBadge}>
                <Icon name="trophy" size={14} color="#FBBF24" />
                <Text style={styles.eliteBadgeText}>{levelLabel.toUpperCase()}</Text>
              </View>
              <View style={styles.eliteTripsBadge}>
                <Text style={styles.eliteTripsText}>{t('performance.totalTrips', '{{count}} total trips', { count: allOrders.length })}</Text>
              </View>
            </View>

            <View style={styles.eliteMetricsContainer}>
              <View style={styles.eliteMetricRow}>
                <View style={styles.eliteMetricHeader}>
                  <View>
                    <Text style={styles.eliteMetricLabel}>{t('performance.acceptanceRate', 'Acceptance Rate')}</Text>
                    <Text style={styles.eliteMetricHint}>{t('performance.minGoal', 'Minimum goal') + ': 80%'}</Text>
                  </View>
                  <Text style={[styles.eliteMetricValue, !acceptanceIsHealthy && styles.eliteMetricValueWarning]}>
                    {globalMetrics.acceptanceRate.toFixed(1)}%
                  </Text>
                </View>
                <View style={styles.meterTrackOuter}>
                  <View style={styles.meterTrack}>
                    <View style={[styles.meterFill, styles.meterFillSuccess, { width: acceptanceWidth }]} />
                  </View>
                  <View style={[styles.meterThreshold, { left: '80%' }]} />
                </View>
                <View style={styles.meterLabels}>
                  <Text style={styles.meterMinMaxText}>0%</Text>
                  <Text style={styles.meterThresholdLabel}>{t('performance.minGold', 'Gold min. (80%)')}</Text>
                  <Text style={styles.meterMinMaxText}>100%</Text>
                </View>
              </View>

              <View style={styles.eliteMetricRow}>
                <View style={styles.eliteMetricHeader}>
                  <View>
                    <Text style={styles.eliteMetricLabel}>{t('performance.cancellationRate', 'Cancellation Rate')}</Text>
                    <Text style={styles.eliteMetricHint}>{t('performance.maxLimit', 'Maximum limit') + ': 15%'}</Text>
                  </View>
                  <Text style={[styles.eliteMetricValue, cancellationIsHigh ? styles.eliteMetricValueDanger : styles.eliteMetricValueCaution]}>
                    {globalMetrics.cancellationRate.toFixed(1)}%
                  </Text>
                </View>
                <View style={styles.meterTrackOuter}>
                  <View style={styles.meterTrack}>
                    <View style={[
                      styles.meterFill,
                      cancellationIsHigh ? styles.meterFillDanger : styles.meterFillCaution,
                      { width: cancellationWidth },
                    ]} />
                  </View>
                  <View style={[styles.meterThreshold, { left: '50%' }]} />
                </View>
                <View style={styles.meterLabels}>
                  <Text style={styles.meterMinMaxText}>0%</Text>
                  <Text style={styles.meterThresholdLabel}>{t('performance.maxLimitShort', 'Max limit (15%)')}</Text>
                  <Text style={styles.meterMinMaxText}>30%</Text>
                </View>
              </View>
            </View>

            <TouchableOpacity style={styles.eliteFooterButton} activeOpacity={0.8}>
              <Text style={styles.eliteFooterButtonText}>{t('performance.viewBenefits', 'View level benefits and rewards')}</Text>
              <Icon name="arrow-forward-outline" size={14} color="#1C1C1E" />
            </TouchableOpacity>
          </View>

          {/* Eficiencia de Manejo (Rebuild) */}
          <Text style={styles.sectionTitle}>{t('performance.periodSummary', 'PERIOD SUMMARY')}</Text>
          <View style={styles.periodSummaryCard}>
            <View style={styles.periodSummaryItem}>
              <Icon name="car-outline" size={19} color="#1C1C1E" />
              <Text style={styles.periodSummaryValue}>{periodTripsCount}</Text>
              <Text style={styles.periodSummaryLabel}>{t('performance.trips', 'Trips')}</Text>
            </View>
            <View style={styles.periodSummaryDivider} />
            <View style={styles.periodSummaryItem}>
              <Icon name="receipt-outline" size={19} color="#1C1C1E" />
              <Text style={styles.periodSummaryValue}>{formatMXNAmount(periodAverageFare, locale)}</Text>
              <Text style={styles.periodSummaryLabel}>{t('performance.average', 'Average')}</Text>
            </View>
            <View style={styles.periodSummaryDivider} />
            <View style={styles.periodSummaryItem}>
              <Icon name="speedometer-outline" size={19} color="#1C1C1E" />
              <Text style={styles.periodSummaryValue}>
                {globalMetrics.avgPerKm > 0 ? formatMXNAmount(globalMetrics.avgPerKm, locale) : '--'}
              </Text>
              <Text style={styles.periodSummaryLabel}>{t('performance.perKm', 'Per km')}</Text>
            </View>
          </View>
          {false && <View style={styles.performanceCard}>
            <View style={styles.perfHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.perfTitle}>{t('performance.operationDiagnostic', 'Operation Diagnostic')}</Text>
                <Text style={styles.perfSubtitle}>{t('performance.operationDiagnosticSubtitle', 'Key data to optimize your routes and earnings')}</Text>
              </View>
              <View style={styles.perfBadge}>
                <Text style={styles.perfBadgeText}>Activo</Text>
              </View>
            </View>

            <View style={styles.perfMetricsRow}>
              {/* Avg Per KM Card */}
              <View style={styles.perfMetricBox}>
                <View style={styles.perfIconRow}>
                  <View style={styles.perfMiniIconBg}>
                    <Icon name="speedometer-outline" size={16} color="#1C1C1E" />
                  </View>
                  <Text style={styles.perfLabel}>Ganancia / KM</Text>
                </View>
                <Text style={styles.perfValue}>${globalMetrics.avgPerKm.toFixed(2)}</Text>
                <View style={styles.progressTrack}>
                  <View style={[styles.progressBar, { width: `${Math.min((globalMetrics.avgPerKm / 50) * 100, 100)}%` }]} />
                </View>
                <Text style={styles.progressHint}>
                  {globalMetrics.avgPerKm >= 30 ? t('performance.excellentPerformance', 'Excellent performance!') : t('performance.optimalGoal', 'Optimal goal: $30/km')}
                </Text>
              </View>

              {/* Multiplier Card */}
              <View style={styles.perfMetricBox}>
                <View style={styles.perfIconRow}>
                  <View style={styles.perfMiniIconBg}>
                    <Icon name="trending-up-outline" size={16} color="#1C1C1E" />
                  </View>
                  <Text style={styles.perfLabel}>Multiplicador</Text>
                </View>
                <View style={styles.multiplierValueRow}>
                  <Text style={styles.perfValue}>×{multiplier.toFixed(2)}</Text>
                  {multiplier > 1.0 && (
                    <View style={styles.surgeBadge}>
                      <Text style={styles.surgeBadgeText}>Dinámico</Text>
                    </View>
                  )}
                </View>
                <Text style={styles.multiplierHint}>
                  {multiplier > 1.0 ? '⚡ Tarifa dinámica activa' : 'Tarifa regular base'}
                </Text>
              </View>
            </View>
          </View>}

          {/* Gráfico de Viajes por Período */}
          {false && (
          <>
          <Text style={styles.sectionTitle}>{chartTitle}</Text>
          <View style={styles.tripsCard}>
            <View style={styles.chartContainer}>
              {chartStats.map((item, i) => {
                const isSelected = (activeTab === 'week' || activeTab === 'day') 
                  ? i === selectedDayIndex 
                  : false;
                
                const maxVal = Math.max(...chartStats.map((d) => d.count), 1);
                const barHeightPercentage = item.count > 0 ? Math.min((item.count / maxVal) * 100, 100) : 0;

                return (
                  <TouchableOpacity
                    key={item.label}
                    style={styles.barCol}
                    onPress={() => {
                      if (activeTab === 'week' || activeTab === 'day') {
                        setSelectedDayIndex(i);
                        const nextDate = new Date(currentDate);
                        const diff = i - nextDate.getDay();
                        nextDate.setDate(nextDate.getDate() + diff);
                        
                        if (nextDate <= new Date()) {
                          setCurrentDate(nextDate);
                          setActiveTab('day');
                        }
                      }
                    }}
                    activeOpacity={(activeTab === 'week' || activeTab === 'day') ? 0.7 : 1}
                  >
                    <Text style={[styles.barValue, isSelected && styles.barValueSelected]}>
                      {item.count > 0 ? item.count : ''}
                    </Text>
                    <View style={styles.barTrack}>
                      <View
                        style={[
                          styles.barFill,
                          { height: `${barHeightPercentage}%` },
                          isSelected 
                            ? styles.barFillSelected 
                            : ((activeTab === 'week' || activeTab === 'day') && i === today) 
                              ? styles.barFillToday 
                              : styles.barFillDefault,
                        ]}
                      />
                    </View>
                    <Text style={[
                      styles.barLabel, 
                      (activeTab === 'week' || activeTab === 'day') && i === today && styles.barLabelToday, 
                      isSelected && styles.barLabelSelected
                    ]}>
                      {item.label.substring(0, 3)}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {/* Detalle de viajes del período */}
          <Text style={styles.sectionTitle}>DETALLE DE VIAJES DEL PERÍODO</Text>
          </>
          )}

          <Text style={styles.sectionTitle}>{t('performance.tripDetails', 'TRIP DETAILS')}</Text>
          {filteredData.length === 0 ? (
            <View style={styles.emptyTripsBox}>
              <Icon name="car-outline" size={32} color="#9CA3AF" />
              <Text style={styles.emptyText}>
                {t('performance.noCompletedTrips', 'No completed trips in this period.')}
              </Text>
            </View>
          ) : (
            <View style={styles.tripsListContainer}>
              {filteredData.map((order) => (
                <TripItem 
                  key={order.id} 
                  item={order} 
                  onPress={() => setSelectedTrip(order)}
                />
              ))}
            </View>
          )}

          <View style={{ height: 40 }} />
        </ScrollView>
      )}

      {/* Modal para Ver Detalles de Viaje Histórico */}
      <Modal visible={!!selectedTrip} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setSelectedTrip(null)}>
        {selectedTrip && (
          <TripSummaryScreen 
            order={selectedTrip} 
            fareTotal={selectedTrip.fareTotal ?? 0}
            distanceKm={selectedTrip.distance ?? 0}
            durationMin={(selectedTrip as Order & { duration?: number; durationMin?: number }).durationMin ?? (selectedTrip as Order & { duration?: number }).duration ?? 0}
            onContinue={() => setSelectedTrip(null)}
          />
        )}
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F7F8FA' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 56,
    paddingBottom: 20,
    paddingHorizontal: 20,
    backgroundColor: '#F7F8FA',
  },
  backBtn: {
    width: 46,
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 23,
    borderWidth: 1,
    borderColor: '#EEF1F5',
    shadowColor: '#071426',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.08,
    shadowRadius: 18,
    elevation: 4,
  },
  headerGhost: { width: 46, height: 46 },
  headerTitle: { color: '#071426', fontSize: 21, fontWeight: '900', letterSpacing: 0 },
  loadingWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  loadingText: { color: C.textSecond, fontSize: 14 },
  scroll: { paddingHorizontal: 20, paddingBottom: 24 },

  // Tabs
  tabsContainer: { marginTop: 8, marginBottom: 18 },
  tabsWrapper: {
    flexDirection: 'row',
    backgroundColor: '#EEF3F9',
    borderRadius: 24,
    padding: 5,
    borderWidth: 1,
    borderColor: '#FFFFFF',
    shadowColor: '#B8C2D1',
    shadowOffset: { width: 5, height: 8 },
    shadowOpacity: 0.18,
    shadowRadius: 18,
    elevation: 2,
  },
  tabButton: {
    flex: 1,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 20,
  },
  tabButtonActive: {
    backgroundColor: '#FFFFFF',
    shadowColor: '#61728A',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.14,
    shadowRadius: 14,
    elevation: 5,
  },
  tabText: { color: '#6B778C', fontSize: 14, fontWeight: '800' },
  tabTextActive: { color: '#071426', fontWeight: '900' },

  // Date Nav
  dateNavRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 20,
  },
  dateNavBtn: {
    width: 82,
    height: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    borderRadius: 20,
  },
  dateNavSideText: { color: '#6B778C', fontSize: 13, fontWeight: '800', textTransform: 'capitalize' },
  dateNavSideTextDisabled: { color: '#C7C7CC' },
  dateCenterPill: {
    flex: 1,
    maxWidth: 176,
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#EEF1F5',
    paddingHorizontal: 10,
    shadowColor: '#071426',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.06,
    shadowRadius: 14,
    elevation: 2,
  },
  dateNavCenterText: {
    color: '#071426',
    flex: 1,
    fontSize: 15,
    fontWeight: '900',
    textAlign: 'center',
    textTransform: 'capitalize',
  },

  // Earnings Display
  earningsDisplay: {
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 30,
    paddingVertical: 14,
    paddingHorizontal: 2,
    position: 'relative',
    width: '100%',
  },
  earningsHalo: {
    position: 'absolute',
    width: 210,
    height: 110,
    borderRadius: 60,
    backgroundColor: '#F2F2F7',
  },
  earningsKicker: {
    color: '#6B778C',
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginBottom: 4,
  },
  earningsAmount: {
    color: '#071426',
    fontSize: 48,
    fontWeight: '900',
    letterSpacing: 0,
    textAlign: 'center',
    width: '100%',
    includeFontPadding: false,
  },
  earningsPeriodLabel: {
    color: '#6B778C',
    fontSize: 14,
    fontWeight: '800',
    marginTop: 12,
    textAlign: 'center',
    width: '100%',
  },

  sectionTitle: {
    color: '#A2ABB8',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1,
    marginTop: 16,
    marginBottom: 12,
    marginLeft: 4,
  },

  // Elite Card
  eliteCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 20,
    marginBottom: 24,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06,
    shadowRadius: 12,
    elevation: 3,
    borderWidth: 1,
    borderColor: '#E5E5EA',
    position: 'relative',
    overflow: 'hidden',
  },
  eliteGlowBg: {
    position: 'absolute',
    top: -78,
    right: -86,
    width: 210,
    height: 210,
    borderRadius: 105,
    backgroundColor: '#F2F2F7',
  },
  eliteGlowAccent: {
    position: 'absolute',
    bottom: -100,
    left: -70,
    width: 190,
    height: 190,
    borderRadius: 95,
    backgroundColor: '#F2F2F7',
  },
  eliteHeader: { 
    flexDirection: 'row', 
    justifyContent: 'space-between', 
    alignItems: 'center', 
    marginBottom: 22,
  },
  eliteBadge: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    backgroundColor: '#FFF6D8',
    paddingHorizontal: 12, 
    paddingVertical: 7, 
    borderRadius: 24, 
    gap: 6, 
    borderWidth: 1, 
    borderColor: '#F5C04A' 
  },
  eliteBadgeText: { 
    color: '#1C1C1E',
    fontSize: 11, 
    fontWeight: '800', 
    letterSpacing: 0.6,
  },
  eliteTripsBadge: {
    backgroundColor: '#F2F2F7',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 18,
  },
  eliteTripsText: { 
    color: '#636366',
    fontSize: 12, 
    fontWeight: '800',
  },
  eliteMetricsContainer: {
    gap: 22,
    marginBottom: 18,
  },
  eliteMetricRow: {
    gap: 9,
  },
  eliteMetricHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  eliteMetricLabel: { 
    color: '#1C1C1E',
    fontSize: 13, 
    fontWeight: '800',
  },
  eliteMetricHint: {
    color: '#8E8E93',
    fontSize: 10,
    fontWeight: '800',
    marginTop: 3,
  },
  eliteMetricValue: { 
    color: '#1C1C1E',
    fontSize: 26, 
    fontWeight: '900',
    letterSpacing: 0,
  },
  eliteMetricValueWarning: {
    color: '#C28400',
  },
  eliteMetricValueDanger: {
    color: '#FF3B30',
  },
  eliteMetricValueCaution: {
    color: '#C28400',
  },
  meterTrackOuter: {
    position: 'relative',
    justifyContent: 'center',
  },
  meterTrack: {
    height: 10,
    backgroundColor: '#E5E5EA',
    borderRadius: 999,
    overflow: 'hidden',
  },
  meterFill: {
    height: '100%',
    borderRadius: 999,
  },
  meterFillSuccess: {
    backgroundColor: '#1C1C1E',
  },
  meterFillDanger: {
    backgroundColor: '#FF3B30',
  },
  meterFillCaution: {
    backgroundColor: '#C28400',
  },
  meterThreshold: {
    position: 'absolute',
    top: -3,
    bottom: -3,
    width: 3,
    borderRadius: 3,
    backgroundColor: '#8E8E93',
  },
  meterLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  meterMinMaxText: {
    color: '#8E8E93',
    fontSize: 10,
    fontWeight: '600',
  },
  meterThresholdLabel: {
    color: '#636366',
    fontSize: 10,
    fontWeight: '700',
  },
  eliteFooterButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 48,
    paddingTop: 15,
    borderTopWidth: 1,
    borderTopColor: '#E5E5EA',
    marginTop: 8,
  },
  eliteFooterButtonText: {
    color: '#1C1C1E',
    fontSize: 12,
    fontWeight: '900',
  },

  // Efficiency Row
  efficiencyRow: { flexDirection: 'row', gap: 16, marginBottom: 24 },
  efficiencyCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 20,
    alignItems: 'flex-start',
    shadowColor: '#64748B',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 4,
    borderWidth: 1,
    borderColor: '#F1F5F9',
  },
  efficiencyIconBg: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#F8FAFC', alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
  efficiencyVal: { color: '#0F172A', fontSize: 26, fontWeight: '900', marginBottom: 4, letterSpacing: -0.5 },
  efficiencyLabel: { color: '#64748B', fontSize: 13, fontWeight: '600' },

  // Info Cards Row
  infoCardsRow: { flexDirection: 'row', gap: 16, marginBottom: 24 },
  infoCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 20,
    alignItems: 'center',
    shadowColor: '#64748B',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 4,
    borderWidth: 1,
    borderColor: '#F1F5F9',
  },
  infoCardVal: { color: '#0F172A', fontSize: 22, fontWeight: '900', marginTop: 12, marginBottom: 4, letterSpacing: -0.5 },
  infoCardLabel: { color: '#64748B', fontSize: 13, fontWeight: '600' },

  periodSummaryCard: {
    flexDirection: 'row',
    alignItems: 'stretch',
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 16,
    marginBottom: 24,
    borderWidth: 1,
    borderColor: '#E5E5EA',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 2,
  },
  periodSummaryItem: {
    flex: 1,
    alignItems: 'flex-start',
    gap: 6,
    minWidth: 0,
  },
  periodSummaryValue: {
    color: '#1C1C1E',
    fontSize: 18,
    fontWeight: '900',
  },
  periodSummaryLabel: {
    color: '#8E8E93',
    fontSize: 10,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  periodSummaryDivider: {
    width: 1,
    backgroundColor: '#E5E5EA',
    marginHorizontal: 14,
  },

  // Trips Vertical Bar Chart
  tripsCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 24,
    marginBottom: 24,
    shadowColor: '#64748B',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 4,
    borderWidth: 1,
    borderColor: '#F1F5F9',
  },
  chartContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    height: 180,
    paddingTop: 10,
  },
  barCol: {
    alignItems: 'center',
    flex: 1,
  },
  barValue: {
    fontSize: 12,
    fontWeight: '800',
    color: '#94A3B8',
    marginBottom: 6,
    height: 16,
  },
  barValueSelected: {
    color: '#0F172A',
  },
  barTrack: {
    width: '100%',
    maxWidth: 28,
    height: 120,
    backgroundColor: '#F1F5F9',
    borderRadius: 8,
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
  barFill: {
    width: '100%',
    borderRadius: 8,
    minHeight: 4,
  },
  barFillDefault: { backgroundColor: '#CBD5E1' },
  barFillToday: { backgroundColor: '#0F172A' },
  barFillSelected: { backgroundColor: '#1C1C1E' },
  barLabel: {
    marginTop: 10,
    fontSize: 11,
    fontWeight: '700',
    color: '#94A3B8',
    textTransform: 'capitalize',
  },
  barLabelToday: {
    color: '#0F172A',
    fontWeight: '900',
  },
  barLabelSelected: {
    color: '#1C1C1E',
    fontWeight: '900',
  },

  // Trip List Styles (from EarningsHistoryScreen)
  tripsListContainer: { gap: 14 },
  tripCard: {
    backgroundColor: C.bgCard,
    padding: 18,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: C.border,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 },
  cardDate: { color: C.textSecond, fontSize: 12, fontWeight: '600', marginBottom: 4 },
  cardFare: { color: C.textPrimary, fontSize: 18, fontWeight: '900', textAlign: 'right' },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: C.border,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#EAF8EF',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    gap: 6,
  },
  cardStatus: { color: C.success, fontSize: 11, fontWeight: '700' },
  cardId: { color: C.bgCardLight, fontSize: 10, fontWeight: '600' },
  ratingRow: { flexDirection: 'row', gap: 2, alignItems: 'center' },
  routeTimeline: { marginTop: 8, gap: 4 },
  routeNode: { flexDirection: 'row', alignItems: 'center', paddingRight: 8 },
  originDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#10B981', marginRight: 10 },
  routeConnectorLine: { width: 2, height: 10, backgroundColor: '#E5E5EA', marginLeft: 3, marginVertical: -2 },
  destSquare: { width: 8, height: 8, backgroundColor: '#EF4444', marginRight: 10 },
  routeText: { color: C.textPrimary, fontSize: 13, fontWeight: '600', flex: 1, lineHeight: 18 },

  emptyTripsBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 32,
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderColor: C.border,
  },
  emptyText: { textAlign: 'center', color: C.textSecond, fontSize: 14, fontWeight: '500' },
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

  // Premium Efficiency Card Styles
  performanceCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 24,
    marginBottom: 24,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06,
    shadowRadius: 12,
    elevation: 3,
    borderWidth: 1,
    borderColor: '#E5E5EA',
  },
  perfHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 20,
  },
  perfTitle: {
    color: '#1C1C1E',
    fontSize: 16,
    fontWeight: '900',
    letterSpacing: -0.3,
  },
  perfSubtitle: {
    color: '#636366',
    fontSize: 12,
    fontWeight: '500',
    marginTop: 2,
  },
  perfBadge: {
    backgroundColor: '#EAF8EF',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#BFE8CC',
  },
  perfBadgeText: {
    color: '#168A42',
    fontSize: 11,
    fontWeight: '700',
  },
  perfMetricsRow: {
    flexDirection: 'row',
    gap: 16,
  },
  perfMetricBox: {
    flex: 1,
    backgroundColor: '#F9F9F9',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E5E5EA',
  },
  perfIconRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  perfMiniIconBg: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#F2F2F7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  perfLabel: {
    color: '#636366',
    fontSize: 12,
    fontWeight: '700',
  },
  perfValue: {
    color: '#1C1C1E',
    fontSize: 22,
    fontWeight: '900',
    letterSpacing: -0.5,
  },
  progressTrack: {
    height: 6,
    backgroundColor: '#E5E5EA',
    borderRadius: 3,
    marginTop: 12,
    overflow: 'hidden',
  },
  progressBar: {
    height: '100%',
    backgroundColor: '#1C1C1E',
    borderRadius: 3,
  },
  progressHint: {
    color: '#636366',
    fontSize: 11,
    fontWeight: '600',
    marginTop: 6,
  },
  multiplierValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  surgeBadge: {
    backgroundColor: '#FFF6D8',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
  },
  surgeBadgeText: {
    color: '#8A6200',
    fontSize: 10,
    fontWeight: '700',
  },
  multiplierHint: {
    color: '#636366',
    fontSize: 11,
    fontWeight: '600',
    marginTop: 18,
  },
  perfSeparator: {
    height: 1,
    backgroundColor: '#F1F5F9',
    marginVertical: 20,
  },
  recommendationBox: {
    flexDirection: 'row',
    backgroundColor: '#EFF6FF',
    borderRadius: 16,
    padding: 16,
    gap: 12,
    borderWidth: 1,
    borderColor: '#DBEAFE',
  },
  recIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#DBEAFE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  recTitle: {
    color: '#1E40AF',
    fontSize: 14,
    fontWeight: '800',
    marginBottom: 4,
  },
  recText: {
    color: '#3B82F6',
    fontSize: 13,
    fontWeight: '500',
    lineHeight: 18,
  },
});
