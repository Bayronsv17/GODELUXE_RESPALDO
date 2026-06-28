import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    FlatList,
    ActivityIndicator,
    Modal,
    RefreshControl,
    StatusBar,
    AppState,
    SafeAreaView,
} from 'react-native';
import { WebView } from 'react-native-webview';
import Icon from 'react-native-vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { useDriverStore } from '../store/useDriverStore';
import { useOrderStore } from '../store/useOrderStore';
import { useWalletStore } from '../store/useWalletStore';
import { fetchCompletedOrdersPage } from '../services/amplifyDataService';
import { getAuthBearerToken } from '../services/authService';
import {
    WalletTransaction,
    StripeConnectAccount,
    WalletBalance,
    orderToWalletTransaction,
    fetchStripeAccount,
    fetchWalletBalance,
    fetchWalletTripsPage,
    fetchStripeTransactions,
    generateOnboardingLink,
    getUserIdFromToken,
    subscribeToPayoutUpdates,
    subscribeToProviderStripeUpdates,
} from '../services/walletService';
import { getAppLocale } from '../i18n';

// â”€â”€â”€ Types & Helpers â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

type TabType = 'TRIPS' | 'PAYOUTS';
type DateFilter = 'TODAY' | 'WEEK' | 'MONTH' | 'ALL';

const DATE_FILTER_LABELS: Record<DateFilter, string> = {
    TODAY: 'wallet.today',
    WEEK: 'wallet.days7',
    MONTH: 'wallet.days30',
    ALL: 'wallet.all',
};

const WALLET_PAGE_SIZE = 20;
const WALLET_STRIPE_CACHE_MS = 5 * 60 * 1000;
const WALLET_REQUEST_TIMEOUT_MS = 7000;

const withTimeout = async <T,>(promise: Promise<T>, ms: number, label: string): Promise<T> => {
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
        timeoutId = setTimeout(() => reject(new Error(`${label} tardo demasiado`)), ms);
    });

    try {
        return await Promise.race([promise, timeout]);
    } finally {
        if (timeoutId) clearTimeout(timeoutId);
    }
};

const getInitialHistoryFromDate = () => {
    const d = new Date();
    d.setMonth(d.getMonth() - 1);
    d.setHours(0, 0, 0, 0);
    return d.toISOString();
};

/** Retorna el inicio del periodo segun el filtro */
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

/** Formatea centavos MXN -> "$1,234.56" */
const formatMXN = (cents: number, locale = getAppLocale()): string => {
    const abs = Math.abs(cents / 100);
    return `$${abs.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

/** Formatea un ISO string a fecha legible */
const formatDate = (iso: string, locale = getAppLocale()): string => {
    const d = new Date(iso);
    return d.toLocaleDateString(locale, {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
    });
};

/** Cabecera de grupo de fecha (HOY, AYER, 27 MAY...) */
const formatGroupDate = (iso: string, locale = getAppLocale()): string => {
    const d = new Date(iso);
    const now = new Date();
    const diffDays = Math.floor((now.getTime() - d.getTime()) / 86400000);
    if (diffDays === 0) return 'wallet.todayHeader';
    if (diffDays === 1) return 'wallet.yesterday';
    return d.toLocaleDateString(locale, { day: 'numeric', month: 'short' }).toUpperCase();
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
    { key: 'TRIPS',   label: 'wallet.trips',  icon: 'car-outline' },
    { key: 'PAYOUTS', label: 'wallet.payouts', icon: 'arrow-up-outline' },
];

function TabBar({ active, onChange }: { active: TabType; onChange: (t: TabType) => void }) {
    const { t } = useTranslation();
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
                            {t(label)}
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
        padding: 4,
        backgroundColor: '#F3F4F6',
        borderRadius: 12,
    },
    tab: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 10,
        gap: 6,
        position: 'relative',
        borderRadius: 9,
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
        inset: 0,
        borderRadius: 9,
        backgroundColor: '#FFFFFF',
        zIndex: -1,
    },
});

// â”€â”€â”€ DateFilterBar â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

function DateFilterBar({ active, onChange }: { active: DateFilter; onChange: (f: DateFilter) => void; }) {
    const { t } = useTranslation();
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
                            {t(DATE_FILTER_LABELS[f])}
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
        paddingTop: 10,
        gap: 8,
    },
    chip: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: 44,
        paddingHorizontal: 6,
        paddingVertical: 10,
        borderRadius: 12,
        backgroundColor: '#F3F4F6',
        borderWidth: 1,
        borderColor: '#F3F4F6',
    },
    chipActive: {
        backgroundColor: '#1C1C1E',
        borderColor: '#1C1C1E',
    },
    chipText: { color: '#8E8E93', fontSize: 11, fontWeight: '800' },
    chipTextActive: { color: '#FFFFFF' },
});

const txTypeConfig = (type: WalletTransaction['type']) => {
    switch (type) {
        case 'TRIP_EARNING': return { icon: 'car-outline', color: '#111111', bgColor: '#F4F4F5' };
        case 'BONUS': return { icon: 'gift-outline', color: '#111111', bgColor: '#F4F4F5' };
        case 'PAYOUT': return { icon: 'arrow-up-outline', color: '#111111', bgColor: '#F4F4F5' };
        case 'FEE': return { icon: 'receipt-outline', color: '#111111', bgColor: '#F4F4F5' };
        case 'ADJUSTMENT': return { icon: 'swap-horizontal-outline', color: '#111111', bgColor: '#F4F4F5' };
        default: return { icon: 'cash-outline', color: '#6B7280', bgColor: '#F3F4F6' };
    }
};

// â”€â”€â”€ TransactionRow â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

function TransactionRow({ item }: { item: WalletTransaction }) {
    const { t } = useTranslation();
    const cfg = txTypeConfig(item.type);
    const isNegative = item.amount < 0;
    const isPending = item.status === 'PENDING' || item.status === 'PROCESSING';
    const methodConfig = item.paymentMethod === 'CARD'
        ? { icon: 'card-outline', color: '#111111', bgColor: '#F4F4F5', borderColor: '#E5E5EA', label: t('wallet.card', 'Tarjeta') }
        : item.paymentMethod === 'CASH'
            ? { icon: 'cash-outline', color: '#111111', bgColor: '#F4F4F5', borderColor: '#E5E5EA', label: t('wallet.cash', 'Cash') }
            : { icon: 'time-outline', color: '#6E6E73', bgColor: '#FFFFFF', borderColor: '#D1D1D6', label: t('wallet.processing', 'Processing') };

    return (
        <View style={txStyles.row}>
            <View style={[txStyles.iconBox, { backgroundColor: cfg.bgColor }]}>
                <Icon name={cfg.icon} size={20} color={cfg.color} />
            </View>
            <View style={txStyles.info}>
                <Text style={txStyles.description} numberOfLines={1}>
                    {item.description
                        ?.replace('Viaje', t('wallet.tripWord', 'Trip'))
                        ?.replace('Ubicación actual', t('wallet.currentLoc', 'Current location'))
                        ?.replace('Ubicacion actual', t('wallet.currentLoc', 'Current location'))}
                </Text>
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
                        <Text style={txStyles.pendingText}>{t('wallet.pending', 'Pending')}</Text>
                    </View>
                )}
            </View>
            <View style={txStyles.amountCol}>
                <Text style={[txStyles.amount, isNegative ? txStyles.amountNeg : txStyles.amountPos]} numberOfLines={1}>
                    {isNegative ? '-' : '+'}{formatMXN(item.amount)}
                </Text>
                {item.fee > 0 && (
                    <Text style={txStyles.fee}>-{formatMXN(item.fee)} {t('wallet.fee', 'fee')}</Text>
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
        backgroundColor: '#FFFFFF',
        paddingHorizontal: 8,
        paddingVertical: 2,
        borderRadius: 6,
        borderWidth: 0.5,
        borderColor: '#D1D1D6',
    },
    pendingText: { color: '#6E6E73', fontSize: 9, fontWeight: '800', letterSpacing: 0.3, textTransform: 'uppercase' },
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
    const { t } = useTranslation();
    return (
        <TouchableOpacity style={[bannerStyles.card, loading && { opacity: 0.7 }]} onPress={onPress} disabled={loading} activeOpacity={0.85}>
            <View style={bannerStyles.iconWrap}>
                {loading ? (
                    <ActivityIndicator color="#FFFFFF" size="small" />
                ) : (
                    <Icon name="card-outline" size={24} color="#FFFFFF" />
                )}
            </View>
            <View style={{ flex: 1 }}>
                <Text style={bannerStyles.title}>{t('wallet.linkBank', 'Vincular cuenta bancaria')}</Text>
                <Text style={bannerStyles.sub}>
                    {t('wallet.linkBankDesc', 'Activa los retiros rápidos y directos a tu banco')}
                </Text>
            </View>
            <Icon name="chevron-forward" size={18} color="#111111" />
        </TouchableOpacity>
    );
}

const bannerStyles = StyleSheet.create({
    card: {
        marginHorizontal: 20,
        marginBottom: 24,
        backgroundColor: '#FFFFFF',
        borderRadius: 20,
        borderWidth: 1,
        borderColor: '#E5E5EA',
        flexDirection: 'row',
        alignItems: 'center',
        padding: 18,
        gap: 14,
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.06,
        shadowRadius: 10,
        elevation: 3,
    },
    iconWrap: {
        width: 48,
        height: 48,
        borderRadius: 14,
        backgroundColor: '#111111',
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1,
        borderColor: '#111111',
    },
    title: { color: '#111111', fontSize: 14, fontWeight: '800', marginBottom: 2 },
    sub: { color: '#6E6E73', fontSize: 12, lineHeight: 17, fontWeight: '600' },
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
 * WalletScreen â€” {t('wallet.title', 'Mi Billetera')}
 *
 * Datos en tiempo real:
 *   - Viajes completados: AppSync paginado
 *   - Stripe balance / payout: obtenidos a travÃ©s del proxy seguro
 */
export default function WalletScreen({ onClose, driverToken }: Props) {
    const { t } = useTranslation();
    const insets = useSafeAreaInsets();
    const { carId, car } = useDriverStore();
    const resolvedCarId = carId ?? car?.id ?? null;

    const { setAllOrdersCache } = useOrderStore();
    const {
        stripeAccount,
        setStripeData,
    } = useWalletStore();

    const [walletBalance, setWalletBalance] = useState<WalletBalance | null>(null);
    const [transactions, setTransactions] = useState<WalletTransaction[]>([]);
    const [tripNextToken, setTripNextToken] = useState<string | null>(null);
    const [tripHasMore, setTripHasMore] = useState(false);
    const [loadingMore, setLoadingMore] = useState(false);
    const [loading, setLoading] = useState(true);
    const [balanceLoading, setBalanceLoading] = useState(true);
    const [stripeAccountLoading, setStripeAccountLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [balanceError, setBalanceError] = useState<string | null>(null);

    const [activeTab, setActiveTab] = useState<TabType>('TRIPS');
    const [dateFilter, setDateFilter] = useState<DateFilter>('ALL');

    const [actionLoading, setActionLoading] = useState(false);
    const [walletModal, setWalletModal] = useState<WalletModalConfig | null>(null);
    const [onboardingUrl, setOnboardingUrl] = useState<string | null>(null);
    const historyFromDate = useMemo(() => getInitialHistoryFromDate(), []);

    const mergeTransactions = useCallback((items: WalletTransaction[]) => {
        const map = new Map<string, WalletTransaction>();
        for (const item of items) {
            map.set(`${item.type}:${item.id}`, item);
        }
        return Array.from(map.values()).sort((a, b) => {
            const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
            const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
            return tb - ta;
        });
    }, []);

    const orderToTransaction = useCallback((o: any) => orderToWalletTransaction({
        id: o.id,
        fareTotal: o.fareTotal,
        createdAt: o.createdAt ?? null,
        originAddress: o.originAddress ?? null,
        destAddress: o.destAddress ?? null,
        status: o.status ?? 'COMPLETED',
        paymentIntentId: o.paymentIntentId,
        paymentStatus: o.paymentStatus,
        paymentProvider: o.paymentProvider,
    }), []);

    const load = useCallback(async (forceRefresh = false) => {
        const walletStoreSnap = useWalletStore.getState();
        const cachedStripeAccount = walletStoreSnap.stripeAccount;
        const cachedStripeTx = walletStoreSnap.stripeTransactions;
        const cachedStripeTime = walletStoreSnap.lastStripeFetchTime;
        const hasStripeCache = !forceRefresh && cachedStripeTime && (Date.now() - cachedStripeTime < WALLET_STRIPE_CACHE_MS);

        if (!forceRefresh) {
            setLoading(true);
        }
        setRefreshing(forceRefresh);
        setError(null);
        setBalanceError(null);
        setBalanceLoading(true);

        const token = (await getAuthBearerToken()) || driverToken;
        let tripTransactions: WalletTransaction[] = [];
        let payoutTransactions: WalletTransaction[] = hasStripeCache ? cachedStripeTx : [];

        const commitTransactions = () => {
            setTransactions(mergeTransactions([...tripTransactions, ...payoutTransactions]));
        };

        const balanceTask = (async () => {
            if (!token) {
                setWalletBalance(null);
                setBalanceError(t('wallet.sessionMissing', 'No active session was found to check the balance.'));
                setBalanceLoading(false);
                return;
            }

            try {
                const balance = await withTimeout(
                    fetchWalletBalance(token),
                    WALLET_REQUEST_TIMEOUT_MS,
                    t('wallet.balanceLoadLabel', 'Wallet balance'),
                );
                setWalletBalance(balance);
            } catch {
                setWalletBalance(null);
                setBalanceError(t('wallet.balanceUpdateError', 'Could not update balance.'));
            } finally {
                setBalanceLoading(false);
            }
        })();

        const stripeTask = (async () => {
            if (!token) {
                setStripeData(null, []);
                setStripeAccountLoading(false);
                return;
            }

            if (hasStripeCache) {
                setStripeData(cachedStripeAccount, cachedStripeTx, cachedStripeTime ?? Date.now());
                setStripeAccountLoading(false);
                commitTransactions();
                return;
            }

            setStripeAccountLoading(true);
            try {
                const account = await withTimeout(
                    fetchStripeAccount(token),
                    WALLET_REQUEST_TIMEOUT_MS,
                    t('wallet.stripeAccountLabel', 'Stripe account'),
                );
                payoutTransactions = account.status === 'ACTIVE'
                    ? await withTimeout(fetchStripeTransactions(token, { limit: 20 }), WALLET_REQUEST_TIMEOUT_MS, t('wallet.payoutLoadLabel', 'Payouts'))
                    : [];
                setStripeData(account, payoutTransactions);
                commitTransactions();
            } catch {
                if (!cachedStripeAccount) {
                    setStripeData({
                        status: 'NOT_CONNECTED',
                        chargesEnabled: false,
                        payoutsEnabled: false,
                    } as StripeConnectAccount, []);
                }
            } finally {
                setStripeAccountLoading(false);
            }
        })();

        const tripsTask = (async () => {
            let walletTripsLoaded = false;
            try {
                if (token) {
                    try {
                        const page = await withTimeout(
                            fetchWalletTripsPage(token, {
                                limit: WALLET_PAGE_SIZE,
                                fromDate: historyFromDate,
                                nextToken: null,
                            }),
                            WALLET_REQUEST_TIMEOUT_MS,
                            'Historial de viajes',
                        );
                        walletTripsLoaded = true;
                        setTripNextToken(page.nextToken);
                        setTripHasMore(page.hasMore);
                        tripTransactions = page.items.map(orderToTransaction);
                    } catch {
                        walletTripsLoaded = false;
                    }
                }

                if (!walletTripsLoaded && resolvedCarId) {
                    const page = await withTimeout(
                        fetchCompletedOrdersPage({
                            carId: resolvedCarId,
                            limit: WALLET_PAGE_SIZE,
                            fromDate: historyFromDate,
                            nextToken: null,
                        }),
                        WALLET_REQUEST_TIMEOUT_MS,
                        'Historial GraphQL',
                    );
                    setTripNextToken(page.nextToken);
                    setTripHasMore(page.hasMore);
                    setAllOrdersCache(page.items);
                    tripTransactions = page.items.map(orderToTransaction);
                }

                commitTransactions();
            } catch {
                setError('No se pudieron cargar tus movimientos. Tira hacia abajo para reintentar.');
            } finally {
                setLoading(false);
                setRefreshing(false);
            }
        })();

        await Promise.all([balanceTask, stripeTask, tripsTask]);
    }, [resolvedCarId, driverToken, historyFromDate, mergeTransactions, orderToTransaction, setAllOrdersCache, setStripeData]);

    const loadMoreTrips = useCallback(async () => {
        if ((!resolvedCarId && !driverToken) || !tripHasMore || !tripNextToken || loadingMore || loading) {
            return;
        }

        setLoadingMore(true);
        try {
            const token = (await getAuthBearerToken()) || driverToken;
            let nextTx: WalletTransaction[] = [];

            if (token) {
                const page = await withTimeout(
                    fetchWalletTripsPage(token, {
                        limit: WALLET_PAGE_SIZE,
                        fromDate: historyFromDate,
                        nextToken: tripNextToken,
                    }),
                    WALLET_REQUEST_TIMEOUT_MS,
                    'Mas viajes',
                );
                setTripNextToken(page.nextToken);
                setTripHasMore(page.hasMore);
                nextTx = page.items.map(orderToTransaction);
            } else if (resolvedCarId) {
                const page = await withTimeout(
                    fetchCompletedOrdersPage({
                        carId: resolvedCarId,
                        limit: WALLET_PAGE_SIZE,
                        fromDate: historyFromDate,
                        nextToken: tripNextToken,
                    }),
                    WALLET_REQUEST_TIMEOUT_MS,
                    'Mas viajes GraphQL',
                );
                setTripNextToken(page.nextToken);
                setTripHasMore(page.hasMore);
                nextTx = page.items.map(orderToTransaction);
            }

            setTransactions(prev => mergeTransactions([...prev, ...nextTx]));
        } catch (e) {
            void 0;
        } finally {
            setLoadingMore(false);
        }
    }, [resolvedCarId, driverToken, tripHasMore, tripNextToken, loadingMore, loading, historyFromDate, mergeTransactions, orderToTransaction]);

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
                        title: '¡Depósito exitoso!',
                        message: `Tu pago de $${(payout.amountCents / 100).toFixed(2)} MXN fue depositado en tu cuenta bancaria.`,
                        primaryLabel: 'Excelente',
                        onPrimary: () => {},
                    });
                } else if (payout.status === 'FAILED') {
                    setWalletModal({
                        icon: 'alert-circle-outline',
                        iconColor: '#FF3B30',
                        iconBg: 'rgba(255,59,48,0.12)',
                        title: 'Error en depósito',
                        message: `Tu pago de $${(payout.amountCents / 100).toFixed(2)} MXN falló: ${payout.failureReason || 'Contacta a soporte.'}`,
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
    const displayBalanceCents = walletBalance?.balanceGeneralCents ?? null;
    const cashCommissionCents = walletBalance?.comisionEfectivoPendienteCents ?? 0;
    const hasOfficialBalance = Boolean(walletBalance);
    const hasTransactionData = !loading || transactions.length > 0;

    // â”€â”€â”€ Handlers â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

    const handleStripeOnboard = async () => {
        const token = (await getAuthBearerToken()) || driverToken;
        if (!token) {
            setWalletModal({
                icon: 'alert-circle-outline',
                iconColor: '#FF3B30', // iOS Error Red
                iconBg: 'rgba(255,59,48,0.12)',
                title: t('wallet.sessionExpiredTitle', 'Session expired'),
                message: t('wallet.sessionExpiredMessage', 'No active session was found. Please close and reopen the app.'),
                primaryLabel: t('auth.understood', 'Got it'),
                onPrimary: () => {},
            });
            return;
        }

        setActionLoading(true);
        try {
            const link = await generateOnboardingLink(token);
            if (link?.url) {
                setOnboardingUrl(link.url);
            } else {
                throw new Error(t('wallet.linkUrlMissing', 'No account-linking URL was received.'));
            }
        } catch (err: any) {
            let errMsg = t('wallet.paymentServerError', 'Could not connect to the payment server. Try again later.');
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
                title: t('wallet.linkErrorTitle', 'Linking error'),
                message: errMsg,
                primaryLabel: t('auth.understood', 'Got it'),
                onPrimary: () => {},
            });
        } finally {
            setActionLoading(false);
        }
    };

    const handleOnboardingUrl = useCallback((url: string) => {
        const isSuccess = url.includes('/wallet/redirect?status=success') || url.startsWith('godeluxe://wallet');
        const isRefresh = url.includes('/wallet/redirect?status=refresh') || url.startsWith('godeluxe://wallet/refresh');

        if (isRefresh) {
            setOnboardingUrl(null);
            void handleStripeOnboard();
            return true;
        }

        if (isSuccess) {
            setOnboardingUrl(null);
            setWalletModal({
                icon: 'checkmark-circle-outline',
                iconColor: '#34C759',
                iconBg: '#ECFDF3',
                title: t('wallet.accountLinkedTitle', 'Account linked'),
                message: t('wallet.accountLinkedMessage', 'Your bank account is connected. We are updating your Stripe Connect status.'),
                primaryLabel: t('wallet.done', 'Done'),
                onPrimary: () => {},
            });
            void load(true);
            return true;
        }

        return false;
    }, [handleStripeOnboard, load]);

    // Resolviendo el estado visual de Stripe
    const getStripeStatusText = () => {
        if (stripeAccountLoading && !stripeAccount) return t('wallet.stripeChecking', 'Stripe Connect · Checking...');
        if (!stripeAccount) return t('wallet.stripeLoading', 'Stripe Connect · Loading...');
        switch (stripeAccount.status) {
            case 'ACTIVE':
                return t('wallet.stripeActiveWithBank', 'Stripe Connect · Active (• {{last4}} - {{bank}})', {
                    last4: stripeAccount.bankLast4 || t('wallet.bankFallback', 'Bank'),
                    bank: stripeAccount.bankName || t('wallet.linkFallback', 'Link'),
                });
            case 'VERIFIED':
                return t('wallet.stripeVerified', 'Stripe Connect · Verified (Waiting for approval)');
            case 'PENDING_VERIFICATION':
                return t('wallet.stripePendingVerification', 'Stripe Connect · Verification pending');
            case 'RESTRICTED':
                return t('wallet.stripeRestricted', 'Stripe Connect · Restricted');
            default:
                return t('wallet.stripeNotConnected', 'Stripe Connect · Not connected');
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
        () => filteredTransactions.filter(t => t.type === 'TRIP_EARNING' && t.paymentMethod === 'CASH').reduce((s, t) => s + t.fee, 0),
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
            <View style={styles.balanceCard}>
                <View style={styles.balanceTopRow}>
                    <View style={styles.balanceTextBlock}>
                        <Text style={styles.balanceLabel}>{t('wallet.totalBalance', 'Total balance')}</Text>
                        {balanceLoading && !hasOfficialBalance ? (
                            <View style={styles.balanceSkeletonWrap}>
                                <View style={styles.balanceSkeletonAmount} />
                                <View style={styles.balanceSkeletonStatus} />
                            </View>
                        ) : (
                            <>
                                <View style={styles.amountContainer}>
                                    <Text style={styles.balanceAmount}>
                                        {hasOfficialBalance ? formatMXN(displayBalanceCents ?? 0) : t('wallet.noData', 'No data')}
                                    </Text>
                                    {hasOfficialBalance && <Text style={styles.balanceCurrency}>MXN</Text>}
                                </View>
                                <View style={styles.stripeStatusRow}>
                                    <Icon name="shield-checkmark-outline" size={13} color="#8E8E93" />
                                    <Text style={styles.stripeStatusText} numberOfLines={1}>
                                        {getStripeStatusText()}
                                    </Text>
                                </View>
                            </>
                        )}
                    </View>
                    <View style={styles.balanceIcon}>
                        <Icon name="wallet-outline" size={20} color="#111111" />
                    </View>
                </View>

                {balanceError && !balanceLoading && (
                    <View style={styles.pendingRow}>
                        <Icon name="alert-circle-outline" size={14} color="#EF4444" />
                        <Text style={styles.pendingLabel}>{balanceError}</Text>
                    </View>
                )}

                {!balanceLoading && !balanceError && cashCommissionCents > 0 && (
                    <View style={styles.pendingRow}>
                        <Icon name="pie-chart-outline" size={14} color="#EF4444" />
                        <Text style={styles.pendingLabel}>
                            {t('wallet.pendingFees', 'Pending cash fees:')} {formatMXN(cashCommissionCents)}
                        </Text>
                    </View>
                )}

                <View style={styles.autoPayoutInfo}>
                    <Icon name="calendar-outline" size={18} color="#1C1C1E" />
                    <View style={styles.autoPayoutCopy}>
                        <Text style={styles.autoPayoutTitle}>{t('wallet.weeklyDeposit', 'Automatic weekly deposit')}</Text>
                        <Text style={styles.autoPayoutText}>{t('wallet.weeklyDepositDesc', 'Positive balances are deposited every Monday.')}</Text>
                    </View>
                </View>
            </View>

            {(!stripeAccount || stripeAccount.status !== 'ACTIVE') && (
                <ConnectBanner onPress={handleStripeOnboard} loading={actionLoading} />
            )}

            <View style={styles.navCard}>
                <TabBar active={activeTab} onChange={t => { setActiveTab(t); setDateFilter('ALL'); }} />
                <DateFilterBar active={dateFilter} onChange={setDateFilter} />
            </View>

            <View style={styles.statsRow}>
                {activeTab === 'TRIPS' ? (
                    <>
                        <View style={styles.statCard}>
                            <Icon name="trending-up-outline" size={20} color="#111111" />
                            {hasTransactionData ? (
                                <Text style={styles.statValue}>{formatMXN(periodNet)}</Text>
                            ) : (
                                <View style={styles.statValueSkeleton} />
                            )}
                            <Text style={styles.statLabel}>{t('wallet.netEarnings', 'Net earnings')}</Text>
                        </View>
                        <View style={styles.statCard}>
                            <Icon name="car-sport-outline" size={20} color="#111111" />
                            {hasTransactionData ? (
                                <Text style={styles.statValue}>{String(filteredTransactions.length)}</Text>
                            ) : (
                                <View style={styles.statValueSkeleton} />
                            )}
                            <Text style={styles.statLabel}>{t('wallet.trips', 'Trips')}</Text>
                        </View>
                        <View style={styles.statCard}>
                            <Icon name="receipt-outline" size={20} color="#111111" />
                            {hasTransactionData ? (
                                <Text style={styles.statValue}>{formatMXN(periodFee)}</Text>
                            ) : (
                                <View style={styles.statValueSkeleton} />
                            )}
                            <Text style={styles.statLabel}>{t('wallet.fees', 'Fees')}</Text>
                        </View>
                    </>
                ) : (
                    <>
                        <View style={styles.statCard}>
                            <Icon name="arrow-up-circle-outline" size={20} color="#111111" />
                            {hasTransactionData ? (
                                <Text style={styles.statValue}>{formatMXN(periodPayouts)}</Text>
                            ) : (
                                <View style={styles.statValueSkeleton} />
                            )}
                            <Text style={styles.statLabel}>{t('wallet.totalDeposited', 'Total deposited')}</Text>
                        </View>
                        <View style={styles.statCard}>
                            <Icon name="swap-horizontal-outline" size={20} color="#111111" />
                            {hasTransactionData ? (
                                <Text style={styles.statValue}>{String(periodPayoutCount)}</Text>
                            ) : (
                                <View style={styles.statValueSkeleton} />
                            )}
                            <Text style={styles.statLabel}>{t('wallet.deposits', 'Deposits')}</Text>
                        </View>
                        <View style={styles.statCard}>
                            <Icon name="wallet-outline" size={20} color="#111111" />
                            {hasTransactionData ? (
                                <Text style={styles.statValue}>{formatMXN(averagePayout)}</Text>
                            ) : (
                                <View style={styles.statValueSkeleton} />
                            )}
                            <Text style={styles.statLabel}>{t('wallet.average', 'Average')}</Text>
                        </View>
                    </>
                )}
            </View>

            <Text style={styles.sectionTitle}>
                {activeTab === 'TRIPS' ? t('wallet.tripHistory', 'TRIP HISTORY') : t('wallet.payoutHistory', 'PAYOUT HISTORY')}
            </Text>
        </>
    );


    return (
        <View style={[styles.container, { paddingTop: insets.top }]}>
            <StatusBar barStyle="dark-content" backgroundColor="transparent" translucent />

            {/* Header */}
            <View style={styles.header}>
                <TouchableOpacity onPress={onClose} style={styles.headerBtn} activeOpacity={0.7}>
                    <Icon name="close" size={24} color="#1C1C1E" />
                </TouchableOpacity>
                <Text style={styles.headerTitle}>{t('wallet.title', 'My Wallet')}</Text>
                <TouchableOpacity
                    style={styles.headerBtn}
                    onPress={() => { setRefreshing(true); void load(true); }}
                    activeOpacity={0.7}
                >
                    <Icon name="refresh-outline" size={22} color="#1C1C1E" />
                </TouchableOpacity>
            </View>

            <FlatList
                data={flatGrouped}
                keyExtractor={(item, idx) => item.type === 'header' ? `hdr-${item.date}` : item.data.id + idx}
                renderItem={({ item }) => {
                    if (item.type === 'header') {
                        return (
                            <View style={styles.groupHeader}>
                                <Text style={styles.groupHeaderText}>
                                    {item.date === 'wallet.todayHeader' || item.date === 'wallet.yesterday'
                                        ? t(item.date)
                                        : item.date}
                                </Text>
                            </View>
                        );
                    }
                    return <TransactionRow item={item.data} />;
                }}
                ListHeaderComponent={<ListHeader />}
                ListEmptyComponent={
                    <View style={styles.emptyWrap}>
                        <Icon
                            name={error ? 'wifi-outline' : activeTab === 'TRIPS' ? 'car-outline' : 'arrow-up-circle-outline'}
                            size={40}
                            color="#C7C7CC"
                        />
                        <Text style={styles.emptyText}>
                            {error
                                ? t('wallet.historyError', 'Could not load history')
                                : activeTab === 'TRIPS'
                                    ? t('wallet.noTrips', 'No trips in this period')
                                    : t('wallet.noPayouts', 'No payouts in this period')}
                        </Text>
                        <Text style={styles.emptySubtext}>
                            {error || (activeTab === 'TRIPS'
                                ? t('wallet.changeFilter', 'Change the date filter or complete your first trip.')
                                : t('wallet.payoutsHint', 'Your automatic payouts will appear here every week.'))}
                        </Text>
                        {(loading || error) && (
                            <View style={styles.inlineLoadingRow}>
                                {loading && <ActivityIndicator color="#1C1C1E" size="small" />}
                                <Text style={styles.inlineLoadingText}>
                                    {loading ? t('wallet.updating', 'Updating...') : t('wallet.retryRefresh', 'Pull down or tap refresh.')}
                                </Text>
                            </View>
                        )}
                    </View>
                }
                refreshControl={
                    <RefreshControl
                        refreshing={refreshing}
                        onRefresh={() => { setRefreshing(true); void load(true); }}
                        tintColor="#635BFF"
                    />
                }
                onEndReached={activeTab === 'TRIPS' ? loadMoreTrips : undefined}
                onEndReachedThreshold={0.35}
                ListFooterComponent={
                    loadingMore ? (
                        <View style={styles.footerLoading}>
                            <ActivityIndicator color="#1C1C1E" size="small" />
                        </View>
                    ) : null
                }
                contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}
                showsVerticalScrollIndicator={false}
            />
            <Modal
                visible={Boolean(onboardingUrl)}
                animationType="slide"
                presentationStyle="fullScreen"
                onRequestClose={() => setOnboardingUrl(null)}
            >
                <SafeAreaView style={styles.webViewShell}>
                    <View style={styles.webViewHeader}>
                        <TouchableOpacity onPress={() => setOnboardingUrl(null)} style={styles.headerBtn} activeOpacity={0.7}>
                            <Icon name="close" size={24} color="#1C1C1E" />
                        </TouchableOpacity>
                        <Text style={styles.webViewTitle}>{t('wallet.linkAccountTitle', 'Link account')}</Text>
                        <View style={styles.headerBtnPlaceholder} />
                    </View>
                    {onboardingUrl && (
                        <WebView
                            source={{ uri: onboardingUrl }}
                            startInLoadingState
                            onShouldStartLoadWithRequest={(request) => !handleOnboardingUrl(request.url)}
                            onNavigationStateChange={(navState) => {
                                handleOnboardingUrl(navState.url);
                            }}
                            renderLoading={() => (
                                <View style={styles.webViewLoader}>
                                    <ActivityIndicator color="#1C1C1E" />
                                </View>
                            )}
                        />
                    )}
                </SafeAreaView>
            </Modal>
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

    balanceCard: {
        marginHorizontal: 20,
        marginTop: 16,
        marginBottom: 14,
        backgroundColor: '#FFFFFF',
        borderRadius: 18,
        padding: 18,
        borderWidth: 1,
        borderColor: '#E5E5EA',
        shadowColor: '#1C1C1E',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.06,
        shadowRadius: 14,
        elevation: 3,
    },
    balanceTopRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16 },
    balanceTextBlock: { flex: 1, minWidth: 0 },
    balanceIcon: {
        width: 40,
        height: 40,
        borderRadius: 12,
        backgroundColor: '#F4F4F5',
        borderWidth: 1,
        borderColor: '#E5E5EA',
        alignItems: 'center',
        justifyContent: 'center',
    },
    balanceLabel: {
        color: '#8E8E93',
        fontSize: 12,
        fontWeight: '800',
        letterSpacing: 0.2,
        marginBottom: 6,
    },
    amountContainer: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
    balanceAmount: {
        color: '#111827',
        fontSize: 38,
        fontWeight: '900',
        letterSpacing: -1.2,
    },
    balanceCurrency: { color: '#8E8E93', fontSize: 13, fontWeight: '800' },
    balanceSkeletonWrap: {
        gap: 10,
        paddingTop: 8,
        paddingBottom: 2,
    },
    balanceSkeletonAmount: {
        width: 168,
        height: 42,
        borderRadius: 12,
        backgroundColor: '#F1F2F6',
    },
    balanceSkeletonStatus: {
        width: '78%',
        height: 14,
        borderRadius: 999,
        backgroundColor: '#F1F2F6',
    },
    stripeBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: '#F4F4F5',
        borderRadius: 20,
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderWidth: 1,
        borderColor: '#E5E5EA',
    },
    stripeBadgeText: { color: '#111111', fontSize: 9, fontWeight: '800', letterSpacing: 0.5 },

    pendingRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        backgroundColor: '#F8F8FA',
        borderRadius: 10,
        paddingHorizontal: 10,
        paddingVertical: 9,
    },
    pendingLabel: { color: '#3C3C43', fontSize: 12, flex: 1, fontWeight: '700' },

    autoPayoutInfo: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: '#F8F8FA',
        borderWidth: 1,
        borderColor: '#E5E5EA',
        borderRadius: 12,
        paddingHorizontal: 12,
        paddingVertical: 12,
        gap: 8,
        marginTop: 16,
    },
    autoPayoutCopy: {
        flex: 1,
    },
    autoPayoutTitle: { color: '#1C1C1E', fontSize: 13, fontWeight: '800', letterSpacing: 0 },
    autoPayoutText: { color: '#6B7280', fontSize: 11, fontWeight: '700', marginTop: 2 },

    stripeStatusRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        marginTop: 8,
    },
    stripeStatusText: { color: '#8E8E93', fontSize: 11, fontWeight: '700', flex: 1 },

    navCard: {
        marginHorizontal: 20,
        marginBottom: 14,
        backgroundColor: '#FFFFFF',
        borderRadius: 16,
        borderWidth: 1,
        borderColor: '#E5E5EA',
        padding: 10,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 3 },
        shadowOpacity: 0.035,
        shadowRadius: 8,
        elevation: 2,
    },

    statsRow: {
        flexDirection: 'row',
        paddingHorizontal: 20,
        gap: 10,
        marginBottom: 24,
    },
    statCard: {
        flex: 1,
        backgroundColor: '#FFFFFF',
        borderRadius: 12,
        padding: 14,
        alignItems: 'flex-start',
        gap: 7,
        borderWidth: 1,
        borderColor: '#E5E5EA',
    },
    statValue: { color: '#1C1C1E', fontSize: 15, fontWeight: '900' },
    statValueSkeleton: {
        width: '70%',
        height: 18,
        borderRadius: 8,
        backgroundColor: '#F1F2F6',
    },
    statLabel: { color: '#8E8E93', fontSize: 10, fontWeight: '800', letterSpacing: 0 },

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
    footerLoading: {
        paddingVertical: 18,
        alignItems: 'center',
        justifyContent: 'center',
    },
    webViewShell: {
        flex: 1,
        backgroundColor: '#FFFFFF',
    },
    webViewHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 16,
        paddingVertical: 12,
        borderBottomWidth: 1,
        borderBottomColor: '#E5E5EA',
        backgroundColor: '#FFFFFF',
    },
    webViewTitle: {
        color: '#1C1C1E',
        fontSize: 16,
        fontWeight: '800',
    },
    headerBtnPlaceholder: {
        width: 32,
        height: 32,
    },
    webViewLoader: {
        ...StyleSheet.absoluteFillObject,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#FFFFFF',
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
    inlineLoadingRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginTop: 10,
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 12,
        backgroundColor: '#F4F4F5',
    },
    inlineLoadingText: {
        color: '#6E6E73',
        fontSize: 12,
        fontWeight: '700',
    },
});
