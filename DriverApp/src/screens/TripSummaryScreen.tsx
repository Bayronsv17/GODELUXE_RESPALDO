import React, { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    ScrollView,
    Animated,
    Image,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import MapView, { Marker, PROVIDER_GOOGLE } from 'react-native-maps';
import MapViewDirections from 'react-native-maps-directions';
import { GOOGLE_MAPS_API_KEY } from '../config/env';
import { T } from '../theme/typography';
import { C } from '../theme/colors';
import { Order } from '../types';
import { normalizeServiceType, TIER_MOCK_DATA } from '../constants/driverConstants';
import { getAppLocale } from '../i18n';

interface Props {
    order: Order;
    fareTotal: number;
    distanceKm: number;
    durationMin: number;
    onContinue: () => void;
}

export default function TripSummaryScreen({ order, fareTotal, distanceKm, durationMin, onContinue }: Props) {
    const { t } = useTranslation();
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
    const tripFare = Math.max(fareTotal - tip, 0);

    const normalizedType = normalizeServiceType(order.type) ?? 'Go Taxi';
    const tierData = TIER_MOCK_DATA[normalizedType];
    const locale = getAppLocale();
    const formatCurrency = (value: number) =>
        `$${value.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

    const hasLocation = order.originLatitude && order.originLongitude && order.destLatitude && order.destLongitude;
    const mapRegion = hasLocation ? {
        latitude: (order.originLatitude! + order.destLatitude!) / 2,
        longitude: (order.originLongitude! + order.destLongitude!) / 2,
        latitudeDelta: Math.max(Math.abs(order.originLatitude! - order.destLatitude!) * 2.2, 0.02),
        longitudeDelta: Math.max(Math.abs(order.originLongitude! - order.destLongitude!) * 2.2, 0.02),
    } : undefined;

    return (
        <View style={styles.container}>
            {/* Fondo del mapa fijo */}
            {hasLocation && mapRegion ? (
                <View style={styles.absoluteMapContainer}>
                    <MapView
                        style={StyleSheet.absoluteFillObject}
                        provider={PROVIDER_GOOGLE}
                        initialRegion={mapRegion}
                        mapPadding={{ top: 40, right: 20, bottom: 180, left: 20 }}
                        scrollEnabled={false}
                        zoomEnabled={false}
                        pitchEnabled={false}
                        rotateEnabled={false}
                    >
                        <Marker 
                            coordinate={{ latitude: order.originLatitude!, longitude: order.originLongitude! }}
                            anchor={{ x: 0.5, y: 0.5 }}
                        >
                            <View style={styles.originDot} />
                        </Marker>
                        <Marker 
                            coordinate={{ latitude: order.destLatitude!, longitude: order.destLongitude! }}
                            anchor={{ x: 0.5, y: 0.5 }}
                        >
                            <View style={styles.destSquare} />
                        </Marker>
                        <MapViewDirections
                            origin={{ latitude: order.originLatitude!, longitude: order.originLongitude! }}
                            destination={{ latitude: order.destLatitude!, longitude: order.destLongitude! }}
                            apikey={GOOGLE_MAPS_API_KEY}
                            strokeWidth={5}
                            strokeColor="#0F172A"
                        />
                    </MapView>
                </View>
            ) : (
                <View style={[styles.absoluteMapContainer, { backgroundColor: '#E2E8F0' }]} />
            )}

            <ScrollView 
                showsVerticalScrollIndicator={false} 
                contentContainerStyle={styles.scrollContent}
            >
                <Animated.View style={[styles.contentCard, { opacity: fadeAnim, transform: [{ translateY: slideAnim }] }]}>
                    
                    {/* Drag Handle */}
                    <View style={styles.dragHandle} />

                    {/* Header: Status & Check */}
                    <View style={styles.headerRow}>
                        <View style={styles.statusPill}>
                            <Icon name="checkmark-circle" size={16} color="#059669" />
                            <Text style={styles.statusText}>{t('summary.completed', 'Completed')}</Text>
                        </View>
                        <Text style={styles.dateText}>
                            {order.createdAt ? new Date(order.createdAt).toLocaleDateString(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : t('summary.today', 'Today')}
                        </Text>
                    </View>

                    {/* Fare card */}
                    <View style={styles.fareSection}>
                        <Text style={styles.fareLabel}>{t('summary.yourEarnings', 'Your earnings')}</Text>
                        <Text style={styles.fareAmount}>{formatCurrency(fareTotal)}</Text>
                        {tip > 0 && (
                            <View style={styles.tipBadge}>
                                <Icon name="star" size={14} color="#D4AF37" />
                                <Text style={styles.tipText}>{t('summary.tip', '+ ${{amount}} tip', { amount: tip.toFixed(2) })}</Text>
                            </View>
                        )}
                    </View>

                    <View style={styles.divider} />

                    {/* Stats Row */}
                    <View style={styles.statsRow}>
                        <View style={styles.statItem}>
                            <View style={styles.statIconWrap}>
                                <Icon name="navigate-outline" size={20} color="#64748B" />
                            </View>
                            <Text style={styles.statValue}>{distanceKm.toFixed(1)} km</Text>
                            <Text style={styles.statLabel}>{t('summary.distance', 'Distance')}</Text>
                        </View>
                        <View style={styles.statItem}>
                            <View style={styles.statIconWrap}>
                                <Icon name="time-outline" size={20} color="#64748B" />
                            </View>
                            <Text style={styles.statValue}>{Math.round(durationMin)} min</Text>
                            <Text style={styles.statLabel}>{t('summary.duration', 'Duration')}</Text>
                        </View>
                        <View style={styles.statItem}>
                            <View style={styles.statIconWrap}>
                                <Icon name={tierData.icon || 'car-outline'} size={20} color="#64748B" />
                            </View>
                            <Text style={styles.statValue}>{tierData.label}</Text>
                            <Text style={styles.statLabel}>{t('summary.service', 'Service')}</Text>
                        </View>
                    </View>

                    {/* Breakdown */}
                    <View style={styles.breakdown}>
                        <View style={styles.breakdownRow}>
                            <Text style={styles.breakdownLabel}>{t('summary.baseFare', 'Base fare')}</Text>
                            <Text style={styles.breakdownValue}>{formatCurrency(base)}</Text>
                        </View>
                        {multiplier !== 1 && (
                            <View style={styles.breakdownRow}>
                                <Text style={styles.breakdownLabel}>{t('summary.multiplier', 'Dynamic multiplier')}</Text>
                                <Text style={[styles.breakdownValue, { color: '#0F172A' }]}>x{multiplier}</Text>
                            </View>
                        )}
                        <View style={styles.breakdownRow}>
                            <Text style={styles.breakdownLabel}>{t('summary.tripFare', 'Trip fare')}</Text>
                            <Text style={styles.breakdownValue}>{formatCurrency(tripFare)}</Text>
                        </View>
                        {adjustment !== 0 && (
                            <View style={styles.breakdownRow}>
                                <Text style={styles.breakdownLabel}>{t('summary.adjustments', 'Adjustments and bonuses')}</Text>
                                <Text style={styles.breakdownValue}>{formatCurrency(adjustment)}</Text>
                            </View>
                        )}
                        {tip > 0 && (
                            <View style={styles.breakdownRow}>
                                <Text style={styles.breakdownLabel}>{t('summary.passengerTip', 'Passenger tip')}</Text>
                                <Text style={[styles.breakdownValue, { color: '#059669' }]}>+ {formatCurrency(tip)}</Text>
                            </View>
                        )}
                    </View>

                    {/* Rating */}
                    {order.providerRating != null ? (
                        <View style={styles.ratingReceivedCard}>
                            <View style={styles.ratingHeader}>
                                <View style={styles.ratingUserIcon}>
                                    <Icon name="person" size={18} color="#FFFFFF" />
                                </View>
                                <View>
                                    <Text style={styles.ratingReceivedLabel}>{t('summary.passengerRating', 'Passenger rating')}</Text>
                                    <View style={styles.starsRow}>
                                        {[1, 2, 3, 4, 5].map(i => (
                                            <Icon
                                                key={i}
                                                name={i <= (order.providerRating ?? 0) ? 'star' : 'star-outline'}
                                                size={16}
                                                color={i <= (order.providerRating ?? 0) ? '#D4AF37' : '#E2E8F0'}
                                            />
                                        ))}
                                    </View>
                                </View>
                            </View>
                            {order.providerComment ? (
                                <Text style={styles.ratingComment}>"{order.providerComment}"</Text>
                            ) : null}
                        </View>
                    ) : (
                        <View style={styles.ratingPendingCard}>
                            <Icon name="time" size={18} color="#94A3B8" />
                            <Text style={styles.ratingPendingText}>{t('summary.pendingRating', 'Rating pending')}</Text>
                        </View>
                    )}

                    {/* CTA */}
                    <TouchableOpacity style={styles.btn} onPress={onContinue} activeOpacity={0.85}>
                        <Text style={styles.btnText}>{t('summary.closeSummary', 'Close summary')}</Text>
                    </TouchableOpacity>

                </Animated.View>
            </ScrollView>
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: '#0F172A', 
    },
    absoluteMapContainer: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        height: 380,
        backgroundColor: '#E2E8F0',
    },
    scrollContent: {
        paddingTop: 320, 
        paddingBottom: 40,
    },
    contentCard: {
        backgroundColor: '#FFFFFF',
        borderTopLeftRadius: 32,
        borderTopRightRadius: 32,
        paddingHorizontal: 24,
        paddingTop: 16,
        paddingBottom: 40,
        minHeight: 600,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: -10 },
        shadowOpacity: 0.1,
        shadowRadius: 20,
        elevation: 20,
    },
    dragHandle: {
        width: 48,
        height: 5,
        backgroundColor: '#E2E8F0',
        borderRadius: 3,
        alignSelf: 'center',
        marginBottom: 24,
    },
    headerRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 32,
    },
    statusPill: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: '#ECFDF5',
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 20,
        gap: 6,
    },
    statusText: {
        color: '#047857',
        fontSize: 13,
        fontWeight: '700',
    },
    dateText: {
        color: '#64748B',
        fontSize: 13,
        fontWeight: '600',
        textTransform: 'capitalize',
    },
    fareSection: {
        alignItems: 'center',
        marginBottom: 28,
    },
    fareLabel: {
        color: '#64748B',
        fontSize: 14,
        fontWeight: '600',
        textTransform: 'uppercase',
        letterSpacing: 1,
        marginBottom: 8,
    },
    fareAmount: {
        color: '#0F172A',
        fontSize: 64,
        fontWeight: '900',
        letterSpacing: -2,
    },
    tipBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        backgroundColor: '#FFFBEB',
        paddingHorizontal: 14,
        paddingVertical: 8,
        borderRadius: 16,
        marginTop: 12,
        borderWidth: 1,
        borderColor: '#FEF3C7',
    },
    tipText: {
        color: '#B45309',
        fontSize: 14,
        fontWeight: '700',
    },
    divider: {
        height: 1,
        backgroundColor: '#F1F5F9',
        width: '100%',
        marginBottom: 28,
    },
    statsRow: {
        flexDirection: 'row',
        justifyContent: 'space-around',
        marginBottom: 40,
        paddingHorizontal: 12,
    },
    statItem: {
        alignItems: 'center',
        gap: 6,
    },
    statIconWrap: {
        width: 48,
        height: 48,
        borderRadius: 24,
        backgroundColor: '#F1F5F9',
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 2,
    },
    statValue: {
        color: '#0F172A',
        fontSize: 17,
        fontWeight: '900',
    },
    statLabel: {
        color: '#64748B',
        fontSize: 12,
        fontWeight: '600',
        textTransform: 'uppercase',
        letterSpacing: 0.5,
    },
    breakdown: {
        marginBottom: 40,
        gap: 16,
        paddingHorizontal: 8,
    },
    breakdownRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        borderBottomWidth: 1,
        borderBottomColor: '#F1F5F9',
        paddingBottom: 16,
    },
    breakdownLabel: {
        color: '#64748B',
        fontSize: 15,
        fontWeight: '500',
    },
    breakdownValue: {
        color: '#0F172A',
        fontSize: 16,
        fontWeight: '700',
    },
    ratingReceivedCard: {
        marginBottom: 48,
        paddingHorizontal: 8,
    },
    ratingHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 16,
    },
    ratingUserIcon: {
        width: 48,
        height: 48,
        borderRadius: 24,
        backgroundColor: '#0F172A',
        alignItems: 'center',
        justifyContent: 'center',
    },
    ratingReceivedLabel: {
        color: '#64748B',
        fontSize: 12,
        fontWeight: '700',
        textTransform: 'uppercase',
        letterSpacing: 0.5,
        marginBottom: 4,
    },
    starsRow: {
        flexDirection: 'row',
        gap: 4,
    },
    ratingComment: {
        color: '#334155',
        fontSize: 15,
        fontStyle: 'italic',
        marginTop: 20,
        paddingTop: 20,
        borderTopWidth: 1,
        borderTopColor: '#F1F5F9',
    },
    ratingPendingCard: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        marginBottom: 48,
        paddingVertical: 12,
    },
    ratingPendingText: {
        color: '#94A3B8',
        fontSize: 14,
        fontWeight: '500',
    },
    btn: {
        backgroundColor: '#0F172A',
        borderRadius: 20,
        paddingVertical: 18,
        alignItems: 'center',
        justifyContent: 'center',
        width: '100%',
        shadowColor: '#0F172A',
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.2,
        shadowRadius: 16,
        elevation: 8,
    },
    btnText: {
        color: '#FFFFFF',
        fontSize: 16,
        fontWeight: '700',
    },
    originDot: {
        width: 14, height: 14, borderRadius: 7, backgroundColor: '#10B981', borderWidth: 3, borderColor: '#FFFFFF',
        shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.2, shadowRadius: 3,
    },
    destSquare: {
        width: 14, height: 14, backgroundColor: '#0F172A', borderWidth: 3, borderColor: '#FFFFFF',
        shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.2, shadowRadius: 3,
    },
});
