import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    FlatList,
    ActivityIndicator,
    Linking,
    Modal,
    RefreshControl,
    StatusBar,
    AppState,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C } from '../theme/colors';
import { useDriverStore } from '../store/useDriverStore';
import { useOrderStore } from '../store/useOrderStore';
import { useWalletStore } from '../store/useWalletStore';
import { fetchCompletedOrders, fetchAllOrdersByCar, getOrder } from '../services/amplifyDataService';
import { getAuthBearerToken } from '../services/authService';
import { Order } from '../types';
import {
    WalletTransaction,
    StripeConnectAccount,
    WalletBalance,
    orderToWalletTransaction,
    fetchStripeAccount,
    fetchWalletBalance,
    fetchStripeTransactions,
    requestPayout,
    generateOnboardingLink,
    getUserIdFromToken,
    subscribeToPayoutUpdates,
    subscribeToProviderStripeUpdates,
    resolveWalletPaymentMethod,
} from '../services/walletService';

// â”€â”€â”€ Types & Helpers â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

type TabType = 'TRIPS' | 'PAYOUTS';
type DateFilter = 'TODAY' | 'WEEK' | 'MONTH' | 'ALL';

const DATE_FILTER_LABELS: Record<DateFilter, string> = {
    TODAY: 'Hoy',
    WEEK: 'Semana',
    MONTH: 'Mes',
    ALL: 'Todo',
};

const FINANCIAL_RECHECK_WINDOW_MS = 2 * 60 * 60 * 1000;
const FINANCIAL_RECHECK_LIMIT = 20;

const orderTimestamp = (order: Order) => {
    const time = order.createdAt ? Date.parse(order.createdAt) : NaN;
    return Number.isFinite(time) ? time : 0;
};

const shouldRecheckFinancialState = (order: Order, index: number) => {
    const paymentMethod = resolveWalletPaymentMethod({
        paymentIntentId: order.paymentIntentId,
        paymentStatus: order.paymentStatus,
    });
    const isRecent = Date.now() - orderTimestamp(order) < FINANCIAL_RECHECK_WINDOW_MS;
    return paymentMethod !== 'CARD' && (isRecent || index < FINANCIAL_RECHECK_LIMIT);
};

const hydrateFinancialState = async (orders: Order[]) => {
    const sorted = [...orders].sort((a, b) => orderTimestamp(b) - orderTimestamp(a));

    const hydrated = await Promise.all(sorted.map(async (order, index) => {
        if (!shouldRecheckFinancialState(order, index)) {
            return order;
        }

        try {
            const fresh = await getOrder(order.id);
            if (!fresh) return order;

            const currentMethod = resolveWalletPaymentMethod({
                paymentIntentId: order.paymentIntentId,
                paymentStatus: order.paymentStatus,
            });
            const freshMethod = resolveWalletPaymentMethod({
                paymentIntentId: fresh.paymentIntentId,
                paymentStatus: fresh.paymentStatus,
            });

            return { ...order, ...fresh };
        } catch (err) {
            console.warn('[WalletScreen] No se pudo reconsultar estado financiero de orden:', order.id, err);
            return order;
        }
    }));

    return hydrated;
};

/** Retorna el inicio del perÃ­odo segÃºn el filtro */
const filterStartDate = (filter: DateFilter): Date | null => {
    const now = new Date();
    switch (filter) {
        case 'TODAY':
            return new Date(now.getFullYear(), now.getMonth(), now.getDate());
        case 'WEEK': {
            const d = new Date(now);
            d.setDate(d.getDate() - 6);
            d.setHours(0, 0, 0, 0);
            return d;
        }
        case 'MONTH': {
            const d = new Date(now);
            d.setDate(d.getDate() - 29);
            d.setHours(0, 0, 0, 0);
            return d;
        }
        default:
            return null;
    }
};

/** Formatea centavos MXN â†’ "$1,234.56" */
const formatMXN = (cents: number): string => {
    const abs = Math.abs(cents / 100);
    return `$${abs.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

/** Formatea un ISO string a fecha legible */
const formatDate = (iso: string): string => {
    const d = new Date(iso);
    return d.toLocaleDateString('es-MX', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
    });
};

/** Cabecera de grupo de fecha (HOY, AYER, 27 MAYâ€¦) */
const formatGroupDate = (iso: string): string => {
    const d = new Date(iso);
    const now = new Date();
    const diffDays = Math.floor((now.getTime() - d.getTime()) / 86400000);
    if (diffDays === 0) return 'HOY';
    if (diffDays === 1) return 'AYER';
    return d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }).toUpperCase();
};

/** Agrupa transacciones por fecha para SectionList-style render */
type TxGroup = { date: string; data: WalletTransaction[] };
const groupByDate = (txs: WalletTransaction[]): TxGroup[] => {
    const map = new Map<string, WalletTransaction[]>();
    for (const tx of txs) {
        const key = formatGroupDate(tx.createdAt);
        if (!map.has(key)) map.set(key, []);
        map.get(key)!.push(tx);
    }
    return Array.from(map.entries()).map(([date, data]) => ({ date, data }));
};

// â”€â”€â”€ TabBar â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

const TAB_CONFIG: { key: TabType; label: string; icon: string }[] = [
    { key: 'TRIPS',   label: 'Viajes',  icon: 'car-outline' },
    { key: 'PAYOUTS', label: 'Retiros', icon: 'arrow-up-outline' },
];

function TabBar({ active, onChange }: { active: TabType; onChange: (t: TabType) => void }) {
    return (
        <View style={tabStyles.wrapper}>
            {TAB_CONFIG.map(({ key, label, icon }) => {
                const isActive = active === key;
                return (
                    <TouchableOpacity
                        key={key}
                        style={tabStyles.tab}
                        onPress={() => onChange(key)}
                        activeOpacity={0.7}
                    >
                        <Icon
                            name={icon}
                            size={16}
                            color={isActive ? '#1C1C1E' : '#AEAEB2'}
                        />
                        <Text style={[tabStyles.tabText, isActive && tabStyles.tabTextActive]}>
                            {label}
                        </Text>
                        {isActive && <View style={tabStyles.indicator} />}
                    </TouchableOpacity>
                );
            })}
        </View>
    );
}

const tabStyles = StyleSheet.create({
    wrapper: {
        flexDirection: 'row',
        borderBottomWidth: 1,
        borderBottomColor: '#F2F2F7',
    },
    tab: {
        flex: 1,
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 12,
        gap: 4,
        position: 'relative',
    },
    tabText: {
        color: '#AEAEB2',
        fontSize: 13,
        fontWeight: '700',
        letterSpacing: 0.1,
    },
    tabTextActive: { color: '#1C1C1E' },
    indicator: {
        position: 'absolute',
        bottom: 0,
        left: '15%',
        right: '15%',
        height: 2.5,
        borderRadius: 2,
        backgroundColor: '#1C1C1E',
    },
});

// â”€â”€â”€ DateFilterBar â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

function DateFilterBar({ active, onChange }: { active: DateFilter; onChange: (f: DateFilter) => void }) {
    return (
        <View style={dfStyles.row}>
            {(Object.keys(DATE_FILTER_LABELS) as DateFilter[]).map(f => {
                const isActive = active === f;
                return (
                    <TouchableOpacity
                        key={f}
                        style={[dfStyles.chip, isActive && dfStyles.chipActive]}
                        onPress={() => onChange(f)}
                        activeOpacity={0.7}
                    >
                        <Text style={[dfStyles.chipText, isActive && dfStyles.chipTextActive]}>
                            {DATE_FILTER_LABELS[f]}
                        </Text>
                    </TouchableOpacity>
                );
            })}
        </View>
    );
}

const dfStyles = StyleSheet.create({
    row: {
        flexDirection: 'row',
        paddingHorizontal: 12,
        paddingTop: 12,
        paddingBottom: 12,
        gap: 8,
    },
    chip: {
        flex: 1,
        alignItems: 'center',
        paddingVertical: 8,
        borderRadius: 10,
        backgroundColor: '#F2F2F7',
        borderWidth: 1.5,
        borderColor: '#F2F2F7',
    },
    chipActive: {
        backgroundColor: '#FFFFFF',
        borderColor: '#1C1C1E',
    },
    chipText: { color: '#8E8E93', fontSize: 12, fontWeight: '700' },
    chipTextActive: { color: '#1C1C1E' },
});

const txTypeConfig = (type: WalletTransaction['type']) => {
    switch (type) {
        case 'TRIP_EARNING': return { icon: 'car-outline', color: '#22C55E', bgColor: 'rgba(34,197,94,0.12)' };
        case 'BONUS': return { icon: 'gift-outline', color: '#F59E0B', bgColor: 'rgba(245,158,11,0.12)' };
        case 'PAYOUT': return { icon: 'arrow-up-outline', color: '#3B82F6', bgColor: 'rgba(59,130,246,0.12)' };
        case 'FEE': return { icon: 'receipt-outline', color: '#EF4444', bgColor: 'rgba(239,68,68,0.12)' };
        case 'ADJUSTMENT': return { icon: 'swap-horizontal-outline', color: '#8B5CF6', bgColor: 'rgba(139,92,246,0.12)' };
        default: return { icon: 'cash-outline', color: '#6B7280', bgColor: '#F3F4F6' };
    }
};

// â”€â”€â”€ TransactionRow â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

function TransactionRow({ item }: { item: WalletTransaction }) {
    const cfg = txTypeConfig(item.type);
    const isNegative = item.amount < 0;
    const isPending = item.status === 'PENDING' || item.status === 'PROCESSING';
    const methodConfig = item.paymentMethod === 'CARD'
        ? { icon: 'card-outline', color: '#2563EB', bgColor: '#EFF6FF', borderColor: '#BFDBFE', label: 'Tarjeta' }
        : item.paymentMethod === 'CASH'
            ? { icon: 'cash-outline', color: '#16A34A', bgColor: '#F0FDF4', borderColor: '#BBF7D0', label: 'Efectivo' }
            : { icon: 'time-outline', color: '#D97706', bgColor: '#FFFBEB', borderColor: '#FDE68A', label: 'Procesando pago' };

    return (
        <View style={txStyles.row}>
            <View style={[txStyles.iconBox, { backgroundColor: cfg.bgColor }]}>
                <Icon name={cfg.icon} size={20} color={cfg.color} />
            </View>
            <View style={txStyles.info}>
                <Text style={txStyles.description} numberOfLines={1}>{item.description}</Text>
                <View style={txStyles.rowMeta}>
                    <Text style={txStyles.date}>{formatDate(item.createdAt)}</Text>
                    {item.type === 'TRIP_EARNING' && item.paymentMethod && (
                        <>
                            <View style={txStyles.dotDivider} />
                            <View style={[
                                txStyles.methodBadge,
                                {
                                    backgroundColor: methodConfig.bgColor,
                                    borderColor: methodConfig.borderColor,
                                },
                            ]}>
                                <Icon
                                    name={methodConfig.icon}
                                    size={12}
                                    color={methodConfig.color}
                                />
                                <Text style={[
                                    txStyles.methodText,
                                    { color: methodConfig.color }
                                ]} numberOfLines={1}>
                                    {methodConfig.label}
                                </Text>
                            </View>
                        </>
                    )}
                </View>
                {isPending && (
                    <View style={txStyles.pendingBadge}>
                        <Text style={txStyles.pendingText}>Pendiente</Text>
                    </View>
                )}
            </View>
            <View style={txStyles.amountCol}>
                <Text style={[txStyles.amount, isNegative ? txStyles.amountNeg : txStyles.amountPos]} numberOfLines={1}>
                    {isNegative ? '-' : '+'}{formatMXN(item.amount)}
                </Text>
                {item.fee > 0 && (
                    <Text style={txStyles.fee}>âˆ’{formatMXN(item.fee)} comisiÃ³n</Text>
                )}
            </View>
        </View>
    );
}

const txStyles = StyleSheet.create({
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 14,
        paddingVertical: 14,
        backgroundColor: '#FFFFFF',
        marginHorizontal: 20,
        marginBottom: 12,
        borderRadius: 16,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.02,
        shadowRadius: 6,
        elevation: 1,
        borderWidth: 1,
        borderColor: '#F2F2F7',
        minHeight: 82,
    },
    iconBox: {
        width: 42,
        height: 42,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: 12,
    },
    info: { flex: 1, minWidth: 0, marginRight: 10, justifyContent: 'center' },
    description: { color: '#1C1C1E', fontSize: 13, fontWeight: '700', marginBottom: 2, letterSpacing: 0 },
    date: { color: '#8E8E93', fontSize: 11, flexShrink: 0 },
    rowMeta: {
        flexDirection: 'row',
        alignItems: 'center',
        flexWrap: 'wrap',
        marginTop: 3,
        rowGap: 4,
    },
    dotDivider: {
        width: 3,
        height: 3,
        borderRadius: 1.5,
        backgroundColor: '#AEAEB2',
        marginHorizontal: 6,
    },
    methodBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        alignSelf: 'flex-start',
        borderWidth: 1,
        borderRadius: 6,
        paddingHorizontal: 6,
        paddingVertical: 2,
        gap: 3,
        maxWidth: 118,
    },
    methodText: {
        fontSize: 11,
        fontWeight: '700',
        letterSpacing: 0,
        flexShrink: 1,
    },
    pendingBadge: {
        marginTop: 6,
        alignSelf: 'flex-start',
        backgroundColor: '#FFFBEB',
        paddingHorizontal: 8,
        paddingVertical: 2,
        borderRadius: 6,
        borderWidth: 0.5,
        borderColor: '#FDE68A',
    },
    pendingText: { color: '#D97706', fontSize: 9, fontWeight: '800', letterSpacing: 0.3, textTransform: 'uppercase' },
    amountCol: {
        width: 112,
        flexShrink: 0,
        alignItems: 'flex-end',
        justifyContent: 'center',
    },
    amount: { fontSize: 15, fontWeight: '800', letterSpacing: 0, textAlign: 'right' },
    amountPos: { color: '#10B981' },
    amountNeg: { color: '#1C1C1E' },
    fee: {
        color: '#8E8E93',
        fontSize: 10,
        lineHeight: 13,
        marginTop: 4,
        textAlign: 'right',
        maxWidth: 112,
        letterSpacing: 0,
    },
});

// â”€â”€â”€ Banner: Stripe no conectado â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

function ConnectBanner({ onPress, loading }: { onPress: () => void; loading: boolean }) {
    return (
        <TouchableOpacity style={[bannerStyles.card, loading && { opacity: 0.7 }]} onPress={onPress} disabled={loading} activeOpacity={0.85}>
            <View style={bannerStyles.iconWrap}>
                {loading ? (
                    <ActivityIndicator color="#D4B26F" size="small" />
                ) : (
                    <Icon name="card-outline" size={24} color="#D4B26F" />
                )}
            </View>
            <View style={{ flex: 1 }}>
                <Text style={bannerStyles.title}>Vincular cuenta bancaria</Text>
                <Text style={bannerStyles.sub}>
                    Activa los retiros rÃ¡pidos y directos a tu banco
                </Text>
            </View>
            <Icon name="chevron-forward" size={18} color="#D4B26F" />
        </TouchableOpacity>
    );
}

const bannerStyles = StyleSheet.create({
    card: {
        marginHorizontal: 20,
        marginBottom: 24,
        backgroundColor: '#1C1C1E', // Deep black/dark grey matching C.gold
        borderRadius: 20,
        borderWidth: 1,
        borderColor: 'rgba(212, 178, 111, 0.2)', // Subtle gold border
        flexDirection: 'row',
        alignItems: 'center',
        padding: 18,
        gap: 14,
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.15,
        shadowRadius: 10,
        elevation: 3,
    },
    iconWrap: {
        width: 48,
        height: 48,
        borderRadius: 14,
        backgroundColor: 'rgba(212, 178, 111, 0.1)', // Subtle gold glow
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1,
        borderColor: 'rgba(212, 178, 111, 0.15)',
    },
    title: { color: '#FFFFFF', fontSize: 14, fontWeight: '800', marginBottom: 2 },
    sub: { color: '#D4B26F', fontSize: 12, lineHeight: 17, fontWeight: '600' },
});


// â”€â”€â”€ WalletModal â€“ reemplaza Alert.alert del sistema â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

interface WalletModalConfig {
    icon: string;
    iconColor: string;
    iconBg: string;
    title: string;
    message: string;
    primaryLabel: string;
    primaryColor?: string;
    onPrimary: () => void;
    secondaryLabel?: string;
    onSecondary?: () => void;
}

function WalletModal({ config, onDismiss }: { config: WalletModalConfig | null; onDismiss: () => void }) {
    if (!config) return null;
    return (
        <Modal visible transparent animationType="fade" onRequestClose={onDismiss}>
            <View style={wModalStyles.backdrop}>
                <View style={wModalStyles.card}>
                    <View style={[wModalStyles.iconCircle, { backgroundColor: config.iconBg }]}>
                        <Icon name={config.icon} size={30} color={config.iconColor} />
                    </View>
                    <Text style={wModalStyles.title}>{config.title}</Text>
                    <Text style={wModalStyles.message}>{config.message}</Text>
                    <View style={wModalStyles.btnRow}>
                        {config.secondaryLabel && (
                            <TouchableOpacity
                                style={wModalStyles.btnSecondary}
                                onPress={() => { onDismiss(); config.onSecondary?.(); }}
                                activeOpacity={0.8}
                            >
                                <Text style={wModalStyles.btnSecondaryText}>{config.secondaryLabel}</Text>
                            </TouchableOpacity>
                        )}
                        <TouchableOpacity
                            style={[
                                wModalStyles.btnPrimary,
                                { backgroundColor: config.primaryColor ?? '#1C1C1E' }, // Go Deluxe signature button color
                                config.secondaryLabel ? { flex: 1 } : { width: '100%' },
                            ]}
                            onPress={() => { onDismiss(); config.onPrimary(); }}
                            activeOpacity={0.85}
                        >
                            <Text style={wModalStyles.btnPrimaryText}>{config.primaryLabel}</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </View>
        </Modal>
    );
}

const wModalStyles = StyleSheet.create({
    backdrop: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.6)', // Slightly deeper backdrop for focus
        alignItems: 'center',
        justifyContent: 'flex-end',
        paddingBottom: 32,
        paddingHorizontal: 16,
    },
    card: {
        backgroundColor: '#FFFFFF',
        borderRadius: 24,
        padding: 28,
        width: '100%',
        alignItems: 'center',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: -4 },
        shadowOpacity: 0.12,
        shadowRadius: 20,
        elevation: 12,
    },
    iconCircle: {
        width: 64,
        height: 64,
        borderRadius: 32,
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 16,
    },
    title: {
        fontSize: 20,
        fontWeight: '800',
        color: '#1C1C1E',
        textAlign: 'center',
        marginBottom: 8,
        letterSpacing: -0.4,
    },
    message: {
        fontSize: 14,
        color: '#636366',
        textAlign: 'center',
        lineHeight: 21,
        marginBottom: 24,
    },
    btnRow: { flexDirection: 'row', gap: 10, width: '100%' },
    btnPrimary: {
        borderRadius: 14,
        paddingVertical: 14,
        alignItems: 'center',
        justifyContent: 'center',
    },
    btnPrimaryText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
    btnSecondary: {
        flex: 1,
        borderRadius: 14,
        paddingVertical: 14,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#F2F2F7',
    },
    btnSecondaryText: { color: '#1C1C1E', fontSize: 15, fontWeight: '700' },
});

// â”€â”€â”€ Pantalla principal â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

interface Props {
    onClose: () => void;
    /** userId del conductor (Cognito) â€” se usarÃ¡ como token cuando el backend Stripe estÃ© listo */
    driverToken?: string;
}

/**
 * WalletScreen â€” Mi Billetera
 *
 * Datos en tiempo real:
 *   - Viajes completados: AppSync (fetchCompletedOrders)
 *   - Stripe balance / payout: obtenidos a travÃ©s del proxy seguro
 */
export default function WalletScreen({ onClose, driverToken }: Props) {
    const insets = useSafeAreaInsets();
    const { carId, car } = useDriverStore();
    const resolvedCarId = carId ?? car?.id ?? null;

    const { allOrdersCache, lastOrdersFetchTime, setAllOrdersCache } = useOrderStore();
    const {
        stripeAccount,
        stripeBalance,
        stripeTransactions,
        lastStripeFetchTime,
        setStripeData,
    } = useWalletStore();

    const [transactions, setTransactions] = useState<WalletTransaction[]>([]);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const [activeTab, setActiveTab] = useState<TabType>('TRIPS');
    const [dateFilter, setDateFilter] = useState<DateFilter>('ALL');

    const [actionLoading, setActionLoading] = useState(false);
    const [walletModal, setWalletModal] = useState<WalletModalConfig | null>(null);

    const load = useCallback(async (silent = false) => {
        if (!resolvedCarId) {
        }

        // Read store snapshots imperatively to avoid circular dependency loops
        const orderStoreSnap = useOrderStore.getState();
        const walletStoreSnap = useWalletStore.getState();
        const cachedOrders = orderStoreSnap.allOrdersCache;
        const cachedOrdersTime = orderStoreSnap.lastOrdersFetchTime;
        const cachedStripeAccount = walletStoreSnap.stripeAccount;
        const cachedStripeBalance = walletStoreSnap.stripeBalance;
        const cachedStripeTx = walletStoreSnap.stripeTransactions;
        const cachedStripeTime = walletStoreSnap.lastStripeFetchTime;

        const forceRefresh = silent;
        const now = Date.now();
        const hasStripeCache = !forceRefresh && cachedStripeTime && (now - cachedStripeTime < 300000);

        // Ya no usamos hasOrdersCache, siempre descargamos de AppSync para tener el state financiero real
        if (false) {
            // Ignored
        }

        if (!silent) setLoading(true);
        setError(null);
        try {
            let completedOrders: Order[] = [];
            if (resolvedCarId) {
                try {
                    const allOrders = await fetchAllOrdersByCar(resolvedCarId);
                    setAllOrdersCache(allOrders);
                    completedOrders = allOrders.filter(o => o.status === 'COMPLETED');
                } catch (err) {
                    completedOrders = await fetchCompletedOrders(resolvedCarId);
                }
            }

            const financiallyFreshOrders = await hydrateFinancialState(completedOrders);

            const localTx = financiallyFreshOrders.map(o => orderToWalletTransaction({
                id: o.id,
                fareTotal: o.fareTotal,
                createdAt: o.createdAt ?? null,
                originAddress: o.originAddress ?? null,
                destAddress: o.destAddress ?? null,
                status: o.status ?? 'COMPLETED',
                paymentIntentId: o.paymentIntentId,
                paymentStatus: o.paymentStatus,
            }));

            let currentStripeAccount: StripeConnectAccount | null = cachedStripeAccount;
            let currentStripeBalance: WalletBalance | null = cachedStripeBalance;
            let currentStripeTx: WalletTransaction[] = cachedStripeTx;

            // 2. Obtener estado de Stripe Connect si hay token (tolerante a fallos si no estÃ¡ configurado)
            const token = (await getAuthBearerToken()) || driverToken;
            if (token) {
                if (hasStripeCache) {
                    // Already read above from snapshot
                } else {
                    try {
                        const account = await fetchStripeAccount(token);
                        currentStripeAccount = account;

                        if (account.status === 'ACTIVE') {
                            // Obtener saldo disponible
                            const bal = await fetchWalletBalance(token);
                            currentStripeBalance = bal;

                            // Obtener transacciones (payouts) de Stripe
                            const stripeTx = await fetchStripeTransactions(token, { limit: 20 });
                            currentStripeTx = stripeTx;
                        } else {
                            currentStripeBalance = null;
                            currentStripeTx = [];
                        }
                        setStripeData(currentStripeAccount, currentStripeBalance, currentStripeTx);
                    } catch (stripeErr) {
                        currentStripeAccount = {
                            status: 'NOT_CONNECTED',
                            chargesEnabled: false,
                            payoutsEnabled: false,
                        };
                        currentStripeBalance = null;
                        currentStripeTx = [];
                        setStripeData(currentStripeAccount, null, []);
                    }
                }
            }

            const allTx = [...localTx, ...currentStripeTx];

            // Ordenar del mÃ¡s reciente al mÃ¡s antiguo
            const sorted = allTx.sort((a, b) => {
                const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
                const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
                return tb - ta;
            });
            setTransactions(sorted);
        } catch (e) {
            console.warn('[WalletScreen] Error cargando viajes:', e);
            setError('No se pudieron cargar tus movimientos. Tira hacia abajo para reintentar.');
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, [resolvedCarId, driverToken, setAllOrdersCache, setStripeData]);

    // Load once on mount and when carId changes
    useEffect(() => { void load(); }, [load]);

    useEffect(() => {
        let unsubscribePayout: (() => void) | undefined;
        let unsubscribeProvider: (() => void) | undefined;

        const setupSubscriptions = async () => {
            const token = (await getAuthBearerToken()) || driverToken;
            if (!token) return;

            const userId = getUserIdFromToken(token);
            if (!userId) return;


            // 1. Suscribirse a actualizaciones de payout
            unsubscribePayout = subscribeToPayoutUpdates(userId, (payout) => {
                void load(true);

                // Mostrar modal con la actualizaciÃ³n
                if (payout.status === 'PAID') {
                    setWalletModal({
                        icon: 'checkmark-circle-outline',
                        iconColor: '#34C759',
                        iconBg: 'rgba(52,199,89,0.12)',
                        title: 'Â¡DepÃ³sito exitoso!',
                        message: `Tu pago de $${(payout.amountCents / 100).toFixed(2)} MXN fue depositado en tu cuenta bancaria.`,
                        primaryLabel: 'Excelente',
                        onPrimary: () => {},
                    });
                } else if (payout.status === 'FAILED') {
                    setWalletModal({
                        icon: 'alert-circle-outline',
                        iconColor: '#FF3B30',
                        iconBg: 'rgba(255,59,48,0.12)',
                        title: 'Error en depÃ³sito',
                        message: `Tu pago de $${(payout.amountCents / 100).toFixed(2)} MXN fallÃ³: ${payout.failureReason || 'Contacta a soporte.'}`,
                        primaryLabel: 'Entendido',
                        onPrimary: () => {},
                    });
                }
            });

            // 2. Suscribirse a cambios del estado de Stripe
            unsubscribeProvider = subscribeToProviderStripeUpdates(userId, (provider) => {
                void load(true);
            });
        };

        void setupSubscriptions();

        return () => {
            if (unsubscribePayout) unsubscribePayout();
            if (unsubscribeProvider) unsubscribeProvider();
        };
    }, [driverToken, load]);

    useEffect(() => {
        const handleAppStateChange = (nextAppState: string) => {
            if (nextAppState === 'active') {
                void load(true);
            }
        };

        const sub = AppState.addEventListener('change', handleAppStateChange);
        return () => sub.remove();
    }, [load]);

    // â”€â”€â”€ MÃ©tricas calculadas desde datos reales â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    const totalEarnedCents = useMemo(
        () => transactions.filter(t => t.type === 'TRIP_EARNING').reduce((s, t) => s + t.net, 0),
        [transactions],
    );
    const tripCount = useMemo(
        () => transactions.filter(t => t.type === 'TRIP_EARNING').length,
        [transactions],
    );
    const totalFeeCents = useMemo(
        () => transactions.filter(t => t.type === 'TRIP_EARNING').reduce((s, t) => s + t.fee, 0),
        [transactions],
    );

    // â”€â”€â”€ Handlers â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

    const handlePayout = async () => {
        const token = (await getAuthBearerToken()) || driverToken;
        if (!token || !stripeAccount || stripeAccount.status !== 'ACTIVE') {
            setWalletModal({
                icon: 'card-outline',
                iconColor: '#D4B26F', // Gold
                iconBg: 'rgba(212, 178, 111, 0.12)',
                title: 'Vincula tu cuenta',
                message: 'Conecta tu cuenta bancaria con Stripe para poder realizar retiros directos.',
                primaryLabel: 'Vincular ahora',
                secondaryLabel: 'Cancelar',
                onPrimary: handleStripeOnboard,
                onSecondary: () => {},
            });
            return;
        }

        const availableCents = stripeBalance?.available ?? 0;
        if (availableCents <= 0) {
            setWalletModal({
                icon: 'wallet-outline',
                iconColor: '#F59E0B', // Muted Gold/Warning
                iconBg: 'rgba(245,158,11,0.12)',
                title: 'Sin saldo disponible',
                message: 'AÃºn no tienes ganancias listas para retirar. Los fondos se liquidan 2 dÃ­as hÃ¡biles despuÃ©s de cada viaje.',
                primaryLabel: 'Entendido',
                onPrimary: () => {},
            });
            return;
        }

        setWalletModal({
            icon: 'arrow-up-circle-outline',
            iconColor: '#D4B26F', // Gold
            iconBg: 'rgba(212, 178, 111, 0.12)',
            title: 'Confirmar retiro',
            message: `Transferiremos ${formatMXN(availableCents)} a tu cuenta â€¢${stripeAccount.bankLast4 || 'debit'} de ${stripeAccount.bankName ?? 'tu banco'}. El depÃ³sito llega en 1â€“2 dÃ­as hÃ¡biles.`,
            primaryLabel: `Retirar ${formatMXN(availableCents)}`,
            secondaryLabel: 'Cancelar',
            onSecondary: () => {},
            onPrimary: async () => {
                setActionLoading(true);
                try {
                    const result = await requestPayout(token, 0);
                    setWalletModal({
                        icon: 'checkmark-circle-outline',
                        iconColor: '#34C759', // iOS Success Green
                        iconBg: 'rgba(52,199,89,0.12)',
                        title: 'Â¡Retiro solicitado!',
                        message: `Tu retiro por ${formatMXN(result.amount)} estÃ¡ en camino. LlegarÃ¡ el ${formatDate(result.arrivalDate)}.`,
                        primaryLabel: 'Excelente',
                        onPrimary: () => {},
                    });
                    void load(true);
                } catch (err: any) {
                    console.error('[WalletScreen] Error en payout:', err);
                    setWalletModal({
                        icon: 'alert-circle-outline',
                        iconColor: '#FF3B30', // iOS Error Red
                        iconBg: 'rgba(255,59,48,0.12)',
                        title: 'Error en el retiro',
                        message: err.message || 'No se pudo procesar el retiro. Reintenta mÃ¡s tarde.',
                        primaryLabel: 'Reintentar',
                        secondaryLabel: 'Cancelar',
                        onPrimary: handlePayout,
                        onSecondary: () => {},
                    });
                } finally {
                    setActionLoading(false);
                }
            },
        });
    };

    const handleStripeOnboard = async () => {
        const token = (await getAuthBearerToken()) || driverToken;
        if (!token) {
            setWalletModal({
                icon: 'alert-circle-outline',
                iconColor: '#FF3B30', // iOS Error Red
                iconBg: 'rgba(255,59,48,0.12)',
                title: 'SesiÃ³n expirada',
                message: 'No se encontrÃ³ una sesiÃ³n activa. Por favor cierra y vuelve a abrir la aplicaciÃ³n.',
                primaryLabel: 'Entendido',
                onPrimary: () => {},
            });
            return;
        }

        setActionLoading(true);
        try {
            const link = await generateOnboardingLink(token);
            if (link?.url) {
                await Linking.openURL(link.url);
            } else {
                throw new Error('No se recibiÃ³ la URL de vinculaciÃ³n.');
            }
        } catch (err: any) {
            let errMsg = 'No se pudo conectar con el servidor de pagos. Reintenta mÃ¡s tarde.';
            if (err?.message) {
                errMsg = err.message;
            } else if (typeof err === 'string') {
                errMsg = err;
            } else if (err && typeof err === 'object') {
                if (Array.isArray(err.errors) && err.errors.length > 0) {
                    errMsg = err.errors.map((e: any) => e.message || JSON.stringify(e)).join(' | ');
                } else if (err.error) {
                    errMsg = err.error;
                }
            }

            setWalletModal({
                icon: 'alert-circle-outline',
                iconColor: '#FF3B30', // iOS Error Red
                iconBg: 'rgba(255,59,48,0.12)',
                title: 'Error de vinculaciÃ³n',
                message: errMsg,
                primaryLabel: 'Entendido',
                onPrimary: () => {},
            });
        } finally {
            setActionLoading(false);
        }
    };

    // Resolviendo el estado visual de Stripe
    const getStripeStatusText = () => {
        if (!stripeAccount) return 'Stripe Connect Â· Cargando...';
        switch (stripeAccount.status) {
            case 'ACTIVE':
                return `Stripe Connect Â· Activo (â€¢ ${stripeAccount.bankLast4 || 'Banco'} - ${stripeAccount.bankName || 'VÃ­nculo'})`;
            case 'VERIFIED':
                return 'Stripe Connect Â· Verificado (Esperando aprobaciÃ³n)';
            case 'PENDING_VERIFICATION':
                return 'Stripe Connect Â· VerificaciÃ³n pendiente';
            case 'RESTRICTED':
                return 'Stripe Connect Â· Cuenta restringida';
            default:
                return 'Stripe Connect Â· Cuenta no vinculada';
        }
    };

    // â”€â”€â”€ Filtrado por tab y fecha â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    const filteredTransactions = useMemo(() => {
        const startDate = filterStartDate(dateFilter);
        return transactions.filter(tx => {
            if (activeTab === 'TRIPS' && tx.type !== 'TRIP_EARNING') return false;
            if (activeTab === 'PAYOUTS' && tx.type !== 'PAYOUT') return false;
            if (startDate) {
                const txDate = tx.createdAt ? new Date(tx.createdAt) : null;
                if (!txDate || txDate < startDate) return false;
            }
            return true;
        });
    }, [transactions, activeTab, dateFilter]);

    const periodNet = useMemo(
        () => filteredTransactions.filter(t => t.type === 'TRIP_EARNING').reduce((s, t) => s + t.net, 0),
        [filteredTransactions],
    );
    const periodFee = useMemo(
        () => filteredTransactions.filter(t => t.type === 'TRIP_EARNING').reduce((s, t) => s + t.fee, 0),
        [filteredTransactions],
    );
    const periodPayouts = useMemo(
        () => filteredTransactions.filter(t => t.type === 'PAYOUT').reduce((s, t) => s + Math.abs(t.amount), 0),
        [filteredTransactions],
    );

    const periodPayoutCount = useMemo(
        () => filteredTransactions.filter(t => t.type === 'PAYOUT').length,
        [filteredTransactions],
    );

    const averagePayout = useMemo(() => {
        return periodPayoutCount > 0 ? Math.round(periodPayouts / periodPayoutCount) : 0;
    }, [periodPayouts, periodPayoutCount]);

    const groupedData = useMemo(() => groupByDate(filteredTransactions), [filteredTransactions]);
    type ListItem = { type: 'header'; date: string } | { type: 'tx'; data: WalletTransaction };
    const flatGrouped: ListItem[] = groupedData.flatMap(g => [
        { type: 'header' as const, date: g.date },
        ...g.data.map(d => ({ type: 'tx' as const, data: d })),
    ]);

    // â”€â”€â”€ Encabezado del FlatList â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

    const ListHeader = () => (
        <>
            {/* â”€â”€ Tarjeta de ganancias o saldo (datos reales) â”€â”€ */}
            <View style={styles.balanceCard}>
                <View style={styles.balanceRow}>
                    <View style={{ flex: 1 }}>
                        <Text style={styles.balanceLabel}>
                            GANANCIAS ACUMULADAS
                        </Text>
                        {loading && transactions.length === 0 ? (
                            <ActivityIndicator color="#FFFFFF" style={{ marginVertical: 12, alignSelf: 'flex-start' }} />
                        ) : (
                            <View style={styles.amountContainer}>
                                <Text style={styles.balanceAmount}>
                                    {formatMXN(totalEarnedCents)}
                                </Text>
                                <Text style={styles.balanceCurrency}>MXN</Text>
                            </View>
                        )}
                    </View>
                    <View style={styles.stripeBadge}>
                        <Icon name="wallet-outline" size={12} color="#D4B26F" style={{ marginRight: 4 }} />
                        <Text style={styles.stripeBadgeText}>BILLETERA</Text>
                    </View>
                </View>

                {/* Mostrar estado de liquidaciÃ³n de Stripe Connect si la cuenta estÃ¡ activa o verificada */}
                {stripeAccount?.status === 'ACTIVE' || stripeAccount?.status === 'VERIFIED' ? (
                    <View style={{ marginTop: 12, gap: 8, paddingTop: 12, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.1)' }}>
                        <View style={styles.pendingRow}>
                            <Icon name="checkmark-circle-outline" size={14} color="#34C759" />
                            <Text style={[styles.pendingLabel, { color: '#E5E5EA' }]}>
                                {formatMXN(stripeBalance?.available ?? 0)} MXN liquidados (disponibles para retirar)
                            </Text>
                        </View>
                        {(stripeBalance?.pending ?? 0) > 0 && (
                            <View style={styles.pendingRow}>
                                <Icon name="time-outline" size={14} color="#FBBF24" />
                                <Text style={styles.pendingLabel}>
                                    {formatMXN(stripeBalance!.pending)} MXN pendientes de liquidaciÃ³n bancaria
                                </Text>
                            </View>
                        )}
                    </View>
                ) : null}

                {(!stripeAccount || stripeAccount.status !== 'ACTIVE') && !loading && totalFeeCents > 0 && (
                    <View style={styles.pendingRow}>
                        <Icon name="pie-chart-outline" size={14} color="#EF4444" />
                        <Text style={styles.pendingLabel}>
                            {formatMXN(totalFeeCents)} de comisiones retenidas (12% + Stripe)
                        </Text>
                    </View>
                )}

                {/* BotÃ³n retirar */}
                <TouchableOpacity
                    style={[styles.payoutBtn, actionLoading && { opacity: 0.7 }]}
                    onPress={handlePayout}
                    disabled={actionLoading || loading}
                    activeOpacity={0.85}
                >
                    {actionLoading ? (
                        <ActivityIndicator color="#0F0F14" size="small" />
                    ) : (
                        <>
                            <Icon name="arrow-up-circle-outline" size={20} color="#0F0F14" />
                            <Text style={styles.payoutBtnText}>Retirar fondos</Text>
                        </>
                    )}
                </TouchableOpacity>

                {/* Estado Stripe */}
                <View style={styles.stripeStatusRow}>
                    <Icon name="shield-checkmark-outline" size={13} color="rgba(255,255,255,0.4)" />
                    <Text style={styles.stripeStatusText}>
                        {getStripeStatusText()}
                    </Text>
                </View>
            </View>

            {/* â”€â”€ Banner de onboarding Stripe (solo si no estÃ¡ activo) â”€â”€ */}
            {(!stripeAccount || stripeAccount.status !== 'ACTIVE') && (
                <ConnectBanner onPress={handleStripeOnboard} loading={actionLoading} />
            )}

            {/* â”€â”€ NavegaciÃ³n: Tabs + Filtros de fecha en card unificada â”€â”€ */}
            <View style={styles.navCard}>
                <TabBar active={activeTab} onChange={t => { setActiveTab(t); setDateFilter('ALL'); }} />
                <DateFilterBar active={dateFilter} onChange={setDateFilter} />
            </View>

            {/* â”€â”€ Stats DinÃ¡micos segÃºn el perÃ­odo filtrado â”€â”€ */}
            <View style={styles.statsRow}>
                {activeTab === 'TRIPS' ? (
                    <>
                        <View style={styles.statCard}>
                            <Icon name="trending-up-outline" size={20} color="#22C55E" />
                            <Text style={styles.statValue}>
                                {loading && transactions.length === 0 ? 'â€“' : formatMXN(periodNet)}
                            </Text>
                            <Text style={styles.statLabel}>Ganancias netas</Text>
                        </View>
                        <View style={styles.statCard}>
                            <Icon name="car-sport-outline" size={20} color="#3B82F6" />
                            <Text style={styles.statValue}>
                                {loading && transactions.length === 0 ? 'â€“' : String(filteredTransactions.length)}
                            </Text>
                            <Text style={styles.statLabel}>Viajes</Text>
                        </View>
                        <View style={styles.statCard}>
                            <Icon name="receipt-outline" size={20} color="#EF4444" />
                            <Text style={styles.statValue}>
                                {loading && transactions.length === 0 ? 'â€“' : formatMXN(periodFee)}
                            </Text>
                            <Text style={styles.statLabel}>Comisiones</Text>
                        </View>
                    </>
                ) : (
                    <>
                        <View style={styles.statCard}>
                            <Icon name="arrow-up-circle-outline" size={20} color="#3B82F6" />
                            <Text style={styles.statValue}>
                                {loading && transactions.length === 0 ? 'â€“' : formatMXN(periodPayouts)}
                            </Text>
                            <Text style={styles.statLabel}>Total retirado</Text>
                        </View>
                        <View style={styles.statCard}>
                            <Icon name="swap-horizontal-outline" size={20} color="#8B5CF6" />
                            <Text style={styles.statValue}>
                                {loading && transactions.length === 0 ? 'â€“' : String(periodPayoutCount)}
                            </Text>
                            <Text style={styles.statLabel}>Retiros</Text>
                        </View>
                        <View style={styles.statCard}>
                            <Icon name="wallet-outline" size={20} color="#D4B26F" />
                            <Text style={styles.statValue}>
                                {loading && transactions.length === 0 ? 'â€“' : formatMXN(averagePayout)}
                            </Text>
                            <Text style={styles.statLabel}>Promedio</Text>
                        </View>
                    </>
                )}
            </View>

            <Text style={styles.sectionTitle}>
                {activeTab === 'TRIPS' ? 'HISTORIAL DE VIAJES' : 'HISTORIAL DE RETIROS'}
            </Text>
        </>
    );


    return (
        <View style={[styles.container, { paddingTop: insets.top }]}>
            <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

            {/* Header */}
            <View style={styles.header}>
                <TouchableOpacity onPress={onClose} style={styles.headerBtn} activeOpacity={0.7}>
                    <Icon name="close" size={24} color="#1C1C1E" />
                </TouchableOpacity>
                <Text style={styles.headerTitle}>Mi Billetera</Text>
                <TouchableOpacity
                    style={styles.headerBtn}
                    onPress={() => { setRefreshing(true); void load(true); }}
                    activeOpacity={0.7}
                >
                    <Icon name="refresh-outline" size={22} color="#1C1C1E" />
                </TouchableOpacity>
            </View>

            {/* Pantalla de carga inicial limpia y profesional */}
            {loading && !refreshing ? (
                <View style={styles.loadingWrap}>
                    <ActivityIndicator size="large" color="#D4B26F" />
                    <Text style={styles.loadingText}>Cargando billetera...</Text>
                </View>
            ) : error && !loading && transactions.length === 0 ? (
                <View style={styles.errorWrap}>
                    <Icon name="wifi-outline" size={40} color="#C7C7CC" />
                    <Text style={styles.errorText}>{error}</Text>
                    <TouchableOpacity style={styles.retryBtn} onPress={() => void load()} activeOpacity={0.8}>
                        <Text style={styles.retryText}>Reintentar</Text>
                    </TouchableOpacity>
                </View>
            ) : (
                <FlatList
                    data={flatGrouped}
                    keyExtractor={(item, idx) => item.type === 'header' ? `hdr-${item.date}` : item.data.id + idx}
                    renderItem={({ item }) => {
                        if (item.type === 'header') {
                            return (
                                <View style={styles.groupHeader}>
                                    <Text style={styles.groupHeaderText}>{item.date}</Text>
                                </View>
                            );
                        }
                        return <TransactionRow item={item.data} />;
                    }}
                    ListHeaderComponent={<ListHeader />}
                    ListEmptyComponent={
                        loading ? null : (
                            <View style={styles.emptyWrap}>
                                <Icon
                                    name={activeTab === 'TRIPS' ? 'car-outline' : 'arrow-up-circle-outline'}
                                    size={40}
                                    color="#C7C7CC"
                                />
                                <Text style={styles.emptyText}>
                                    {activeTab === 'TRIPS' ? 'Sin viajes en este perÃ­odo' : 'Sin retiros en este perÃ­odo'}
                                </Text>
                                <Text style={styles.emptySubtext}>
                                    {activeTab === 'TRIPS'
                                        ? 'Cambia el filtro de fecha o completa tu primer viaje.'
                                        : 'Tus retiros aparecerÃ¡n aquÃ­ una vez que solicites uno.'}
                                </Text>
                            </View>
                        )
                    }
                    refreshControl={
                        <RefreshControl
                            refreshing={refreshing}
                            onRefresh={() => { setRefreshing(true); void load(true); }}
                            tintColor="#635BFF"
                        />
                    }
                    contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}
                    showsVerticalScrollIndicator={false}
                />
            )}
            <WalletModal config={walletModal} onDismiss={() => setWalletModal(null)} />
        </View>
    );
}

// â”€â”€â”€ Estilos â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: '#FAFAFC' },

    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 20,
        paddingVertical: 16,
        backgroundColor: '#FFFFFF',
        borderBottomWidth: 1,
        borderBottomColor: '#F2F2F7',
    },
    headerBtn: { padding: 4 },
    headerTitle: { color: '#1C1C1E', fontSize: 18, fontWeight: '800', letterSpacing: -0.5 },

    // Balance card
    balanceCard: {
        margin: 20,
        backgroundColor: '#0F0F14',
        borderRadius: 24,
        padding: 24,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.06)',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 12 },
        shadowOpacity: 0.25,
        shadowRadius: 16,
        elevation: 8,
    },
    balanceRow: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 20 },
    balanceLabel: {
        color: 'rgba(255,255,255,0.45)',
        fontSize: 10,
        fontWeight: '800',
        letterSpacing: 1.2,
        marginBottom: 8,
    },
    amountContainer: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
    balanceAmount: {
        color: '#FFFFFF',
        fontSize: 40,
        fontWeight: '800',
        letterSpacing: -1.2,
    },
    balanceCurrency: { color: 'rgba(255,255,255,0.45)', fontSize: 13, fontWeight: '700' },
    stripeBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: 'rgba(212, 178, 111, 0.12)', // Subtle gold background tint
        borderRadius: 20,
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderWidth: 1,
        borderColor: 'rgba(212, 178, 111, 0.25)',
    },
    stripeBadgeText: { color: '#D4B26F', fontSize: 9, fontWeight: '800', letterSpacing: 0.5 },

    pendingRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        marginBottom: 20,
        backgroundColor: 'rgba(255,255,255,0.05)',
        borderRadius: 12,
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.03)',
    },
    pendingLabel: { color: 'rgba(255,255,255,0.6)', fontSize: 11, flex: 1, fontWeight: '500' },

    payoutBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#FFFFFF', // Premium White
        borderRadius: 16,
        paddingVertical: 15,
        gap: 8,
        marginBottom: 16,
        shadowColor: '#FFFFFF',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.1,
        shadowRadius: 8,
        elevation: 3,
    },
    payoutBtnText: { color: '#0F0F14', fontSize: 16, fontWeight: '800', letterSpacing: -0.3 },

    stripeStatusRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    stripeStatusText: { color: 'rgba(255,255,255,0.4)', fontSize: 11, fontWeight: '500' },

    // Nav card (tabs + date filter container)
    navCard: {
        marginHorizontal: 20,
        marginBottom: 16,
        backgroundColor: '#FFFFFF',
        borderRadius: 16,
        borderWidth: 1,
        borderColor: '#F2F2F7',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.04,
        shadowRadius: 6,
        elevation: 2,
        overflow: 'hidden',
    },

    // Stats
    statsRow: {
        flexDirection: 'row',
        paddingHorizontal: 20,
        gap: 12,
        marginBottom: 28,
    },
    statCard: {
        flex: 1,
        backgroundColor: '#FFFFFF',
        borderRadius: 16,
        padding: 16,
        alignItems: 'flex-start',
        gap: 8,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.025,
        shadowRadius: 8,
        elevation: 2,
        borderWidth: 1,
        borderColor: '#F2F2F7',
    },
    statValue: { color: '#1C1C1E', fontSize: 14, fontWeight: '800' },
    statLabel: { color: '#8E8E93', fontSize: 10, fontWeight: '700', letterSpacing: 0.3 },

    sectionTitle: {
        color: '#8E8E93',
        fontSize: 11,
        fontWeight: '800',
        letterSpacing: 1.5,
        paddingHorizontal: 20,
        marginBottom: 12,
        marginTop: 8,
        textTransform: 'uppercase',
    },

    groupHeader: {
        paddingHorizontal: 20,
        paddingTop: 20,
        paddingBottom: 8,
    },
    groupHeaderText: {
        color: '#8E8E93',
        fontSize: 11,
        fontWeight: '800',
        letterSpacing: 1.5,
        textTransform: 'uppercase',
    },

    // Error / Empty
    loadingWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 12 },
    loadingText: { color: '#8E8E93', fontSize: 14, fontWeight: '600' },
    errorWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 12 },
    errorText: { color: '#636366', fontSize: 14, textAlign: 'center', lineHeight: 21 },
    retryBtn: {
        marginTop: 4,
        backgroundColor: '#1C1C1E',
        paddingHorizontal: 24,
        paddingVertical: 12,
        borderRadius: 12,
    },
    retryText: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },

    emptyWrap: {
        alignItems: 'center',
        paddingTop: 48,
        paddingBottom: 48,
        paddingHorizontal: 32,
        gap: 8,
        backgroundColor: '#FFFFFF',
        marginHorizontal: 20,
        borderRadius: 20,
        borderWidth: 1,
        borderColor: '#F2F2F7',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.02,
        shadowRadius: 6,
        elevation: 1,
    },
    emptyText: { color: '#1C1C1E', fontSize: 15, fontWeight: '700' },
    emptySubtext: { color: '#8E8E93', fontSize: 13, textAlign: 'center', lineHeight: 20 },
});
