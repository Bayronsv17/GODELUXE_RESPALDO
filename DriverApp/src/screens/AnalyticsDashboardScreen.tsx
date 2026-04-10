/**
 * AnalyticsDashboardScreen.tsx — US-70
 * Dashboard de analítica del conductor:
 * - Ganancias de hoy (del store Zustand)
 * - Historial semanal desde AppSync
 * - Mejor día y hora pico
 * - Barras de ganancias diarias sin librería externa
 */
import React, { useEffect, useState, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { client } from '../services/amplifyConfig';
import { listCarsByUser, ordersByCarId } from '../graphql/queries';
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
    const fare = estimateFareFromCoords(o.originLat, o.originLng, o.destLat, o.destLng, multiplier);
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

  useEffect(() => {
    if (user?.userId) void fetchData();
  }, [user?.userId]);

  const fetchData = async () => {
    if (!user) return;
    try {
      setLoading(true);
      // 1. Obtener el Car del conductor
      const carsRes: any = await client.graphql({
        query: listCarsByUser,
        variables: { userId: user.userId },
      });
      const car = carsRes?.data?.listCars?.items?.[0];
      if (!car) return;

      // 2. Últimas 50 órdenes completadas
      const ordersRes: any = await client.graphql({
        query: ordersByCarId,
        variables: { carId: car.id, limit: 50 },
      });
      const all: any[] = (ordersRes?.data?.ordersByCarId?.items ?? []).filter(
        (o: any) => o.status === 'COMPLETED',
      );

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
      console.warn('[Analytics] Error:', e);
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
          <Icon name="arrow-left" size={22} color="#FFFFFF" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Analítica</Text>
        <View style={{ width: 36 }} />
      </View>

      {loading ? (
        <View style={styles.loadingWrap}>
          <ActivityIndicator size="large" color="#F5C518" />
          <Text style={styles.loadingText}>Calculando estadísticas...</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>

          {/* ─── KPI Cards ─── */}
          <View style={styles.kpiRow}>
            <View style={[styles.kpiCard, styles.kpiCardGold]}>
              <Icon name="cash" size={20} color="#F5C518" />
              <Text style={styles.kpiValue}>${todayEarnings.toFixed(2)}</Text>
              <Text style={styles.kpiLabel}>Hoy</Text>
            </View>
            <View style={styles.kpiCard}>
              <Icon name="calendar-week" size={20} color="#a78bfa" />
              <Text style={styles.kpiValue}>${totalWeekEarnings.toFixed(2)}</Text>
              <Text style={styles.kpiLabel}>Esta semana</Text>
            </View>
            <View style={styles.kpiCard}>
              <Icon name="car-multiple" size={20} color="#38bdf8" />
              <Text style={styles.kpiValue}>{totalTrips}</Text>
              <Text style={styles.kpiLabel}>Viajes</Text>
            </View>
          </View>

          {/* ─── Multiplicador ─── */}
          <View style={styles.multiplierCard}>
            <Icon name="trending-up" size={18} color="#F5C518" />
            <Text style={styles.multiplierText}>
              Multiplicador activo:{' '}
              <Text style={styles.multiplierValue}>×{multiplier.toFixed(2)}</Text>
            </Text>
          </View>

          {/* ─── Hora pico ─── */}
          {peakHour && (
            <View style={styles.peakCard}>
              <Icon name="clock-fast" size={18} color="#fb923c" />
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
              const ratio = day.earnings / maxEarnings;
              return (
                <View key={day.label} style={styles.barCol}>
                  <Text style={styles.barAmount}>
                    {day.earnings > 0 ? `$${day.earnings.toFixed(0)}` : ''}
                  </Text>
                  <View style={styles.barTrack}>
                    <View
                      style={[
                        styles.barFill,
                        { height: `${Math.round(ratio * 100)}%` },
                        isToday && styles.barFillToday,
                        day.earnings === 0 && styles.barFillEmpty,
                      ]}
                    />
                  </View>
                  <Text style={[styles.barLabel, isToday && styles.barLabelToday]}>
                    {day.label}
                  </Text>
                  {isToday && <View style={styles.todayDot} />}
                </View>
              );
            })}
          </View>

          {/* ─── Trips por día ─── */}
          <Text style={styles.sectionTitle}>VIAJES POR DÍA</Text>
          <View style={styles.tripsCard}>
            {weekStats.map((day, i) => (
              <View key={day.label} style={styles.tripRow}>
                <Text style={[styles.tripDay, i === today && styles.tripDayToday]}>
                  {day.label}
                </Text>
                <View style={styles.tripBarTrack}>
                  <View
                    style={[
                      styles.tripBarFill,
                      {
                        width: `${day.trips > 0 ? Math.min((day.trips / Math.max(...weekStats.map((d) => d.trips), 1)) * 100, 100) : 0}%`,
                      },
                      i === today && styles.tripBarFillToday,
                    ]}
                  />
                </View>
                <Text style={styles.tripCount}>{day.trips}</Text>
              </View>
            ))}
          </View>

          <View style={{ height: 32 }} />
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0A0A0A' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 52,
    paddingBottom: 16,
    paddingHorizontal: 16,
    backgroundColor: '#111111',
    borderBottomWidth: 1,
    borderBottomColor: '#1E1E1E',
  },
  backBtn: {
    width: 36, height: 36, borderRadius: 18,
    backgroundColor: '#1A1A1A', alignItems: 'center', justifyContent: 'center',
  },
  headerTitle: { color: '#FFFFFF', fontSize: 18, fontWeight: '800' },
  loadingWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  loadingText: { color: '#6B6B6B', fontSize: 14 },
  scroll: { padding: 20 },
  // KPI
  kpiRow: { flexDirection: 'row', gap: 10, marginBottom: 16 },
  kpiCard: {
    flex: 1, backgroundColor: '#111111', borderRadius: 16, padding: 16,
    alignItems: 'center', gap: 6, borderWidth: 1, borderColor: '#1E1E1E',
  },
  kpiCardGold: { borderColor: 'rgba(245,197,24,0.3)', backgroundColor: 'rgba(245,197,24,0.06)' },
  kpiValue: { color: '#FFFFFF', fontSize: 20, fontWeight: '900' },
  kpiLabel: { color: '#6B6B6B', fontSize: 11, fontWeight: '600' },
  // Multiplier
  multiplierCard: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    backgroundColor: 'rgba(245,197,24,0.07)', borderWidth: 1,
    borderColor: 'rgba(245,197,24,0.2)', borderRadius: 14, padding: 14, marginBottom: 12,
  },
  multiplierText: { color: '#A0A0A0', fontSize: 14 },
  multiplierValue: { color: '#F5C518', fontWeight: '900', fontSize: 16 },
  // Peak
  peakCard: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: 'rgba(251,146,60,0.08)', borderWidth: 1,
    borderColor: 'rgba(251,146,60,0.2)', borderRadius: 14, padding: 14, marginBottom: 20,
  },
  peakLabel: { color: '#6B6B6B', fontSize: 11, fontWeight: '600' },
  peakValue: { color: '#fb923c', fontSize: 18, fontWeight: '800' },
  // Bars
  sectionTitle: {
    color: '#3A3A3A', fontSize: 10, fontWeight: '700',
    letterSpacing: 1.2, marginBottom: 12, marginLeft: 2,
  },
  barsCard: {
    backgroundColor: '#111111', borderRadius: 18, borderWidth: 1,
    borderColor: '#1E1E1E', padding: 16, flexDirection: 'row',
    alignItems: 'flex-end', justifyContent: 'space-around',
    height: 160, marginBottom: 20,
  },
  barCol: { alignItems: 'center', flex: 1, height: '100%', justifyContent: 'flex-end', gap: 4 },
  barAmount: { color: '#6B6B6B', fontSize: 8, fontWeight: '700' },
  barTrack: {
    width: 22, height: 90, backgroundColor: '#1A1A1A',
    borderRadius: 4, overflow: 'hidden', justifyContent: 'flex-end',
  },
  barFill: { width: '100%', backgroundColor: '#2A3A2A', borderRadius: 4, minHeight: 3 },
  barFillToday: { backgroundColor: '#F5C518' },
  barFillEmpty: { backgroundColor: '#1A1A1A' },
  barLabel: { color: '#6B6B6B', fontSize: 10, fontWeight: '600' },
  barLabelToday: { color: '#F5C518' },
  todayDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: '#F5C518' },
  // Trips horizontal bars
  tripsCard: {
    backgroundColor: '#111111', borderRadius: 18, borderWidth: 1,
    borderColor: '#1E1E1E', padding: 16, gap: 10, marginBottom: 20,
  },
  tripRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  tripDay: { color: '#6B6B6B', fontSize: 12, fontWeight: '600', width: 28 },
  tripDayToday: { color: '#F5C518' },
  tripBarTrack: {
    flex: 1, height: 8, backgroundColor: '#1A1A1A',
    borderRadius: 4, overflow: 'hidden',
  },
  tripBarFill: { height: '100%', backgroundColor: '#2A3A5A', borderRadius: 4, minWidth: 4 },
  tripBarFillToday: { backgroundColor: '#38bdf8' },
  tripCount: { color: '#6B6B6B', fontSize: 12, fontWeight: '700', width: 22, textAlign: 'right' },
});
