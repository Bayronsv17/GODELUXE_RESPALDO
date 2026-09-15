import React, { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    ScrollView,
    Animated,
    useWindowDimensions,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import MapView, { Marker, PROVIDER_GOOGLE } from 'react-native-maps';
import MapViewDirections from 'react-native-maps-directions';
import { GOOGLE_MAPS_API_KEY } from '../config/env';
import { Order } from '../types';
import { normalizeServiceType, SERVICE_TIER_CONFIG } from '../constants/driverConstants';
import { getAppLocale } from '../i18n';
import { formatDistanceMeters } from '../utils/distanceUtils';
import { canonicalFinancial } from '../utils/tripFinancial';
import { useTripSummaryRefresh } from '../hooks/useTripSummaryRefresh';

type SummaryPaymentMethod = 'CARD' | 'CASH' | 'PENDING';

const CARD_PAYMENT_STATUSES = new Set([
    'AUTHORIZED',
    'PENDING_CAPTURE',
    'CAPTURED',
    'SUCCEEDED',
    'PROCESSING',
    'REQUIRES_CAPTURE',
]);

const resolveSummaryPaymentMethod = (order: Order): SummaryPaymentMethod => {
    const paymentProvider = (order.paymentProvider ?? '').trim().toUpperCase();
    if (paymentProvider === 'CASH') return 'CASH';
    if (order.paymentIntentId?.trim()) {
        return 'CARD';
    }

    const paymentStatus = (order.paymentStatus ?? '').trim().toUpperCase();
    if (paymentProvider === 'STRIPE' || paymentProvider === 'CARD' || CARD_PAYMENT_STATUSES.has(paymentStatus)) {
        return 'CARD';
    }

    return 'PENDING';
};

interface Props {
    order: Order;
    fareTotal: number;
    quotedDistanceMeters: number | null;
    durationMin: number | null;
    onContinue: () => void;
    onRatePassenger?: () => void;
    /**
     * Optional authoritative settlement shown when this detail is opened from
     * Performance. Without it, use canonical amounts from the completed order.
     * A fresh server snapshot supersedes this initial settlement.
     */
    financial?: {
        status: 'SETTLED' | 'MISSING';
        grossCents?: number;
        platformFeeCents?: number;
        netCents?: number;
        currency?: string;
    };
}

export default function TripSummaryScreen({
    order: initialOrder,
    fareTotal,
    quotedDistanceMeters,
    durationMin,
    onContinue,
    onRatePassenger,
    financial: initialFinancial,
}: Props) {
    const { t } = useTranslation();
    const refreshedOrder = useTripSummaryRefresh(initialOrder);
    const order = refreshedOrder ?? initialOrder;
    const financial = refreshedOrder
        ? canonicalFinancial(refreshedOrder)
        : initialFinancial ?? canonicalFinancial(order);
    const fadeAnim = useRef(new Animated.Value(0)).current;
    const slideAnim = useRef(new Animated.Value(40)).current;
    const { width, height } = useWindowDimensions();
    const isNarrowScreen = width < 360;
    const mapHeight = Math.min(380, Math.max(230, Math.round(height * 0.42)));
    const cardStart = Math.max(180, mapHeight - 60);

    useEffect(() => {
        Animated.parallel([
            Animated.timing(fadeAnim, { toValue: 1, duration: 500, useNativeDriver: false }),
            Animated.spring(slideAnim, { toValue: 0, tension: 60, friction: 10, useNativeDriver: false }),
        ]).start();
    }, [fadeAnim, slideAnim]);

    const tip = order.tipAmount ?? 0;
    // `baseFare` and `fareTotal` are different financial concepts. Never label
    // the total trip fare as the base fare when a partial update omits it.
    const base = order.baseFare ?? null;
    const adjustment = order.quoteAdjustment ?? 0;
    const hasAuthoritativeSettlement = financial?.status === 'SETTLED'
        && Number.isFinite(financial.grossCents)
        && Number.isFinite(financial.platformFeeCents)
        && Number.isFinite(financial.netCents);
    const reconciliationPending = !hasAuthoritativeSettlement;
    const legacyGrossFare = Math.max(fareTotal, 0);
    const grossFare = hasAuthoritativeSettlement
        ? financial!.grossCents! / 100
        : legacyGrossFare;
    const paymentMethod = resolveSummaryPaymentMethod(order);
    const isCashPayment = paymentMethod === 'CASH';
    const isCardPayment = paymentMethod === 'CARD';
    // Temporary display-only breakdown until the server settlement arrives.
    // It is intentionally unavailable for cash or unknown payment methods.
    const hasCardEstimate = isCardPayment && reconciliationPending && grossFare > 0;
    const estimatedPlatformFee = hasCardEstimate ? Math.round(grossFare * 12) / 100 : null;
    const estimatedDriverEarnings = hasCardEstimate
        ? Math.round((grossFare - estimatedPlatformFee!) * 100) / 100
        : null;
    const platformFee = hasAuthoritativeSettlement
        ? financial!.platformFeeCents! / 100
        : estimatedPlatformFee;
    const driverEarnings = hasAuthoritativeSettlement
        ? financial!.netCents! / 100
        : estimatedDriverEarnings;
    const headlineLabel = isCashPayment
        ? t('summary.cashCollected', 'Cash collected')
        : hasCardEstimate
            ? t('summary.estimatedNetEarnings', 'Estimated net earnings')
            : reconciliationPending
            ? t('summary.pendingReconciliation', 'Pending reconciliation')
            : t('summary.yourEarnings', 'Your earnings');
    const headlineAmount = isCashPayment ? grossFare : driverEarnings;
    const paymentMethodLabel = isCashPayment
        ? t('summary.paidInCash', 'Paid in cash')
        : isCardPayment
            ? hasAuthoritativeSettlement
                ? t('summary.paidByCard', 'Paid by card')
                : t('summary.cardPaymentPending', 'Card payment pending confirmation')
            : t('summary.paymentPending', 'Payment pending');
    const feeLabel = hasCardEstimate
        ? t('summary.estimatedPlatformFee', 'Estimated platform fee')
        : reconciliationPending
        ? t('summary.platformFeePending', 'Platform fee pending')
        : isCashPayment
        ? t('summary.platformFeeDue', 'Platform fee due')
        : isCardPayment
            ? t('summary.platformFee', 'Platform fee')
            : t('summary.platformFee', 'Platform fee');
    const netLabel = hasCardEstimate
        ? t('summary.estimatedNetEarnings', 'Estimated net earnings')
        : reconciliationPending
        ? t('summary.netEarningsPending', 'Net earnings pending')
        : isCashPayment
        ? t('summary.netAfterFee', 'Net after fee')
        : isCardPayment
            ? t('summary.netEarnings', 'Net earnings')
            : t('summary.netEarnings', 'Net earnings');

    const normalizedType = normalizeServiceType(order.type) ?? 'Go Taxi';
    const tierData = SERVICE_TIER_CONFIG[normalizedType];
    const locale = getAppLocale();
    const formatCurrency = (value: number) =>
        `$${value.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const formatFinancialAmount = (value: number | null) => value == null ? '—' : formatCurrency(value);
    const distanceLabel = quotedDistanceMeters == null
        ? t('summary.distanceUnavailable', 'Unavailable')
        : formatDistanceMeters(quotedDistanceMeters);
    const startedAt = order.startedAt ? Date.parse(order.startedAt) : NaN;
    const completedAt = order.completedAt ? Date.parse(order.completedAt) : NaN;
    const actualDurationMin = Number.isFinite(startedAt) && Number.isFinite(completedAt) && completedAt >= startedAt
        ? (completedAt - startedAt) / 60000
        : durationMin;
    const durationLabel = actualDurationMin == null || !Number.isFinite(actualDurationMin) || actualDurationMin < 0
        ? '--'
        : actualDurationMin > 0 && actualDurationMin < 1
            ? t('summary.lessThanMinute', '< 1 min')
            : `${Math.round(actualDurationMin)} min`;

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
                <View style={[styles.absoluteMapContainer, { height: mapHeight }]}>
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
                <View style={[styles.absoluteMapContainer, { height: mapHeight }]} />
            )}

            <ScrollView 
                showsVerticalScrollIndicator={false} 
                contentContainerStyle={[styles.scrollContent, { paddingTop: cardStart }]}
            >
                <Animated.View style={[styles.contentCard, isNarrowScreen && styles.contentCardNarrow, { opacity: fadeAnim, transform: [{ translateY: slideAnim }] }]}>
                    
                    {/* Drag Handle */}
                    <View style={styles.dragHandle} />

                    {/* Header: Status & Check */}
                    <View style={[styles.headerRow, isNarrowScreen && styles.headerRowNarrow]}>
                        <View style={styles.statusPill}>
                            <Icon name="checkmark-circle" size={16} color="#059669" />
                            <Text style={styles.statusText}>{t('summary.completed', 'Completed')}</Text>
                        </View>
                        <Text style={styles.dateText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                            {order.createdAt ? new Date(order.createdAt).toLocaleDateString(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : t('summary.today', 'Today')}
                        </Text>
                    </View>

                    {/* Fare card */}
                    <View style={styles.fareSection}>
                        <Text style={styles.fareLabel}>{headlineLabel}</Text>
                        <Text style={styles.fareAmount} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.52}>{formatFinancialAmount(headlineAmount)}</Text>
                        <View style={styles.paymentMethodPill}>
                            <Icon
                                name={isCashPayment ? 'cash-outline' : isCardPayment ? 'card-outline' : 'help-circle-outline'}
                                size={14}
                                color="#64748B"
                            />
                            <Text style={styles.paymentMethodText} numberOfLines={1}>{paymentMethodLabel}</Text>
                        </View>
                        {tip > 0 && (
                            <View style={styles.tipBadge}>
                                <Icon name="star" size={14} color="#D4AF37" />
                                <Text style={styles.tipText}>{t('summary.tip', '+ ${{amount}} tip', { amount: tip.toFixed(2) })}</Text>
                            </View>
                        )}
                    </View>

                    <View style={styles.divider} />

                    {/* Stats Row */}
                    <View style={[styles.statsRow, isNarrowScreen && styles.statsRowNarrow]}>
                        <View style={styles.statItem}>
                            <View style={styles.statIconWrap}>
                                <Icon name="navigate-outline" size={20} color="#64748B" />
                            </View>
                            <Text style={[styles.statValue, isNarrowScreen && styles.statValueNarrow]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{distanceLabel}</Text>
                            <Text style={styles.statLabel}>{t('summary.distance', 'Distance')}</Text>
                        </View>
                        <View style={styles.statItem}>
                            <View style={styles.statIconWrap}>
                                <Icon name="time-outline" size={20} color="#64748B" />
                            </View>
                            <Text style={[styles.statValue, isNarrowScreen && styles.statValueNarrow]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{durationLabel}</Text>
                            <Text style={styles.statLabel}>{t('summary.duration', 'Duration')}</Text>
                        </View>
                        <View style={styles.statItem}>
                            <View style={styles.statIconWrap}>
                                <Icon name={tierData.icon || 'car-outline'} size={20} color="#64748B" />
                            </View>
                            <Text style={[styles.statValue, isNarrowScreen && styles.statValueNarrow]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.68}>{tierData.label}</Text>
                            <Text style={styles.statLabel}>{t('summary.service', 'Service')}</Text>
                        </View>
                    </View>

                    {/* Breakdown */}
                    <View style={styles.breakdown}>
                        <View style={styles.breakdownRow}>
                            <Text style={styles.breakdownLabel}>{t('summary.baseFare', 'Base fare')}</Text>
                            <Text style={styles.breakdownValue}>{formatFinancialAmount(base)}</Text>
                        </View>
                        <View style={styles.breakdownRow}>
                            <Text style={styles.breakdownLabel}>{t('summary.tripFare', 'Trip fare')}</Text>
                            <Text style={styles.breakdownValue}>{formatFinancialAmount(grossFare)}</Text>
                        </View>
                        {adjustment !== 0 && (
                            <View style={styles.breakdownRow}>
                                <Text style={styles.breakdownLabel}>{t('summary.adjustments', 'Adjustments and bonuses')}</Text>
                                <Text style={styles.breakdownValue}>{formatCurrency(adjustment)}</Text>
                            </View>
                        )}
                        <View style={styles.breakdownRow}>
                            <Text style={styles.breakdownLabel}>{feeLabel}</Text>
                            <Text style={[styles.breakdownValue, isCardPayment && styles.feeValue]}>
                                {platformFee != null && isCardPayment ? '- ' : ''}{formatFinancialAmount(platformFee)}
                            </Text>
                        </View>
                        {tip > 0 && (
                            <View style={styles.breakdownRow}>
                                <Text style={styles.breakdownLabel}>{t('summary.passengerTip', 'Passenger tip')}</Text>
                                <Text style={[styles.breakdownValue, styles.tipBreakdownValue]}>+ {formatCurrency(tip)}</Text>
                            </View>
                        )}
                        <View style={[styles.breakdownRow, styles.netEarningsRow]}>
                            <Text style={styles.netEarningsLabel}>{netLabel}</Text>
                            <Text style={styles.netEarningsValue}>{formatFinancialAmount(driverEarnings)}</Text>
                        </View>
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
                    {onRatePassenger && (
                        <TouchableOpacity testID="summary-rate-passenger" style={styles.btn} onPress={onRatePassenger} activeOpacity={0.85}>
                            <Text style={styles.btnText}>{t('rating.title', 'Califica a tu pasajero')}</Text>
                        </TouchableOpacity>
                    )}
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
        backgroundColor: '#E2E8F0',
    },
    scrollContent: {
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
    contentCardNarrow: {
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        paddingHorizontal: 16,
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
    headerRowNarrow: {
        flexWrap: 'wrap',
        gap: 8,
        marginBottom: 24,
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
        width: '100%',
        textAlign: 'center',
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
    paymentMethodPill: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        backgroundColor: '#F8FAFC',
        borderWidth: 1,
        borderColor: '#E2E8F0',
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 14,
        marginTop: 10,
    },
    paymentMethodText: {
        color: '#64748B',
        fontSize: 12,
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
    statsRowNarrow: {
        paddingHorizontal: 0,
        marginBottom: 32,
    },
    statItem: {
        alignItems: 'center',
        gap: 6,
        flex: 1,
        minWidth: 0,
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
        width: '100%',
        textAlign: 'center',
    },
    statValueNarrow: {
        fontSize: 14,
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
        flex: 1,
        minWidth: 0,
        marginRight: 12,
    },
    breakdownValue: {
        color: '#0F172A',
        fontSize: 16,
        fontWeight: '700',
        flexShrink: 0,
    },
    feeValue: {
        color: '#DC2626',
    },
    tipBreakdownValue: {
        color: '#059669',
    },
    netEarningsRow: {
        borderBottomWidth: 0,
        paddingTop: 2,
        paddingBottom: 0,
    },
    netEarningsLabel: {
        color: '#0F172A',
        fontSize: 16,
        fontWeight: '800',
        flex: 1,
        minWidth: 0,
        marginRight: 12,
    },
    netEarningsValue: {
        color: '#0F172A',
        fontSize: 18,
        fontWeight: '900',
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
