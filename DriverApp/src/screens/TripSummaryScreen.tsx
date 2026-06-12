import React, { useEffect, useRef } from 'react';
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    Animated,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { T } from '../theme/typography';
import { C } from '../theme/colors';
import { Order } from '../types';

interface Props {
    order: Order;
    fareTotal: number;
    distanceKm: number;
    durationMin: number;
    onContinue: () => void;
}

export default function TripSummaryScreen({ order, fareTotal, distanceKm, durationMin, onContinue }: Props) {
    const fadeAnim = useRef(new Animated.Value(0)).current;
    const slideAnim = useRef(new Animated.Value(40)).current;

    useEffect(() => {
        Animated.parallel([
            Animated.timing(fadeAnim, { toValue: 1, duration: 500, useNativeDriver: false }),
            Animated.spring(slideAnim, { toValue: 0, tension: 60, friction: 10, useNativeDriver: false }),
        ]).start();
    }, []);

    const tip = order.tipAmount ?? 0;
    const base = order.baseFare ?? order.fareTotal ?? fareTotal;
    const multiplier = order.multiplierApplied ?? 1;
    const adjustment = order.quoteAdjustment ?? 0;

    const stats = [
        { icon: 'navigate-outline', label: 'Distancia', value: `${distanceKm.toFixed(1)} km` },
        { icon: 'time-outline', label: 'Duración', value: `${Math.round(durationMin)} min` },
        { icon: 'car-outline', label: 'Versión', value: order.pricingVersion ?? 'v1.0' },
    ];

    return (
        <View style={styles.container}>
            <Animated.View style={[styles.content, { opacity: fadeAnim, transform: [{ translateY: slideAnim }] }]}>

                {/* Check badge */}
                <View style={styles.checkCircle}>
                    <Icon name="checkmark-circle-outline" size={56} color={C.textPrimary} />
                </View>
                <Text style={styles.completedLabel}>¡Viaje completado!</Text>

                {/* Fare card */}
                <View style={styles.fareCard}>
                    <Text style={styles.fareLabel}>Ganancia total</Text>
                    <Text style={styles.fareAmount}>${fareTotal.toFixed(2)}</Text>
                    {tip > 0 && (
                        <View style={styles.tipBadge}>
                            <Icon name="star-outline" size={12} color={C.textPrimary} />
                            <Text style={styles.tipText}>Incluye propina ${tip.toFixed(2)}</Text>
                        </View>
                    )}
                </View>

                {/* Breakdown */}
                <View style={styles.breakdown}>
                    <View style={styles.breakdownRow}>
                        <Text style={styles.breakdownLabel}>Tarifa base</Text>
                        <Text style={styles.breakdownValue}>${base.toFixed(2)}</Text>
                    </View>
                    {multiplier !== 1 && (
                        <View style={styles.breakdownRow}>
                            <Text style={styles.breakdownLabel}>Dinámica aplicada</Text>
                            <Text style={[styles.breakdownValue, { color: C.gold }]}>x{multiplier}</Text>
                        </View>
                    )}
                    {adjustment !== 0 && (
                        <View style={styles.breakdownRow}>
                            <Text style={styles.breakdownLabel}>Ajuste de tarifa</Text>
                            <Text style={styles.breakdownValue}>${adjustment.toFixed(2)}</Text>
                        </View>
                    )}
                    {tip > 0 && (
                        <View style={styles.breakdownRow}>
                            <Text style={styles.breakdownLabel}>Propina</Text>
                            <Text style={[styles.breakdownValue, { color: C.success }]}>${tip.toFixed(2)}</Text>
                        </View>
                    )}
                </View>

                {/* Calificación recibida del pasajero */}
                {order.providerRating != null ? (
                    <View style={styles.ratingReceivedCard}>
                        <Text style={styles.ratingReceivedLabel}>EL PASAJERO TE CALIFICÓ</Text>
                        <View style={styles.starsRow}>
                            {[1, 2, 3, 4, 5].map(i => (
                                <Icon
                                    key={i}
                                    name={i <= (order.providerRating ?? 0) ? 'star' : 'star-outline'}
                                    size={24}
                                    color={i <= (order.providerRating ?? 0) ? C.gold : '#C7C7CC'}
                                />
                            ))}
                        </View>
                        {order.providerComment ? (
                            <Text style={styles.ratingComment}>"{order.providerComment}"</Text>
                        ) : null}
                    </View>
                ) : (
                    <View style={styles.ratingPendingCard}>
                        <Icon name="time-outline" size={16} color="#8E8E93" />
                        <Text style={styles.ratingPendingText}>El pasajero aún no te ha calificado</Text>
                    </View>
                )}

                {/* Stats row */}
                <View style={styles.statsRow}>
                    {stats.map(s => (
                        <View key={s.label} style={styles.statItem}>
                            <Icon name={s.icon} size={20} color="#1C1C1E" />
                            <Text style={styles.statValue}>{s.value}</Text>
                            <Text style={styles.statLabel}>{s.label}</Text>
                        </View>
                    ))}
                </View>

                {/* CTA */}
                <TouchableOpacity style={styles.btn} onPress={onContinue} activeOpacity={0.85}>
                    <Text style={styles.btnText}>Continuar</Text>
                    <Icon name="arrow-forward-outline" size={18} color="#FFFFFF" />
                </TouchableOpacity>
            </Animated.View>
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: '#FFFFFF',
        justifyContent: 'center',
        paddingHorizontal: 24,
    },
    content: {
        alignItems: 'center',
    },
    checkCircle: {
        width: 96,
        height: 96,
        borderRadius: 48,
        backgroundColor: 'rgba(28,28,30,0.05)',
        borderWidth: 1,
        borderColor: 'rgba(28,28,30,0.2)',
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 16,
    },
    completedLabel: {
        color: C.textPrimary,
        ...T.h2,
        marginBottom: 28,
    },
    fareCard: {
        width: '100%',
        backgroundColor: '#F9F9F9',
        borderRadius: 24,
        padding: 28,
        alignItems: 'center',
        borderWidth: 1,
        borderColor: '#E5E5EA',
        marginBottom: 16,
    },
    fareLabel: {
        color: C.textMuted,
        ...T.label,
        textTransform: 'uppercase',
        letterSpacing: 1,
        marginBottom: 8,
    },
    fareAmount: {
        color: C.textPrimary,
        ...T.h1,
        fontSize: 54,
    },
    tipBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        backgroundColor: 'rgba(28,28,30,0.06)',
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: 10,
        marginTop: 8,
    },
    tipText: {
        color: '#1C1C1E',
        fontSize: 12,
        fontWeight: '600',
    },
    breakdown: {
        width: '100%',
        backgroundColor: '#F9F9F9',
        borderRadius: 18,
        padding: 16,
        gap: 10,
        marginBottom: 16,
        borderWidth: 1,
        borderColor: '#E5E5EA',
    },
    breakdownRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
    },
    breakdownLabel: {
        color: '#636366',
        fontSize: 14,
    },
    breakdownValue: {
        color: '#1C1C1E',
        fontSize: 14,
        fontWeight: '700',
    },
    statsRow: {
        flexDirection: 'row',
        width: '100%',
        gap: 10,
        marginBottom: 28,
    },
    statItem: {
        flex: 1,
        backgroundColor: '#F9F9F9',
        borderRadius: 16,
        padding: 14,
        alignItems: 'center',
        gap: 5,
        borderWidth: 1,
        borderColor: '#E5E5EA',
    },
    statValue: {
        color: '#1C1C1E',
        fontSize: 14,
        fontWeight: '800',
    },
    statLabel: {
        color: '#636366',
        fontSize: 11,
    },
    ratingReceivedCard: {
        width: '100%',
        backgroundColor: 'rgba(212,175,55,0.06)',
        borderRadius: 18,
        padding: 16,
        alignItems: 'center',
        gap: 8,
        marginBottom: 16,
        borderWidth: 1,
        borderColor: 'rgba(212,175,55,0.2)',
    },
    ratingReceivedLabel: {
        color: '#8E8E93',
        fontSize: 10,
        fontWeight: '800',
        letterSpacing: 1,
    },
    starsRow: {
        flexDirection: 'row',
        gap: 4,
    },
    ratingComment: {
        color: '#636366',
        fontSize: 13,
        fontStyle: 'italic',
        textAlign: 'center',
        marginTop: 4,
    },
    ratingPendingCard: {
        width: '100%',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        marginBottom: 16,
    },
    ratingPendingText: {
        color: '#8E8E93',
        fontSize: 12,
    },
    btn: {
        width: '100%',
        backgroundColor: '#1C1C1E',
        borderRadius: 18,
        paddingVertical: 17,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
    },
    btnText: {
        color: '#FFFFFF',
        fontSize: 16,
        fontWeight: '900',
        letterSpacing: 0.3,
    },
});
