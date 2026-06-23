import React, { useEffect, useState, useMemo, memo } from 'react';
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

interface ChartBarStats {
  label: string;
  count: number;
}

interface Props {
  onClose: () => void;
}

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

// ─── Chart Data Builders ───────────────────────────────────────────────────────

function buildWeekStats(orders: Order[], targetDate: Date): ChartBarStats[] {
  const days = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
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

function buildMonthStats(orders: Order[], targetDate: Date): ChartBarStats[] {
  const stats = [
    { label: 'Sem 1', count: 0 },
    { label: 'Sem 2', count: 0 },
    { label: 'Sem 3', count: 0 },
    { label: 'Sem 4', count: 0 },
    { label: 'Sem 5', count: 0 },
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

function buildYearStats(orders: Order[], targetDate: Date): ChartBarStats[] {
  const months = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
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
  const date = item.createdAt ? new Date(item.createdAt) : new Date();
  const dateString = date.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
  const timeString = date.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });

  return (
    <TouchableOpacity style={styles.tripCard} onPress={onPress} activeOpacity={0.8}>
      <View style={styles.cardHeader}>
        <View style={{ flex: 1, marginRight: 8 }}>
          <Text style={styles.cardDate}>{dateString}, {timeString}</Text>
          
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
          <Text style={styles.cardStatus}>Completado</Text>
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
  const [selectedTrip, setSelectedTrip] = useState<Order | null>(null);
  const { driverAccount: user, carId, car } = useDriverStore();
  const { allOrdersCache, lastOrdersFetchTime, setAllOrdersCache } = useOrderStore();

  const resolvedCarId = carId ?? car?.id ?? null;
  const multiplier = user?.earningsMultiplier ?? 1.0;

  // ─── State Management ────────────────────────────────────────────────────────
  const [loading, setLoading] = useState(allOrdersCache.length === 0);
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState<'day' | 'week' | 'month' | 'year'>('day');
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
        console.log('[Analytics] Descargando de AWS AppSync para carId:', resolvedCarId);
        currentOrders = await fetchAllOrdersByCar(resolvedCarId);
        setAllOrdersCache(currentOrders);
      } else {
        console.log('[Analytics] Usando caché local instantánea (Zustand).');
      }

      processOrders(currentOrders);
      setLoading(false);
    } catch (e) {
      console.warn('[Analytics] Error cargando órdenes:', e);
      setLoading(false);
    }
  };

  const handleRefresh = async () => {
    if (!resolvedCarId) return;
    setRefreshing(true);
    try {
      console.log('[Analytics] Pull-to-refresh: recargando viajes y calificaciones...');
      const currentOrders = await fetchAllOrdersByCar(resolvedCarId);
      setAllOrdersCache(currentOrders);
      processOrders(currentOrders);
    } catch (err) {
      console.warn('[Analytics] Error en refresh:', err);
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
      } else {
        return d.getFullYear() === target.getFullYear();
      }
    }).sort((a, b) => new Date(b.createdAt!).getTime() - new Date(a.createdAt!).getTime());
  }, [allOrders, activeTab, currentDate]);

  // ─── Enriquecimiento de direcciones en background ───────────────────────────
  useEffect(() => {
    if (filteredData.length === 0) return;

    // Solo geocodificamos los primeros 15 viajes de la vista actual para máxima velocidad
    const visibleData = filteredData.slice(0, 15);

    const needsGeocoding = visibleData.some(
      o => !o.originAddress || o.originAddress === 'Origen' || !o.destAddress || o.destAddress === 'Destino'
    );

    if (needsGeocoding) {
      const runGeocoding = async () => {
        try {
          const enriched = await Promise.all(
            visibleData.map(async (o) => {
              const hasOrigin = o.originAddress && o.originAddress !== 'Origen';
              const hasDest = o.destAddress && o.destAddress !== 'Destino';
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
          console.warn('[Analytics] Background geocoding error:', err);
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

  const chartStats = useMemo(() => {
    if (activeTab === 'day' || activeTab === 'week') {
      return buildWeekStats(allOrders, currentDate);
    } else if (activeTab === 'month') {
      return buildMonthStats(allOrders, currentDate);
    } else {
      return buildYearStats(allOrders, currentDate);
    }
  }, [allOrders, activeTab, currentDate]);

  const chartTitle = useMemo(() => {
    if (activeTab === 'day' || activeTab === 'week') {
      return 'VIAJES REALIZADOS ESTA SEMANA';
    } else if (activeTab === 'month') {
      return 'VIAJES REALIZADOS ESTE MES (POR SEMANA)';
    } else {
      return 'VIAJES REALIZADOS ESTE AÑO (POR MES)';
    }
  }, [activeTab]);

  const levelLabel = useMemo(() => {
    return globalMetrics.acceptanceRate >= 90 ? 'NIVEL DIAMANTE'
      : globalMetrics.acceptanceRate >= 80 ? 'NIVEL ORO'
      : 'NIVEL ESTÁNDAR';
  }, [globalMetrics.acceptanceRate]);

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
    } else {
      return currentDate.getFullYear() >= today.getFullYear();
    }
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
      next.setFullYear(next.getFullYear() - 1);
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
      next.setFullYear(next.getFullYear() + 1);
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
      const prev = new Date(cur.getFullYear(), cur.getMonth() - 1, 1);
      const next = new Date(cur.getFullYear(), cur.getMonth() + 1, 1);
      return {
        prev: `< ${prev.toLocaleDateString('es-ES', { month: 'short' })}`,
        cur: getMonthLabel(cur),
        next: `${next.toLocaleDateString('es-ES', { month: 'short' })} >`,
      };
    } else {
      const prev = new Date(cur.getFullYear() - 1, 0, 1);
      const next = new Date(cur.getFullYear() + 1, 0, 1);
      return {
        prev: `< ${prev.getFullYear()}`,
        cur: `${cur.getFullYear()}`,
        next: `${next.getFullYear()} >`,
      };
    }
  }, [currentDate, activeTab]);

  const today = new Date().getDay();

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={onClose} style={styles.backBtn}>
          <Icon name="chevron-back" size={24} color={C.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Mi Rendimiento</Text>
        <View style={{ width: 36 }} />
      </View>

      {loading ? (
        <View style={styles.loadingWrap}>
          <ActivityIndicator size="large" color={C.textPrimary} />
          <Text style={styles.loadingText}>Analizando métricas de manejo reales...</Text>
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

          {/* Navegación por fechas */}
          <View style={styles.dateNavRow}>
            <TouchableOpacity onPress={handlePrev} style={styles.dateNavBtn}>
              <Text style={styles.dateNavSideText}>{navLabels.prev}</Text>
            </TouchableOpacity>
            <Text style={styles.dateNavCenterText}>{navLabels.cur}</Text>
            <TouchableOpacity 
              onPress={handleNext} 
              style={[styles.dateNavBtn, isFuture && { opacity: 0.3 }]}
              disabled={isFuture}
            >
              <Text style={styles.dateNavSideText}>{navLabels.next}</Text>
            </TouchableOpacity>
          </View>

          {/* Gran Display de Ganancias y Viajes del Período */}
          <View style={styles.earningsDisplay}>
            <Text style={styles.earningsAmount}>${periodEarnings.toFixed(2)}</Text>
            <Text style={styles.earningsPeriodLabel}>
              {periodTripsCount} {periodTripsCount === 1 ? 'viaje completado' : 'viajes completados'} en este período
            </Text>
          </View>

          {/* Tarjeta de Nivel y Tasas Reales */}
          <View style={styles.eliteCard}>
            <View style={styles.eliteGlowBg} />
            <View style={styles.eliteHeader}>
              <View style={styles.eliteBadge}>
                <Icon name="trophy" size={14} color="#FBBF24" />
                <Text style={styles.eliteBadgeText}>{levelLabel.toUpperCase()}</Text>
              </View>
              <View style={styles.eliteTripsBadge}>
                <Text style={styles.eliteTripsText}>{allOrders.length} viajes totales</Text>
              </View>
            </View>

            <View style={styles.eliteMetricsContainer}>
              {/* Metric 1 */}
              <View style={styles.eliteMetricRow}>
                <View style={styles.eliteMetricHeader}>
                  <Text style={styles.eliteMetricLabel}>Tasa de Aceptación</Text>
                  <Text style={styles.eliteMetricValue}>{globalMetrics.acceptanceRate.toFixed(1)}%</Text>
                </View>
                <View style={styles.meterTrack}>
                  <View style={[styles.meterFill, { width: `${globalMetrics.acceptanceRate}%`, backgroundColor: '#10B981' }]} />
                  <View style={[styles.meterThreshold, { left: '80%' }]} />
                </View>
                <View style={styles.meterLabels}>
                  <Text style={styles.meterMinMaxText}>0%</Text>
                  <Text style={styles.meterThresholdLabel}>Mín. Oro (80%)</Text>
                  <Text style={styles.meterMinMaxText}>100%</Text>
                </View>
              </View>

              {/* Metric 2 */}
              <View style={styles.eliteMetricRow}>
                <View style={styles.eliteMetricHeader}>
                  <Text style={styles.eliteMetricLabel}>Tasa de Cancelación</Text>
                  <Text style={[styles.eliteMetricValue, { color: globalMetrics.cancellationRate > 15 ? '#EF4444' : '#F59E0B' }]}>
                    {globalMetrics.cancellationRate.toFixed(1)}%
                  </Text>
                </View>
                <View style={styles.meterTrack}>
                  <View style={[
                    styles.meterFill, 
                    { 
                      width: `${Math.min(globalMetrics.cancellationRate * 3.3, 100)}%`, 
                      backgroundColor: globalMetrics.cancellationRate > 15 ? '#EF4444' : '#F59E0B' 
                    }
                  ]} />
                  <View style={[styles.meterThreshold, { left: '50%' }]} />
                </View>
                <View style={styles.meterLabels}>
                  <Text style={styles.meterMinMaxText}>0%</Text>
                  <Text style={styles.meterThresholdLabel}>Límite Max (15%)</Text>
                  <Text style={styles.meterMinMaxText}>30%</Text>
                </View>
              </View>
            </View>

            <TouchableOpacity style={styles.eliteFooterButton} activeOpacity={0.8}>
              <Text style={styles.eliteFooterButtonText}>Ver beneficios y recompensas de Nivel</Text>
              <Icon name="arrow-forward-outline" size={14} color="#22D3EE" />
            </TouchableOpacity>
          </View>

          {/* Eficiencia de Manejo (Rebuild) */}
          <Text style={styles.sectionTitle}>EFICIENCIA Y RENDIMIENTO</Text>
          <View style={styles.performanceCard}>
            <View style={styles.perfHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.perfTitle}>Diagnóstico de Operación</Text>
                <Text style={styles.perfSubtitle}>Datos clave para optimizar tus trayectos y ganancias</Text>
              </View>
              <View style={styles.perfBadge}>
                <Text style={styles.perfBadgeText}>Activo</Text>
              </View>
            </View>

            <View style={styles.perfMetricsRow}>
              {/* Avg Per KM Card */}
              <View style={styles.perfMetricBox}>
                <View style={styles.perfIconRow}>
                  <View style={[styles.perfMiniIconBg, { backgroundColor: '#ECFDF5' }]}>
                    <Icon name="speedometer-outline" size={16} color="#10B981" />
                  </View>
                  <Text style={styles.perfLabel}>Ganancia / KM</Text>
                </View>
                <Text style={styles.perfValue}>${globalMetrics.avgPerKm.toFixed(2)}</Text>
                <View style={styles.progressTrack}>
                  <View style={[styles.progressBar, { width: `${Math.min((globalMetrics.avgPerKm / 50) * 100, 100)}%` }]} />
                </View>
                <Text style={styles.progressHint}>
                  {globalMetrics.avgPerKm >= 30 ? '¡Excelente rendimiento!' : 'Meta óptima: $30/km'}
                </Text>
              </View>

              {/* Multiplier Card */}
              <View style={styles.perfMetricBox}>
                <View style={styles.perfIconRow}>
                  <View style={[styles.perfMiniIconBg, { backgroundColor: '#FFFBEB' }]}>
                    <Icon name="trending-up-outline" size={16} color="#F59E0B" />
                  </View>
                  <Text style={styles.perfLabel}>Multiplicador</Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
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
          </View>

          {/* Gráfico de Viajes por Período */}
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
          {filteredData.length === 0 ? (
            <View style={styles.emptyTripsBox}>
              <Icon name="car-outline" size={32} color="#9CA3AF" />
              <Text style={styles.emptyText}>
                No hay viajes completados en este período.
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
            durationMin={selectedTrip.duration ?? 0}
            onContinue={() => setSelectedTrip(null)}
          />
        )}
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#FAF9F6' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 56,
    paddingBottom: 20,
    paddingHorizontal: 20,
    backgroundColor: '#FAF9F6',
  },
  backBtn: { padding: 8, backgroundColor: '#FFFFFF', borderRadius: 20, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 4, elevation: 2 },
  headerTitle: { color: '#0F172A', fontSize: 20, fontWeight: '800', letterSpacing: -0.5 },
  loadingWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  loadingText: { color: C.textSecond, fontSize: 14 },
  scroll: { padding: 20 },

  // Tabs
  tabsContainer: { marginVertical: 4, marginBottom: 12 },
  tabsWrapper: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    borderRadius: 28,
    padding: 6,
  },
  tabButton: {
    flex: 1,
    paddingVertical: 12,
    alignItems: 'center',
    borderRadius: 24,
  },
  tabButtonActive: {
    backgroundColor: '#FFFFFF',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },
  tabText: { color: '#64748B', fontSize: 14, fontWeight: '600' },
  tabTextActive: { color: '#0F172A', fontWeight: '800' },

  // Date Nav
  dateNavRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    marginVertical: 10,
  },
  dateNavBtn: { paddingVertical: 6, paddingHorizontal: 10 },
  dateNavSideText: { color: '#78716C', fontSize: 13, fontWeight: '600' },
  dateNavCenterText: { color: C.textPrimary, fontSize: 15, fontWeight: '700', textTransform: 'capitalize' },

  // Earnings Display
  earningsDisplay: { alignItems: 'center', marginVertical: 16, marginBottom: 32 },
  earningsAmount: { color: '#0F172A', fontSize: 64, fontWeight: '900', letterSpacing: -2 },
  earningsPeriodLabel: { color: '#64748B', fontSize: 14, fontWeight: '600', marginTop: 6 },

  sectionTitle: {
    color: '#9CA3AF',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.2,
    marginTop: 16,
    marginBottom: 12,
    marginLeft: 4,
  },

  // Elite Card
  eliteCard: {
    backgroundColor: '#0F172A',
    borderRadius: 24,
    padding: 24,
    marginBottom: 24,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.25,
    shadowRadius: 16,
    elevation: 10,
    borderWidth: 1,
    borderColor: '#334155',
    position: 'relative',
    overflow: 'hidden',
  },
  eliteGlowBg: {
    position: 'absolute',
    top: -80,
    right: -80,
    width: 200,
    height: 200,
    borderRadius: 100,
    backgroundColor: 'rgba(56, 189, 248, 0.1)',
  },
  eliteHeader: { 
    flexDirection: 'row', 
    justifyContent: 'space-between', 
    alignItems: 'center', 
    marginBottom: 20 
  },
  eliteBadge: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    backgroundColor: 'rgba(212,175,55,0.15)', 
    paddingHorizontal: 12, 
    paddingVertical: 6, 
    borderRadius: 24, 
    gap: 6, 
    borderWidth: 1, 
    borderColor: 'rgba(212,175,55,0.3)' 
  },
  eliteBadgeText: { 
    color: '#FCD34D', 
    fontSize: 11, 
    fontWeight: '800', 
    letterSpacing: 0.5 
  },
  eliteTripsBadge: {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  eliteTripsText: { 
    color: '#E2E8F0', 
    fontSize: 12, 
    fontWeight: '700' 
  },
  eliteMetricsContainer: {
    gap: 20,
    marginBottom: 16,
  },
  eliteMetricRow: {
    gap: 8,
  },
  eliteMetricHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  eliteMetricLabel: { 
    color: '#94A3B8', 
    fontSize: 13, 
    fontWeight: '600' 
  },
  eliteMetricValue: { 
    color: '#FFFFFF', 
    fontSize: 20, 
    fontWeight: '900' 
  },
  meterTrack: {
    height: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderRadius: 4,
    position: 'relative',
    overflow: 'hidden',
  },
  meterFill: {
    height: '100%',
    borderRadius: 4,
  },
  meterThreshold: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 2,
    backgroundColor: '#FFFFFF',
    opacity: 0.5,
  },
  meterLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  meterMinMaxText: {
    color: '#475569',
    fontSize: 10,
    fontWeight: '600',
  },
  meterThresholdLabel: {
    color: '#64748B',
    fontSize: 10,
    fontWeight: '700',
  },
  eliteFooterButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.06)',
    marginTop: 8,
  },
  eliteFooterButtonText: {
    color: '#22D3EE',
    fontSize: 12,
    fontWeight: '700',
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
  barFillSelected: { backgroundColor: '#38BDF8' },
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
    color: '#38BDF8',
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
    backgroundColor: 'rgba(34,197,94,0.1)',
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
  perfHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 20,
  },
  perfTitle: {
    color: '#0F172A',
    fontSize: 16,
    fontWeight: '900',
    letterSpacing: -0.3,
  },
  perfSubtitle: {
    color: '#64748B',
    fontSize: 12,
    fontWeight: '500',
    marginTop: 2,
  },
  perfBadge: {
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  perfBadgeText: {
    color: '#047857',
    fontSize: 11,
    fontWeight: '700',
  },
  perfMetricsRow: {
    flexDirection: 'row',
    gap: 16,
  },
  perfMetricBox: {
    flex: 1,
    backgroundColor: '#F8FAFC',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#F1F5F9',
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
    alignItems: 'center',
    justifyContent: 'center',
  },
  perfLabel: {
    color: '#64748B',
    fontSize: 12,
    fontWeight: '700',
  },
  perfValue: {
    color: '#0F172A',
    fontSize: 22,
    fontWeight: '900',
    letterSpacing: -0.5,
  },
  progressTrack: {
    height: 6,
    backgroundColor: '#E2E8F0',
    borderRadius: 3,
    marginTop: 12,
    overflow: 'hidden',
  },
  progressBar: {
    height: '100%',
    backgroundColor: '#10B981',
    borderRadius: 3,
  },
  progressHint: {
    color: '#64748B',
    fontSize: 11,
    fontWeight: '600',
    marginTop: 6,
  },
  surgeBadge: {
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
  },
  surgeBadgeText: {
    color: '#D97706',
    fontSize: 10,
    fontWeight: '700',
  },
  multiplierHint: {
    color: '#64748B',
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
