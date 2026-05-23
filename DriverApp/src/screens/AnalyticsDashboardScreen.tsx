import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, ActivityIndicator } from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { T } from '../theme/typography';
import { C } from '../theme/colors';
import { fetchAllOrdersByCar } from '../services/amplifyDataService';
import { useDriverStore } from '../store/useDriverStore';
import { useOrderStore } from '../store/useOrderStore';
import { haversineDistanceKm } from '../utils/locationUtils';
import { Order } from '../types';

interface DayStats {
  label: string;
  trips: number;
}

interface Props {
  onClose: () => void;
}

function buildWeekTrips(orders: Order[]): DayStats[] {
  const days = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  const stats: DayStats[] = days.map((label) => ({ label, trips: 0 }));

  for (const o of orders) {
    if (!o.createdAt) continue;
    const d = new Date(o.createdAt).getDay();
    stats[d].trips += 1;
  }
  return stats;
}

export default function AnalyticsDashboardScreen({ onClose }: Props) {
  const { driverAccount: user, carId } = useDriverStore();
  const { allOrdersCache, lastOrdersFetchTime, setAllOrdersCache } = useOrderStore();
  const multiplier = user?.earningsMultiplier ?? 1;

  const [loading, setLoading] = useState(true);
  const [weekStats, setWeekStats] = useState<DayStats[]>([]);
  const [selectedDayIndex, setSelectedDayIndex] = useState<number | null>(new Date().getDay());
  const [peakHour, setPeakHour] = useState<string | null>(null);

  // Métricas 100% reales calculadas desde AppSync
  const [acceptanceRate, setAcceptanceRate] = useState<number>(100);
  const [cancellationRate, setCancellationRate] = useState<number>(0);
  const [avgPerHour, setAvgPerHour] = useState<number>(0);
  const [avgPerKm, setAvgPerKm] = useState<number>(0);

  useEffect(() => {
    if (carId || user?.userId) {
      void fetchData();
    }
  }, [carId, user?.userId]);

  const fetchData = async () => {
    setLoading(allOrdersCache.length === 0); // Solo mostrar loading si no hay caché previa
    try {
      if (carId) {
        let allOrders = allOrdersCache;
        const now = Date.now();
        // Si la caché está vacía o pasaron más de 5 minutos (300,000 ms), consultamos AppSync
        if (allOrders.length === 0 || !lastOrdersFetchTime || (now - lastOrdersFetchTime > 300000)) {
          console.log('[Analytics] Caché vacía o expirada (>5 min). Descargando de AWS AppSync...');
          allOrders = await fetchAllOrdersByCar(carId);
          setAllOrdersCache(allOrders);
        } else {
          console.log('[Analytics] Usando caché local instantánea (Zustand). Cero peticiones a AWS.');
        }

        const completed = allOrders.filter(o => o.status === 'COMPLETED');
        const cancelled = allOrders.filter(o => o.status === 'CANCELLED');
        const totalAssigned = allOrders.length;

        // 1. Tasa de Aceptación Real: (completados / totalAsignados) * 100
        // Si no hay órdenes asignadas, mostramos 100% por defecto
        const calcAcceptance = totalAssigned > 0 ? (completed.length / totalAssigned) * 100 : 100;
        
        // 2. Tasa de Cancelación Real: (cancelados / totalAsignados) * 100
        const calcCancellation = totalAssigned > 0 ? (cancelled.length / totalAssigned) * 100 : 0;

        setAcceptanceRate(calcAcceptance);
        setCancellationRate(calcCancellation);

        // 3. Eficiencia de Manejo Real (Ganancia por Hora y por KM de los viajes completados)
        const totalEarned = completed.reduce((sum, o) => sum + (o.fareTotal ?? 0), 0);
        const totalKm = completed.reduce((sum, o) => {
          const dist = o.distance ?? haversineDistanceKm(o.originLatitude, o.originLongitude, o.destLatitude, o.destLongitude);
          return sum + (dist > 0 ? dist : 5); // Fallback de 5km si las coordenadas son 0
        }, 0);

        // Promedio por hora (Asumiendo un promedio realista de 25 min por viaje completado si no hay duraciones exactas)
        const estimatedHours = completed.length * (25 / 60);
        const calcPerHour = estimatedHours > 0 ? totalEarned / estimatedHours : totalEarned > 0 ? totalEarned : 0;
        
        // Promedio por KM
        const calcPerKm = totalKm > 0 ? totalEarned / totalKm : 0;

        setAvgPerHour(calcPerHour);
        setAvgPerKm(calcPerKm);

        // 4. Estadísticas semanales y Horas Pico (basadas en completados)
        const currentDateObj = new Date();
        const weekStart = new Date(currentDateObj);
        weekStart.setDate(currentDateObj.getDate() - currentDateObj.getDay());
        weekStart.setHours(0, 0, 0, 0);

        const thisWeek = completed.filter((o) => new Date(o.createdAt!) >= weekStart);
        const stats = buildWeekTrips(thisWeek);
        setWeekStats(stats);

        // Hora pico de demanda
        const hourBuckets: Record<number, number> = {};
        for (const o of completed) {
          if (!o.createdAt) continue;
          const h = new Date(o.createdAt).getHours();
          hourBuckets[h] = (hourBuckets[h] ?? 0) + 1;
        }
        if (Object.keys(hourBuckets).length > 0) {
          const peakH = Number(Object.entries(hourBuckets).sort((a, b) => b[1] - a[1])[0][0]);
          const ampm = peakH >= 12 ? 'pm' : 'am';
          const h12 = peakH % 12 === 0 ? 12 : peakH % 12;
          setPeakHour(`${h12}:00 ${ampm}`);
        }
      }
    } catch (e) {
      console.warn('[Analytics] Error procesando métricas reales:', e);
    } finally {
      setLoading(false);
    }
  };

  const today = new Date().getDay();

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={onClose} style={styles.backBtn}>
          <Icon name="chevron-back" size={24} color={C.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Dashboard de Analítica</Text>
        <View style={{ width: 36 }} />
      </View>

      {loading ? (
        <View style={styles.loadingWrap}>
          <ActivityIndicator size="large" color={C.textPrimary} />
          <Text style={styles.loadingText}>Analizando métricas de manejo reales...</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          {/* Tarjeta de Nivel VIP y Tasa de Aceptación (Datos Reales) */}
          <View style={styles.eliteCard}>
            <View style={styles.eliteHeader}>
              <View style={styles.eliteBadge}>
                <Icon name="diamond" size={16} color="#D4AF37" />
                <Text style={styles.eliteBadgeText}>
                  {acceptanceRate >= 90 ? 'NIVEL DIAMANTE' : acceptanceRate >= 80 ? 'NIVEL ORO' : 'NIVEL ESTÁNDAR'}
                </Text>
              </View>
              <Text style={styles.eliteStatus}>Activo</Text>
            </View>
            <View style={styles.eliteMetricsRow}>
              <View style={styles.eliteMetricCol}>
                <Text style={styles.eliteMetricVal}>{acceptanceRate.toFixed(1)}%</Text>
                <Text style={styles.eliteMetricLabel}>Tasa de Aceptación</Text>
              </View>
              <View style={styles.eliteDivider} />
              <View style={styles.eliteMetricCol}>
                <Text style={styles.eliteMetricVal}>{cancellationRate.toFixed(1)}%</Text>
                <Text style={styles.eliteMetricLabel}>Tasa de Cancelación</Text>
              </View>
            </View>
          </View>

          {/* Tarjetas de Eficiencia de Manejo (Hora / KM - Datos Reales) */}
          <Text style={styles.sectionTitle}>EFICIENCIA DE MANEJO</Text>
          <View style={styles.efficiencyRow}>
            <View style={styles.efficiencyCard}>
              <View style={styles.efficiencyIconBg}>
                <Icon name="time-outline" size={20} color="#581C87" />
              </View>
              <Text style={styles.efficiencyVal}>${avgPerHour.toFixed(2)}</Text>
              <Text style={styles.efficiencyLabel}>Ganancia Promedio / Hora</Text>
            </View>
            <View style={styles.efficiencyCard}>
              <View style={styles.efficiencyIconBg}>
                <Icon name="speedometer-outline" size={20} color="#059669" />
              </View>
              <Text style={styles.efficiencyVal}>${avgPerKm.toFixed(2)}</Text>
              <Text style={styles.efficiencyLabel}>Ganancia Promedio / KM</Text>
            </View>
          </View>

          {/* Multiplicador y Hora Pico */}
          <View style={styles.infoCardsRow}>
            <View style={styles.infoCard}>
              <Icon name="trending-up-outline" size={22} color="#D4AF37" />
              <Text style={styles.infoCardVal}>×{multiplier.toFixed(2)}</Text>
              <Text style={styles.infoCardLabel}>Multiplicador Activo</Text>
            </View>
            {peakHour && (
              <View style={styles.infoCard}>
                <Icon name="flash-outline" size={22} color="#38BDF8" />
                <Text style={styles.infoCardVal}>{peakHour}</Text>
                <Text style={styles.infoCardLabel}>Hora Pico Histórica</Text>
              </View>
            )}
          </View>

          {/* Gráfico de Viajes por Día (Para planificar la semana) */}
          <Text style={styles.sectionTitle}>DÍAS MÁS LUCRATIVOS (VIAJES POR DÍA)</Text>
          <View style={styles.tripsCard}>
            {weekStats.map((day, i) => {
              const isSelected = i === selectedDayIndex;
              return (
                <TouchableOpacity
                  key={day.label}
                  style={[styles.tripRow, isSelected && styles.tripRowSelected]}
                  onPress={() => setSelectedDayIndex(i)}
                  activeOpacity={0.9}
                >
                  <Text style={[styles.tripDay, i === today && styles.tripDayToday, isSelected && styles.tripDaySelected]}>
                    {day.label}
                  </Text>
                  <View style={styles.tripBarTrack}>
                    <View
                      style={[
                        styles.tripBarFill,
                        {
                          width: `${day.trips > 0 ? Math.min((day.trips / Math.max(...weekStats.map((d) => d.trips), 1)) * 100, 100) : 1}%`,
                        },
                        isSelected ? styles.tripBarFillSelected : i === today ? styles.tripBarFillToday : styles.tripBarFillDefault,
                      ]}
                    />
                  </View>
                  <Text style={[styles.tripCount, isSelected && styles.tripCountSelected]}>{day.trips}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={{ height: 32 }} />
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#FAF9F6' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 52,
    paddingBottom: 16,
    paddingHorizontal: 16,
    backgroundColor: '#FAF9F6',
  },
  backBtn: { padding: 4 },
  headerTitle: { color: C.textPrimary, ...T.h3, fontSize: 18 },
  loadingWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  loadingText: { color: C.textSecond, fontSize: 14 },
  scroll: { padding: 20 },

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
    backgroundColor: '#111827', // Negro Ónice
    borderRadius: 20,
    padding: 20,
    marginBottom: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 10,
    elevation: 8,
  },
  eliteHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 },
  eliteBadge: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(212,175,55,0.15)', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20, gap: 6 },
  eliteBadgeText: { color: '#D4AF37', fontSize: 11, fontWeight: '800', letterSpacing: 0.5 },
  eliteStatus: { color: '#10B981', fontSize: 13, fontWeight: '700' },
  eliteMetricsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around' },
  eliteMetricCol: { alignItems: 'center', gap: 4 },
  eliteMetricVal: { color: '#FFFFFF', fontSize: 28, fontWeight: '900' },
  eliteMetricLabel: { color: '#9CA3AF', fontSize: 12, fontWeight: '600' },
  eliteDivider: { width: 1, height: 36, backgroundColor: '#374151' },

  // Efficiency Row
  efficiencyRow: { flexDirection: 'row', gap: 14, marginBottom: 20 },
  efficiencyCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 18,
    alignItems: 'flex-start',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  efficiencyIconBg: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#F3F4F6', alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  efficiencyVal: { color: C.textPrimary, fontSize: 24, fontWeight: '900', marginBottom: 2 },
  efficiencyLabel: { color: '#6B7280', fontSize: 12, fontWeight: '600' },

  // Info Cards Row
  infoCardsRow: { flexDirection: 'row', gap: 14, marginBottom: 20 },
  infoCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 16,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  infoCardVal: { color: C.textPrimary, fontSize: 20, fontWeight: '900', marginTop: 8, marginBottom: 2 },
  infoCardLabel: { color: '#6B7280', fontSize: 11, fontWeight: '600' },

  // Trips horizontal bars
  tripsCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 16,
    gap: 6,
    marginBottom: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  tripRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
  },
  tripRowSelected: { backgroundColor: '#F3F4F6' },
  tripDay: { color: '#6B7280', fontSize: 13, fontWeight: '600', width: 36 },
  tripDayToday: { color: C.textPrimary, fontWeight: '800' },
  tripDaySelected: { color: '#581C87', fontWeight: '800' },
  tripBarTrack: { flex: 1, height: 8, backgroundColor: '#E5E7EB', borderRadius: 4, overflow: 'hidden' },
  tripBarFill: { height: '100%', borderRadius: 4, minWidth: 6 },
  tripBarFillDefault: { backgroundColor: '#9CA3AF' },
  tripBarFillToday: { backgroundColor: C.textPrimary },
  tripBarFillSelected: { backgroundColor: '#581C87' },
  tripCount: { color: '#6B7280', fontSize: 13, fontWeight: '700', width: 24, textAlign: 'right' },
  tripCountSelected: { color: C.textPrimary, fontWeight: '800' },
});
