import React, { useEffect, useState, memo } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, FlatList } from 'react-native';
import { useTranslation } from 'react-i18next';
import Icon from 'react-native-vector-icons/Ionicons';
import { T } from '../theme/typography';
import { C } from '../theme/colors';
import { DriverAccount, Order } from '../types';
import { estimateFareFromCoords } from '../utils/fareUtils';

import { useDriverStore } from '../store/useDriverStore';
import { getDriverTripHistory } from '../services/goDeluxeApiService';

const EarningsItem = memo(({ item, t }: { item: Order, t: any }) => {
    const date = item.createdAt ? new Date(item.createdAt) : new Date();
    const dateString = date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
    const timeString = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    return (
        <View style={styles.historyCard}>
            <View style={styles.cardHeader}>
                <View style={{ flex: 1, marginRight: 8 }}>
                    <Text style={styles.cardDate}>{dateString} • {timeString}</Text>
                    <Text style={styles.cardRoute} numberOfLines={1}>
                        {item.originAddress || 'Origen'} → {item.destAddress || 'Destino'}
                    </Text>
                </View>
                <Text style={styles.cardFare}>${item.fareTotal?.toFixed(2)}</Text>
            </View>
            <View style={styles.cardFooter}>
                <View style={styles.statusBadge}>
                    <Icon name="checkmark-circle" size={14} color="#22c55e" />
                    <Text style={styles.cardStatus}>{t('history.completed', 'Completado')}</Text>
                </View>
                <Text style={styles.cardId}>#{item.id.slice(-6).toUpperCase()}</Text>
            </View>
        </View>
    );
});

interface Props {
    onClose: () => void;
}

export default function EarningsHistoryScreen({ onClose }: Props) {
    const { driverAccount: user } = useDriverStore();
    const { t } = useTranslation();
    const [loading, setLoading] = useState(true);
    const [orders, setOrders] = useState<Order[]>([]);
    const [totalEarnings, setTotalEarnings] = useState(0);

    useEffect(() => {
        void fetchHistory();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [user?.userId]);

    const fetchHistory = async () => {
        setLoading(true);
        let completedOrders: any[] = [];

        // ─── 1. Intentar obtener historial real del backend REST ──────────────
        if (user?.userId) {
            try {
                const result = await getDriverTripHistory(user.userId);
                if (result.trips && result.trips.length > 0) {
                    // Filtrar solo viajes completados y mapear al shape de Order
                    completedOrders = result.trips
                        .filter((trip) => trip.status === 'completed')
                        .map((trip) => ({
                            id: trip.id,
                            status: 'COMPLETED',
                            originAddress: trip.origin_address,
                            destAddress: trip.destination_address,
                            originLat: trip.origin_coords?.y ?? 0,
                            originLng: trip.origin_coords?.x ?? 0,
                            destLat: trip.destination_coords?.y ?? 0,
                            destLng: trip.destination_coords?.x ?? 0,
                            fareTotal: parseFloat(trip.price) || 0,
                            createdAt: trip.created_at,
                            updatedAt: trip.finished_at ?? trip.created_at,
                        }));
                    console.log(`[EarningsHistory] REST: ${completedOrders.length} viajes completados cargados.`);
                }
            } catch (e) {
                console.warn('[EarningsHistory] Error REST, usando mock:', e);
            }
        }

        // ─── 2. Fallback a lista vacía si no hay (sin datos mock) ────────────
        if (completedOrders.length === 0) {
            console.log('[EarningsHistory] Oficialmente el conductor no tiene viajes completados.');
        }

        try {
            completedOrders.sort((a: any, b: any) => {
                const dateA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
                const dateB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
                return dateB - dateA;
            });

            let total = 0;
            const parsedOrders = completedOrders.map((o: any) => {
                const fare = o.fareTotal || estimateFareFromCoords(
                    o.originLat, o.originLng, o.destLat, o.destLng,
                    user?.earningsMultiplier || 1,
                );
                total += fare;
                return { ...o, fareTotal: fare };
            });

            setOrders(parsedOrders);
            setTotalEarnings(total);
        } catch (e) {
            console.error('Error processing history', e);
        } finally {
            setLoading(false);
        }
    };

    return (
        <View style={styles.container}>
            <View style={styles.header}>
                <TouchableOpacity onPress={onClose} style={styles.backButton}>
                    <Icon name="chevron-back" size={24} color={C.textPrimary} />
                </TouchableOpacity>
                <Text style={styles.title}>{t('history.title', 'Historial de Ganancias')}</Text>
                <View style={{ width: 44 }} />
            </View>

            {loading ? (
                <View style={styles.loadingWrap}>
                    <ActivityIndicator size="large" color="#FFFFFF" />
                    <Text style={styles.loadingText}>{t('history.loading', 'Cargando historial...')}</Text>
                </View>
            ) : (
                <View style={styles.content}>
                    <View style={styles.summaryCard}>
                        <Text style={styles.summaryLabel}>{t('history.totalEarnings', 'Ganancias Totales')}</Text>
                        <Text style={styles.summaryValue}>${totalEarnings.toFixed(2)}</Text>
                        <Text style={styles.summarySub}>{orders.length} {t('history.trips', 'viajes')}</Text>
                    </View>

                    <Text style={styles.listTitle}>{t('history.recentTrips', 'Viajes Recientes')}</Text>

                    <FlatList
                        data={orders}
                        keyExtractor={(item) => item.id}
                        renderItem={({ item }) => <EarningsItem item={item} t={t} />}
                        contentContainerStyle={styles.listContainer}
                        ListEmptyComponent={
                            <Text style={styles.emptyText}>{t('history.empty', 'Aún no has completado viajes.')}</Text>
                        }
                    />
                </View>
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: C.bgPrimary },
    header: {
        paddingTop: 52, paddingBottom: 16, paddingHorizontal: 16,
        flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
        backgroundColor: C.bgPrimary, borderBottomWidth: 1, borderBottomColor: C.border,
    },
    title: { ...T.h3, color: C.textPrimary },
    backButton: { padding: 8 },
    loadingWrap: { flex: 1, justifyContent: 'center', alignItems: 'center' },
    loadingText: { marginTop: 12, color: C.textSecond, fontWeight: '500' },
    content: { flex: 1 },
    summaryCard: {
        margin: 16, padding: 24, backgroundColor: C.bgSecondary, borderRadius: 20,
        alignItems: 'center', borderWidth: 1, borderColor: C.border,
        shadowColor: C.textPrimary, shadowOpacity: 0.1, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 5,
    },
    summaryLabel: { color: C.textSecond, fontSize: 11, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 1.5, marginBottom: 4 },
    summaryValue: { color: C.textPrimary, ...T.h1, fontSize: 44, fontWeight: '900' },
    summarySub: { color: C.success, fontSize: 13, fontWeight: '700', marginTop: 4 },
    listTitle: { marginHorizontal: 16, marginTop: 8, marginBottom: 16, fontSize: 12, fontWeight: '800', color: C.textSecond, textTransform: 'uppercase', letterSpacing: 1.2 },
    listContainer: { paddingHorizontal: 16, paddingBottom: 32 },
    historyCard: { backgroundColor: C.bgCard, padding: 18, borderRadius: 16, marginBottom: 14, borderWidth: 1, borderColor: C.border },
    cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
    cardDate: { color: C.textSecond, fontSize: 12, fontWeight: '600', marginBottom: 4 },
    cardRoute: { color: C.textPrimary, fontSize: 13, fontWeight: '600', flex: 1 },
    cardFare: { color: C.textPrimary, fontSize: 18, fontWeight: '900', textAlign: 'right' },
    cardFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 12, borderTopWidth: 1, borderTopColor: C.border },
    statusBadge: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(34,197,94,0.1)', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, gap: 6 },
    cardStatus: { color: C.success, fontSize: 11, fontWeight: '700' },
    cardId: { color: C.bgCardLight, fontSize: 10, fontWeight: '600' },
    emptyText: { textAlign: 'center', color: C.textSecond, marginTop: 48, fontSize: 14, fontWeight: '500' }
});
