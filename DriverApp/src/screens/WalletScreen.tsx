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
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C } from '../theme/colors';
import { useDriverStore } from '../store/useDriverStore';
import { useOrderStore } from '../store/useOrderStore';
import { useWalletStore } from '../store/useWalletStore';
import { fetchCompletedOrders, fetchAllOrdersByCar } from '../services/amplifyDataService';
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
} from '../services/walletService';

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Formatea centavos MXN → "$1,234.56" */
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

/** Cabecera de grupo de fecha (HOY, AYER, 27 MAY…) */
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

// ─── TransactionRow ───────────────────────────────────────────────────────────

function TransactionRow({ item }: { item: WalletTransaction }) {
    const cfg = txTypeConfig(item.type);
    const isNegative = item.amount < 0;
    const isPending = item.status === 'PENDING' || item.status === 'PROCESSING';

    return (
        <View style={txStyles.row}>
            <View style={[txStyles.iconBox, { backgroundColor: cfg.bgColor }]}>
                <Icon name={cfg.icon} size={20} color={cfg.color} />
            </View>
            <View style={txStyles.info}>
                <Text style={txStyles.description} numberOfLines={1}>{item.description}</Text>
                <Text style={txStyles.date}>{formatDate(item.createdAt)}</Text>
                {isPending && (
                    <View style={txStyles.pendingBadge}>
                        <Text style={txStyles.pendingText}>Pendiente</Text>
                    </View>
                )}
            </View>
            <View style={txStyles.amountCol}>
                <Text style={[txStyles.amount, isNegative ? txStyles.amountNeg : txStyles.amountPos]}>
                    {isNegative ? '-' : '+'}{formatMXN(item.amount)}
                </Text>
                {item.fee > 0 && (
                    <Text style={txStyles.fee}>−{formatMXN(item.fee)} comisión</Text>
                )}
            </View>
        </View>
    );
}

const txStyles = StyleSheet.create({
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingVertical: 16,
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
    },
    iconBox: {
        width: 44,
        height: 44,
        borderRadius: 14, // squircle for modern look
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: 14,
    },
    info: { flex: 1, marginRight: 8, justifyContent: 'center' },
    description: { color: '#1C1C1E', fontSize: 13, fontWeight: '700', marginBottom: 1 },
    date: { color: '#8E8E93', fontSize: 11 },
    pendingBadge: {
        marginTop: 4,
        alignSelf: 'flex-start',
        backgroundColor: '#FFFBEB',
        paddingHorizontal: 8,
        paddingVertical: 2,
        borderRadius: 6,
        borderWidth: 0.5,
        borderColor: '#FDE68A',
    },
    pendingText: { color: '#D97706', fontSize: 9, fontWeight: '800', letterSpacing: 0.3, textTransform: 'uppercase' },
    amountCol: { alignItems: 'flex-end' },
    amount: { fontSize: 15, fontWeight: '800', letterSpacing: -0.3 },
    amountPos: { color: '#10B981' },
    amountNeg: { color: '#1C1C1E' },
    fee: { color: '#8E8E93', fontSize: 11, marginTop: 2 },
});

// ─── Banner: Stripe no conectado ──────────────────────────────────────────────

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
                    Activa los retiros rápidos y directos a tu banco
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


// ─── WalletModal – reemplaza Alert.alert del sistema ──────────────────────────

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

// ─── Pantalla principal ───────────────────────────────────────────────────────

interface Props {
    onClose: () => void;
    /** userId del conductor (Cognito) — se usará como token cuando el backend Stripe esté listo */
    driverToken?: string;
}

/**
 * WalletScreen — Mi Billetera
 *
 * Datos en tiempo real:
 *   - Viajes completados: AppSync (fetchCompletedOrders)
 *   - Stripe balance / payout: obtenidos a través del proxy seguro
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

    const [actionLoading, setActionLoading] = useState(false);
    const [walletModal, setWalletModal] = useState<WalletModalConfig | null>(null);

    const load = useCallback(async (silent = false) => {
        if (!resolvedCarId) {
            setLoading(false);
            setError('No se encontró un vehículo asociado a tu cuenta.');
            return;
        }

        const forceRefresh = silent;
        const now = Date.now();
        const hasOrdersCache = !forceRefresh && allOrdersCache.length > 0 && lastOrdersFetchTime && (now - lastOrdersFetchTime < 300000);
        const hasStripeCache = !forceRefresh && lastStripeFetchTime && (now - lastStripeFetchTime < 300000);

        // Si la caché está caliente y no es refresh forzado, mostrar instantáneo
        if (hasOrdersCache && hasStripeCache) {
            const localTx = allOrdersCache
                .filter(o => o.status === 'COMPLETED')
                .map(o => orderToWalletTransaction({
                    id: o.id,
                    fareTotal: o.fareTotal,
                    createdAt: o.createdAt ?? null,
                    originAddress: o.originAddress ?? null,
                    destAddress: o.destAddress ?? null,
                    status: o.status ?? 'COMPLETED',
                }));

            const combined = [...localTx, ...stripeTransactions].sort((a, b) => {
                const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
                const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
                return tb - ta;
            });

            setTransactions(combined);
            setLoading(false);
            setRefreshing(false);
            return;
        }

        if (!silent) setLoading(true);
        setError(null);
        try {
            // 1. Obtener viajes completados desde AppSync
            let completedOrders: Order[] = [];
            if (hasOrdersCache) {
                completedOrders = allOrdersCache.filter(o => o.status === 'COMPLETED');
            } else {
                try {
                    console.log('[WalletScreen] Obteniendo órdenes completas de AppSync para caché...');
                    const allOrders = await fetchAllOrdersByCar(resolvedCarId);
                    setAllOrdersCache(allOrders);
                    completedOrders = allOrders.filter(o => o.status === 'COMPLETED');
                } catch (err) {
                    console.log('[WalletScreen] Error al obtener todas las órdenes, intentando solo completadas:', err);
                    completedOrders = await fetchCompletedOrders(resolvedCarId);
                }
            }

            const localTx = completedOrders.map(o => orderToWalletTransaction({
                id: o.id,
                fareTotal: o.fareTotal,
                createdAt: o.createdAt ?? null,
                originAddress: o.originAddress ?? null,
                destAddress: o.destAddress ?? null,
                status: o.status ?? 'COMPLETED',
            }));

            let currentStripeAccount: StripeConnectAccount | null = stripeAccount;
            let currentStripeBalance: WalletBalance | null = stripeBalance;
            let currentStripeTx: WalletTransaction[] = stripeTransactions;

            // 2. Obtener estado de Stripe Connect si hay token (tolerante a fallos si no está configurado)
            const token = (await getAuthBearerToken()) || driverToken;
            if (token) {
                if (hasStripeCache) {
                    currentStripeAccount = stripeAccount;
                    currentStripeBalance = stripeBalance;
                    currentStripeTx = stripeTransactions;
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
                        console.log('[WalletScreen] Backend Stripe no configurado u offline:', stripeErr);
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

            // Ordenar del más reciente al más antiguo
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
    }, [
        resolvedCarId,
        driverToken,
        allOrdersCache,
        lastOrdersFetchTime,
        stripeAccount,
        stripeBalance,
        stripeTransactions,
        lastStripeFetchTime,
        setAllOrdersCache,
        setStripeData
    ]);

    useEffect(() => { void load(); }, [load]);

    // ─── Métricas calculadas desde datos reales ────────────────────────────────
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

    // ─── Handlers ─────────────────────────────────────────────────────────────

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
                message: 'Aún no tienes ganancias listas para retirar. Los fondos se liquidan 2 días hábiles después de cada viaje.',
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
            message: `Transferiremos ${formatMXN(availableCents)} a tu cuenta •${stripeAccount.bankLast4 || 'debit'} de ${stripeAccount.bankName ?? 'tu banco'}. El depósito llega en 1–2 días hábiles.`,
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
                        title: '¡Retiro solicitado!',
                        message: `Tu retiro por ${formatMXN(result.amount)} está en camino. Llegará el ${formatDate(result.arrivalDate)}.`,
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
                        message: err.message || 'No se pudo procesar el retiro. Reintenta más tarde.',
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
                title: 'Sesión expirada',
                message: 'No se encontró una sesión activa. Por favor cierra y vuelve a abrir la aplicación.',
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
                throw new Error('No se recibió la URL de vinculación.');
            }
        } catch (err: any) {
            console.log('[WalletScreen] Error al vincular Stripe:', err);
            setWalletModal({
                icon: 'alert-circle-outline',
                iconColor: '#FF3B30', // iOS Error Red
                iconBg: 'rgba(255,59,48,0.12)',
                title: 'Error de vinculación',
                message: err.message || 'No se pudo conectar con el servidor de pagos. Reintenta más tarde.',
                primaryLabel: 'Entendido',
                onPrimary: () => {},
            });
        } finally {
            setActionLoading(false);
        }
    };

    // Resolviendo el estado visual de Stripe
    const getStripeStatusText = () => {
        if (!stripeAccount) return 'Stripe Connect · Cargando...';
        switch (stripeAccount.status) {
            case 'ACTIVE':
                return `Stripe Connect · Activo (• ${stripeAccount.bankLast4 || 'Banco'} - ${stripeAccount.bankName || 'Vínculo'})`;
            case 'PENDING_VERIFICATION':
                return 'Stripe Connect · Verificación pendiente';
            case 'RESTRICTED':
                return 'Stripe Connect · Cuenta restringida';
            default:
                return 'Stripe Connect · Cuenta no vinculada';
        }
    };

    // ─── Encabezado del FlatList ───────────────────────────────────────────────

    const ListHeader = () => (
        <>
            {/* ── Tarjeta de ganancias o saldo (datos reales) ── */}
            <View style={styles.balanceCard}>
                <View style={styles.balanceRow}>
                    <View style={{ flex: 1 }}>
                        <Text style={styles.balanceLabel}>
                            {stripeAccount?.status === 'ACTIVE' ? 'SALDO DISPONIBLE PARA RETIRO' : 'GANANCIAS NETAS (VIAJES)'}
                        </Text>
                        {loading && transactions.length === 0 ? (
                            <ActivityIndicator color="#FFFFFF" style={{ marginVertical: 12, alignSelf: 'flex-start' }} />
                        ) : (
                            <View style={styles.amountContainer}>
                                <Text style={styles.balanceAmount}>
                                    {stripeAccount?.status === 'ACTIVE' ? formatMXN(stripeBalance?.available ?? 0) : formatMXN(totalEarnedCents)}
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

                {/* Saldo pendiente (si existe) */}
                {stripeAccount?.status === 'ACTIVE' && stripeBalance && stripeBalance.pending > 0 && (
                    <View style={styles.pendingRow}>
                        <Icon name="time-outline" size={14} color="#FBBF24" />
                        <Text style={styles.pendingLabel}>
                            {formatMXN(stripeBalance.pending)} MXN pendientes de liquidación
                        </Text>
                    </View>
                )}

                {/* Comisión plataforma (si no está activa la cuenta, se muestra en base a viajes locales) */}
                {(!stripeAccount || stripeAccount.status !== 'ACTIVE') && !loading && totalFeeCents > 0 && (
                    <View style={styles.pendingRow}>
                        <Icon name="pie-chart-outline" size={14} color="#EF4444" />
                        <Text style={styles.pendingLabel}>
                            {formatMXN(totalFeeCents)} de comisión cobrada (20%)
                        </Text>
                    </View>
                )}

                {/* Botón retirar */}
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

            {/* ── Banner de onboarding Stripe (solo si no está activo) ── */}
            {(!stripeAccount || stripeAccount.status !== 'ACTIVE') && (
                <ConnectBanner onPress={handleStripeOnboard} loading={actionLoading} />
            )}

            {/* ── Stats reales ── */}
            <View style={styles.statsRow}>
                <View style={styles.statCard}>
                    <Icon name="trending-up-outline" size={20} color="#22C55E" />
                    <Text style={styles.statValue}>
                        {loading && transactions.length === 0 ? '–' : formatMXN(totalEarnedCents)}
                    </Text>
                    <Text style={styles.statLabel}>Ganancias netas</Text>
                </View>
                <View style={styles.statCard}>
                    <Icon name="car-sport-outline" size={20} color="#3B82F6" />
                    <Text style={styles.statValue}>{loading && transactions.length === 0 ? '–' : String(tripCount)}</Text>
                    <Text style={styles.statLabel}>Viajes</Text>
                </View>
                <View style={styles.statCard}>
                    <Icon name="receipt-outline" size={20} color="#EF4444" />
                    <Text style={styles.statValue}>
                        {loading && transactions.length === 0 ? '–' : formatMXN(totalFeeCents)}
                    </Text>
                    <Text style={styles.statLabel}>Comisiones</Text>
                </View>
            </View>

            <Text style={styles.sectionTitle}>RESUMEN DEL PERÍODO</Text>
        </>
    );

    // Render agrupado por fecha
    const groupedData = useMemo(() => groupByDate(transactions), [transactions]);
    type ListItem = { type: 'header'; date: string } | { type: 'tx'; data: WalletTransaction };
    const flatGrouped: ListItem[] = groupedData.flatMap(g => [
        { type: 'header' as const, date: g.date },
        ...g.data.map(d => ({ type: 'tx' as const, data: d })),
    ]);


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
                                <Icon name="car-outline" size={40} color="#C7C7CC" />
                                <Text style={styles.emptyText}>Sin viajes completados aún</Text>
                                <Text style={styles.emptySubtext}>
                                    Tus ganancias aparecerán aquí una vez que completes tu primer viaje.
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

// ─── Estilos ──────────────────────────────────────────────────────────────────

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
