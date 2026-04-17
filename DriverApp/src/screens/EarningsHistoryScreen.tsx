import React, { useEffect, useState, memo } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, FlatList } from 'react-native';
import { useTranslation } from 'react-i18next';
import Icon from 'react-native-vector-icons/Ionicons';
import { T } from '../theme/typography';
import { C } from '../theme/colors';
import { client } from '../services/amplifyConfig';
import { listCarsByUser, ordersByCarId } from '../graphql/queries';
import { DriverAccount, Order } from '../types';
import { estimateFareFromCoords } from '../utils/fareUtils';

import { useDriverStore } from '../store/useDriverStore';

const EarningsItem = memo(({ item, t }: { item: Order, t: any }) => {
    const date = item.createdAt ? new Date(item.createdAt) : new Date();
    const dateString = date.toLocaleDateString();
    const timeString = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    return (
        <View style={styles.historyCard}>
            <View style={styles.cardHeader}>
                <Text style={styles.cardDate}>{dateString} - {timeString}</Text>
                <Text style={styles.cardFare}>${item.fareTotal?.toFixed(2)}</Text>
            </View>
            <View style={styles.cardBody}>
                <Icon name="checkmark-circle" size={16} color="#22c55e" />
                <Text style={styles.cardStatus}>{t('history.completed', 'Viaje Completado')}</Text>
            </View>
            <Text style={styles.cardId}>ID: {item.id.slice(-6).toUpperCase()}</Text>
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
        if (user?.userId) fetchHistory();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [user?.userId]);

    const fetchHistory = async () => {
        if (!user) return;
        try {
            setLoading(true);
            // 1. Fetch user's car
            const carsRes: any = await client.graphql({
                query: listCarsByUser,
                variables: { userId: user.userId },
            });
            const car = carsRes?.data?.listCars?.items?.[0];

            if (!car) {
                setLoading(false);
                return;
            }

            // 2. Fetch completed orders for this car (optimizado con limit limitando RCUs)
            const ordersRes: any = await client.graphql({
                query: ordersByCarId,
                variables: { carId: car.id, limit: 20 },
            });

            let rawOrders = ordersRes?.data?.ordersByCarId?.items || [];

            // Filter only completed
            const completedOrders = rawOrders.filter((o: any) => o.status === 'COMPLETED');

            // Sort by latest
            completedOrders.sort((a: any, b: any) => {
                const dateA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
                const dateB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
                return dateB - dateA; // Descending
            });

            // Calculate estimated earnings (since actual fare isnt saved per order in schema)
            // distance = approx using coords
            let total = 0;
            const parsedOrders = completedOrders.map((o: any) => {
                const estimatedFare = estimateFareFromCoords(
                    o.originLat,
                    o.originLng,
                    o.destLat,
                    o.destLng,
                    user?.earningsMultiplier || 1,
                );
                total += estimatedFare;
                return {
                    ...o,
                    fareTotal: estimatedFare
                };
            });


            setOrders(parsedOrders);
            setTotalEarnings(total);
        } catch (e) {
            console.warn("Error fetching history", e);
        } finally {
            setLoading(false);
        }
    };


    return (
        <View style={styles.container}>
            <View style={styles.header}>
                <TouchableOpacity onPress={onClose} style={styles.backButton}>
                    <Icon name="chevron-back" size={24} color="#FFFFFF" />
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
    container: {
        flex: 1,
        backgroundColor: '#000000',
    },
    header: {
        paddingTop: 52,
        paddingBottom: 16,
        paddingHorizontal: 16,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        backgroundColor: '#111111',
        borderBottomWidth: 1,
        borderBottomColor: '#1E1E1E',
    },
    title: {
        ...T.h3,
        color: '#FFFFFF',
    },
    backButton: {
        padding: 8,
    },
    loadingWrap: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
    },
    loadingText: {
        marginTop: 12,
        color: '#C4C4C4',
        fontWeight: '500',
    },
    content: {
        flex: 1,
    },
    summaryCard: {
        margin: 16,
        padding: 24,
        backgroundColor: '#1C1C1E',
        borderRadius: 16,
        alignItems: 'center',
        shadowColor: '#000',
        shadowOpacity: 0.15,
        shadowRadius: 14,
        shadowOffset: { width: 0, height: 4 },
        elevation: 8,
    },
    summaryLabel: {
        color: '#6B6B6B',
        fontSize: 14,
        fontWeight: '600',
        marginBottom: 4,
    },
    summaryValue: {
        color: '#FFFFFF',
        ...T.h1,
        fontSize: 40,
    },
    summarySub: {
        color: '#C4C4C4',
        fontSize: 14,
        marginTop: 8,
    },
    listTitle: {
        marginHorizontal: 16,
        marginBottom: 12,
        ...T.h3,
        color: '#FFFFFF',
    },
    listContainer: {
        paddingHorizontal: 16,
        paddingBottom: 24,
    },
    historyCard: {
        backgroundColor: '#1C1C1E',
        padding: 16,
        borderRadius: 14,
        marginBottom: 12,
    },
    cardHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        marginBottom: 6,
    },
    cardDate: {
        color: '#6B6B6B',
        fontSize: 14,
        fontWeight: '500',
    },
    cardFare: {
        color: '#FFFFFF',
        ...T.h3,
    },
    cardBody: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 4,
    },
    cardStatus: {
        color: '#22c55e',
        marginLeft: 6,
        fontSize: 14,
        fontWeight: '600',
    },
    cardId: {
        color: '#6B6B6B',
        fontSize: 11,
    },
    emptyText: {
        textAlign: 'center',
        color: '#6B6B6B',
        marginTop: 32,
        fontSize: 15,
    }
});
