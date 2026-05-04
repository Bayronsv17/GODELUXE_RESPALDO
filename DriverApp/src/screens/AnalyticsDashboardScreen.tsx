import React, { useEffect, useState, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { T } from '../theme/typography';
import { C } from '../theme/colors';
import { fetchCompletedOrders } from '../services/amplifyDataService';
import { estimateFareFromCoords } from '../utils/fareUtils';
import { useDriverStore } from '../store/useDriverStore';
import { useOrderStore } from '../store/useOrderStore';

interface DayStats {
  label: string;
  earnings: number;
  trips: number;
}

interface Props {
  onClose: () => void;
}

/** Agrupa órdenes por día de la semana y calcula estadísticas */
function buildWeekStats(orders: any[], multiplier: number): DayStats[] {
  const days = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  const stats: DayStats[] = days.map((label) => ({ label, earnings: 0, trips: 0 }));

  for (const o of orders) {
    if (!o.createdAt) continue;
    const d = new Date(o.createdAt).getDay();
    const fare = o.fareTotal || estimateFareFromCoords(o.originLatitude, o.originLongitude, o.destLatitude, o.destLongitude, multiplier);
    stats[d].earnings += fare;
    stats[d].trips += 1;
  }
  return stats;
}

export default function AnalyticsDashboardScreen({ onClose }: Props) {
  const { driverAccount: user } = useDriverStore();
  const { totalEarnings: todayEarnings } = useOrderStore();
  const multiplier = user?.earningsMultiplier ?? 1;

  const [loading, setLoading] = useState(true);
  const [weekStats, setWeekStats] = useState<DayStats[]>([]);
  const [totalTrips, setTotalTrips] = useState(0);
  const [totalWeekEarnings, setTotalWeekEarnings] = useState(0);
  const [peakHour, setPeakHour] = useState<string | null>(null);
  const [selectedDayIndex, setSelectedDayIndex] = useState<number | null>(new Date().getDay());

  useEffect(() => {
    if (user?.userId) void fetchData();
  }, [user?.userId]);

  const fetchData = async () => {
    setLoading(true);
    let all: any[] = [];
    
    try {
      if (user?.userId) {
        // Obtener viajes completados desde AppSync (godeluxe-dev)
        const { activeOrder } = useOrderStore.getState() as any;
        const carId = (activeOrder as any)?.carId ?? null;
        // Buscamos via listOrders en AppSync filtrando por status COMPLETED
        // Sin carId disponible, cargamos un array vacío (el conductor aun no tiene historial)
        const result = carId ? await fetchCompletedOrders(carId) : [];
        if (result.length > 0) {
          all = result.map((o: any) => ({
            id: o.id,
            fareTotal: o.fareTotal ?? 0,
            originLatitude: o.originLatitude,
            originLongitude: o.originLongitude,
            destLatitude: o.destLatitude,
            destLongitude: o.destLongitude,
            createdAt: o.createdAt,
          }));
          console.log(`[Analytics] AppSync: ${all.length} viajes completados cargados.`);
        }
      }
    } catch (e) {
      console.warn('[Analytics] Data fetch failed:', e);
    }

    try {
      // 3. Calcular estadísticas semanales (semana actual)
      const now = new Date();
      const weekStart = new Date(now);
      weekStart.setDate(now.getDate() - now.getDay()); // domingo pasado
      weekStart.setHours(0, 0, 0, 0);

      const thisWeek = all.filter((o) => new Date(o.createdAt) >= weekStart);
      const stats = buildWeekStats(thisWeek, multiplier);
      
      setWeekStats(stats);
      setTotalTrips(thisWeek.length);
      setTotalWeekEarnings(stats.reduce((s, d) => s + d.earnings, 0));

      // 4. Hora pico (de todas las órdenes)
      const hourBuckets: Record<number, number> = {};
      for (const o of all) {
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
    } catch (e) {
      console.error('[Analytics] Error processing stats:', e);
    } finally {
      setLoading(false);
    }
  };

  // Barra de progreso relativa al día con más ganancias
  const maxEarnings = useMemo(
    () => Math.max(...weekStats.map((d) => d.earnings), 1),
    [weekStats],
  );

  const today = new Date().getDay();

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity
          onPress={onClose}
          style={styles.backBtn}
          accessibilityRole="button"
          accessibilityLabel="Cerrar analítica"
        >
          <Icon name="chevron-back" size={24} color={C.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Analítica</Text>
        <View style={{ width: 44 }} />
      </View>

      {loading ? (
        <View style={styles.loadingWrap}>
          <ActivityIndicator size="large" color={C.textPrimary} />
          <Text style={styles.loadingText}>Calculando estadísticas...</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>

          {/* ─── KPI Cards ─── */}
          <View style={styles.kpiRow}>
            <View style={[styles.kpiCard, styles.kpiCardActive]}>
              <Icon name="cash-outline" size={20} color={C.textPrimary} />
              <Text style={styles.kpiValue}>${todayEarnings.toFixed(2)}</Text>
              <Text style={styles.kpiLabel}>Hoy</Text>
            </View>
            <View style={styles.kpiCard}>
              <Icon name="calendar-outline" size={20} color={C.textPrimary} />
              <Text style={styles.kpiValue}>${totalWeekEarnings.toFixed(2)}</Text>
              <Text style={styles.kpiLabel}>Esta semana</Text>
            </View>
            <View style={styles.kpiCard}>
              <Icon name="car-outline" size={20} color={C.textPrimary} />
              <Text style={styles.kpiValue}>{totalTrips}</Text>
              <Text style={styles.kpiLabel}>Viajes</Text>
            </View>
          </View>

          {/* ─── Multiplicador ─── */}
          <View style={styles.multiplierCard}>
            <Icon name="trending-up-outline" size={18} color={C.textPrimary} />
            <Text style={styles.multiplierText}>
              Multiplicador activo:{' '}
              <Text style={styles.multiplierValue}>×{multiplier.toFixed(2)}</Text>
            </Text>
          </View>

          {/* ─── Hora pico ─── */}
          {peakHour && (
            <View style={styles.peakCard}>
              <Icon name="flash-outline" size={18} color="#38bdf8" />
              <View>
                <Text style={styles.peakLabel}>Hora pico histórica</Text>
                <Text style={styles.peakValue}>{peakHour}</Text>
              </View>
            </View>
          )}

          {/* ─── Barras semanales ─── */}
          <Text style={styles.sectionTitle}>GANANCIAS POR DÍA — ESTA SEMANA</Text>
          <View style={styles.barsCard}>
            {weekStats.map((day, i) => {
              const isToday = i === today;
              const isSelected = i === selectedDayIndex;
              const ratio = day.earnings / maxEarnings;
              return (
                <TouchableOpacity 
                   key={day.label} 
                   style={styles.barCol}
                   onPress={() => setSelectedDayIndex(i)}
                   activeOpacity={0.8}
                >
                  <Text style={[styles.barAmount, isSelected && styles.barAmountSelected]}>
                    {isSelected ? `$${day.earnings.toFixed(0)}` : (day.earnings > 20 ? `$${day.earnings.toFixed(0)}` : '')}
                  </Text>
                  <View style={styles.barTrack}>
                    <View
                      style={[
                        styles.barFill,
                        { height: `${Math.round(ratio * 92) + 8}%` },
                        isSelected ? styles.barFillSelected : (isToday ? styles.barFillToday : styles.barFillDefault),
                        day.earnings === 0 && styles.barFillEmpty,
                      ]}
                    />
                  </View>
                  <Text style={[styles.barLabel, (isSelected || isToday) && styles.barLabelActive]}>
                    {day.label}
                  </Text>
                  {isToday && <View style={styles.todayDot} />}
                </TouchableOpacity>
              );
            })}
          </View>

          {/* ─── Trips por día ─── */}
          <Text style={styles.sectionTitle}>VIAJES POR DÍA</Text>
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
                        isSelected ? styles.tripBarFillSelected : (i === today ? styles.tripBarFillToday : styles.tripBarFillDefault),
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
  container: { flex: 1, backgroundColor: C.bgPrimary },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 52,
    paddingBottom: 16,
    paddingHorizontal: 16,
    backgroundColor: C.bgPrimary,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
  },
  backBtn: {
    width: 36, height: 36, borderRadius: 18,
    backgroundColor: C.bgCardLight, alignItems: 'center', justifyContent: 'center',
  },
  headerTitle: { color: C.textPrimary, ...T.h3 },
  loadingWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  loadingText: { color: C.textSecond, fontSize: 14 },
  scroll: { padding: 20 },
  // KPI
  kpiRow: { flexDirection: 'row', gap: 10, marginBottom: 16 },
  kpiCard: {
    flex: 1, backgroundColor: C.bgSecondary, borderRadius: 16, padding: 16,
    alignItems: 'center', gap: 6,
  },
  kpiCardActive: { backgroundColor: C.bgCardLight },
  kpiValue: { color: C.textPrimary, ...T.h3, fontSize: 18 },
  kpiLabel: { color: C.textSecond, ...T.label, fontSize: 10 },
  // Multiplier
  multiplierCard: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    backgroundColor: C.bgSecondary, borderRadius: 14, padding: 14, marginBottom: 12,
  },
  multiplierText: { color: C.textSecond, ...T.body, fontSize: 13 },
  multiplierValue: { color: C.textPrimary, ...T.h3, fontSize: 15 },
  // Peak
  peakCard: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: 'rgba(56,189,248,0.08)', borderWidth: 1,
    borderColor: 'rgba(56,189,248,0.2)', borderRadius: 14, padding: 14, marginBottom: 20,
  },
  peakLabel: { color: '#AEAEB2', ...T.label, fontSize: 10 },
  peakValue: { color: '#38bdf8', ...T.h2, fontSize: 18 },
  // Bars
  sectionTitle: {
    color: C.textSecond, fontSize: 10, fontWeight: '700',
    letterSpacing: 1.2, marginBottom: 12, marginLeft: 2,
  },
  barsCard: {
    backgroundColor: C.bgSecondary, borderRadius: 18, borderWidth: 1,
    borderColor: C.border, padding: 16, flexDirection: 'row',
    alignItems: 'flex-end', justifyContent: 'space-around',
    height: 180, marginBottom: 20,
  },
  barCol: { alignItems: 'center', flex: 1, height: '100%', justifyContent: 'flex-end', gap: 4 },
  barAmount: { color: C.textSecond, fontSize: 8, fontWeight: '700', marginBottom: 2 },
  barAmountSelected: { color: C.textPrimary, fontSize: 10, fontWeight: '800' },
  barTrack: {
    width: 28, height: 100, backgroundColor: C.border,
    borderRadius: 6, overflow: 'hidden', justifyContent: 'flex-end',
  },
  barFill: { width: '100%', borderRadius: 6, minHeight: 6 },
  barFillDefault: { backgroundColor: C.textSecond },
  barFillToday: { backgroundColor: C.textPrimary },
  barFillSelected: { backgroundColor: C.gold },
  barFillEmpty: { backgroundColor: 'transparent' },
  barLabel: { color: C.textSecond, ...T.label, fontSize: 10, marginTop: 4 },
  barLabelActive: { color: C.textPrimary, fontWeight: '800' },
  todayDot: { width: 4, height: 4, borderRadius: 2, backgroundColor: C.textPrimary, marginTop: 2 },
  
  // Trips horizontal bars
  tripsCard: {
    backgroundColor: C.bgSecondary, borderRadius: 18, borderWidth: 1,
    borderColor: C.border, padding: 12, gap: 4, marginBottom: 20,
  },
  tripRow: { 
    flexDirection: 'row', alignItems: 'center', gap: 10, 
    paddingVertical: 8, paddingHorizontal: 8, borderRadius: 10 
  },
  tripRowSelected: { backgroundColor: C.bgCardLight },
  tripDay: { color: C.textSecond, fontSize: 12, fontWeight: '600', width: 32 },
  tripDayToday: { color: C.textPrimary },
  tripDaySelected: { color: '#38bdf8', fontWeight: '800' },
  tripBarTrack: {
    flex: 1, height: 6, backgroundColor: C.border,
    borderRadius: 3, overflow: 'hidden',
  },
  tripBarFill: { height: '100%', borderRadius: 3, minWidth: 4 },
  tripBarFillDefault: { backgroundColor: C.textSecond },
  tripBarFillToday: { backgroundColor: C.textPrimary },
  tripBarFillSelected: { backgroundColor: '#38bdf8' },
  tripCount: { color: C.textSecond, fontSize: 12, fontWeight: '700', width: 22, textAlign: 'right' },
  tripCountSelected: { color: C.textPrimary },
});
