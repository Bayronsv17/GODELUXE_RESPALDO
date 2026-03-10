import React, { useEffect, useRef } from 'react';
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    Animated,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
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
            Animated.timing(fadeAnim, { toValue: 1, duration: 500, useNativeDriver: true }),
            Animated.spring(slideAnim, { toValue: 0, tension: 60, friction: 10, useNativeDriver: true }),
        ]).start();
    }, []);

    const tip = order.tipAmount ?? 0;
    const base = order.fareBase ?? fareTotal;
    const distanceFare = order.fareDistance ?? 0;

    const stats = [
        { icon: 'map-marker-distance', label: 'Distancia', value: `${distanceKm.toFixed(1)} km` },
        { icon: 'clock-outline', label: 'Duración', value: `${Math.round(durationMin)} min` },
        { icon: 'route', label: 'Tipo', value: order.type ?? 'Estándar' },
    ];

    return (
        <View style={styles.container}>
            <Animated.View style={[styles.content, { opacity: fadeAnim, transform: [{ translateY: slideAnim }] }]}>

                {/* Check badge */}
                <View style={styles.checkCircle}>
                    <Icon name="check-circle" size={56} color="#F5C518" />
                </View>
                <Text style={styles.completedLabel}>¡Viaje completado!</Text>

                {/* Fare card */}
                <View style={styles.fareCard}>
                    <Text style={styles.fareLabel}>Ganancia total</Text>
                    <Text style={styles.fareAmount}>${fareTotal.toFixed(2)}</Text>
                    {tip > 0 && (
                        <View style={styles.tipBadge}>
                            <Icon name="star" size={12} color="#F5C518" />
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
                    {distanceFare > 0 && (
                        <View style={styles.breakdownRow}>
                            <Text style={styles.breakdownLabel}>Por distancia</Text>
                            <Text style={styles.breakdownValue}>${distanceFare.toFixed(2)}</Text>
                        </View>
                    )}
                    {tip > 0 && (
                        <View style={styles.breakdownRow}>
                            <Text style={styles.breakdownLabel}>Propina</Text>
                            <Text style={[styles.breakdownValue, { color: '#F5C518' }]}>${tip.toFixed(2)}</Text>
                        </View>
                    )}
                </View>

                {/* Stats row */}
                <View style={styles.statsRow}>
                    {stats.map(s => (
                        <View key={s.label} style={styles.statItem}>
                            <Icon name={s.icon} size={20} color="#F5C518" />
                            <Text style={styles.statValue}>{s.value}</Text>
                            <Text style={styles.statLabel}>{s.label}</Text>
                        </View>
                    ))}
                </View>

                {/* CTA */}
                <TouchableOpacity style={styles.btn} onPress={onContinue} activeOpacity={0.85}>
                    <Text style={styles.btnText}>Continuar</Text>
                    <Icon name="arrow-right" size={18} color="#111" />
                </TouchableOpacity>
            </Animated.View>
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: '#0A0A0A',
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
        backgroundColor: 'rgba(245,197,24,0.10)',
        borderWidth: 1,
        borderColor: 'rgba(245,197,24,0.25)',
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 16,
    },
    completedLabel: {
        color: '#FFFFFF',
        fontSize: 26,
        fontWeight: '900',
        letterSpacing: -0.5,
        marginBottom: 28,
    },
    fareCard: {
        width: '100%',
        backgroundColor: '#111111',
        borderRadius: 24,
        padding: 28,
        alignItems: 'center',
        borderWidth: 1,
        borderColor: 'rgba(245,197,24,0.2)',
        marginBottom: 16,
    },
    fareLabel: {
        color: '#6B6B6B',
        fontSize: 13,
        fontWeight: '600',
        textTransform: 'uppercase',
        letterSpacing: 1,
        marginBottom: 8,
    },
    fareAmount: {
        color: '#F5C518',
        fontSize: 54,
        fontWeight: '900',
        letterSpacing: -1,
    },
    tipBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        backgroundColor: 'rgba(245,197,24,0.1)',
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: 10,
        marginTop: 8,
    },
    tipText: {
        color: '#F5C518',
        fontSize: 12,
        fontWeight: '600',
    },
    breakdown: {
        width: '100%',
        backgroundColor: '#111111',
        borderRadius: 18,
        padding: 16,
        gap: 10,
        marginBottom: 16,
        borderWidth: 1,
        borderColor: '#1E1E1E',
    },
    breakdownRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
    },
    breakdownLabel: {
        color: '#6B6B6B',
        fontSize: 14,
    },
    breakdownValue: {
        color: '#FFFFFF',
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
        backgroundColor: '#111111',
        borderRadius: 16,
        padding: 14,
        alignItems: 'center',
        gap: 5,
        borderWidth: 1,
        borderColor: '#1E1E1E',
    },
    statValue: {
        color: '#FFFFFF',
        fontSize: 14,
        fontWeight: '800',
    },
    statLabel: {
        color: '#6B6B6B',
        fontSize: 11,
    },
    btn: {
        width: '100%',
        backgroundColor: '#F5C518',
        borderRadius: 18,
        paddingVertical: 17,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
    },
    btnText: {
        color: '#111111',
        fontSize: 16,
        fontWeight: '900',
        letterSpacing: 0.3,
    },
});
