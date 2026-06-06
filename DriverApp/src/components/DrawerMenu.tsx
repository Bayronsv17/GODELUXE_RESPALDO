import React, { useCallback, useEffect, useState } from 'react';
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    ScrollView,
    Animated,
    Dimensions,
    Image,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Icon from 'react-native-vector-icons/Ionicons';
import { T } from '../theme/typography';
import { C } from '../theme/colors';
import { DriverAccount } from '../types';
import { isDrivingMode, enterDrivingMode, exitDrivingMode } from '../services/dndService';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fetchCompletedOrders } from '../services/amplifyDataService';
import { useDriverStore } from '../store/useDriverStore';

import { L } from '../theme/layout';

import { S3Image } from './S3Image';

const DRAWER_WIDTH = L.sidebar.width;
const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = L.window;

interface MenuItem {
    id: string;
    icon: string;
    label: string;
    onPress: () => void;
    danger?: boolean;
    badge?: number;
    iconBg?: string;
    iconColor?: string;
}

interface Props {
    visible: boolean;
    slideAnim: Animated.Value;
    driverAccount: DriverAccount;
    activeRouteId?: string;
    email?: string;
    onClose: () => void;
    onNavigateHome: () => void;
    onNavigateInbox: () => void;
    onNavigateAccount: () => void;
    onNavigateEarnings: () => void;
    onNavigateAnalytics: () => void;
    onNavigateSupport: () => void;
    onNavigateWallet: () => void;
    onSignOut: () => void;
    /** Modo prueba: ignora el filtro de tier y acepta todos los tipos de servicio */
    acceptAllTypes?: boolean;
    onToggleAcceptAllTypes?: () => void;
}

const getTierBadgeConfig = (tier?: string) => {
    const t = tier || 'LITE';
    switch (t) {
        case 'BLACK':
        case 'DELUXE_BLACK':
            return { label: 'GO BLACK', bg: '#000000', text: '#D4AF37', border: '#D4AF37', icon: 'star' };
        case 'COMFORT':
            return { label: 'GO COMFORT', bg: '#0284C7', text: '#FFFFFF', border: '#7DF9FF', icon: 'sparkles' };
        case 'XL':
        case 'DELUXE_SUV':
            return { label: 'GO XL', bg: '#4F46E5', text: '#FFFFFF', border: '#C7D2FE', icon: 'car-sport' };
        case 'MOTO':
            return { label: 'GO MOTO', bg: '#D97706', text: '#FFFFFF', border: '#FEF3C7', icon: 'bicycle' };
        case 'GREEN':
            return { label: 'GO GREEN', bg: '#059669', text: '#FFFFFF', border: '#A7F3D0', icon: 'leaf' };
        case 'DELUXE':
            return { label: 'GO DELUXE', bg: '#DC2626', text: '#FFFFFF', border: '#FECACA', icon: 'flame' };
        default: // LITE
            return { label: 'GO LITE', bg: '#D4AF37', text: '#000000', border: '#FFFFFF', icon: 'shield-checkmark' };
    }
};

const getInitials = (account: DriverAccount) => {
    const first = account.firstName?.[0]?.toUpperCase() ?? '';
    const last = account.lastName?.[0]?.toUpperCase() ?? '';
    return `${first}${last}` || 'D';
};

/** Deduplicates driver names — fixes "Juan Manuel Juan Manuel" → "Juan Manuel" */
const cleanDriverName = (account: DriverAccount): string => {
    const clean = (s?: string) => {
        if (!s) return '';
        const t = s.replace(/\s+/g, ' ').trim();
        const ws = t.split(/\s+/);
        // Remove intra-field duplicates: "Juan Manuel Juan Manuel" → "Juan Manuel"
        if (ws.length > 1 && ws.length % 2 === 0) {
            const h = ws.length / 2;
            if (ws.slice(0, h).join(' ').toLowerCase() === ws.slice(h).join(' ').toLowerCase()) {
                return ws.slice(0, h).join(' ');
            }
        }
        return t;
    };
    const fn = clean(account.firstName);
    const ln = clean(account.lastName);
    // Only skip lastName if it is EXACTLY equal to firstName (full duplicate)
    if (!ln || fn.toLowerCase() === ln.toLowerCase()) return fn;
    const full = `${fn} ${ln}`.trim();
    // Check if the concatenation itself is a repeated half (e.g. fn="Juan Manuel", ln="Juan Manuel")
    const ws = full.split(/\s+/);
    if (ws.length > 1 && ws.length % 2 === 0) {
        const h = ws.length / 2;
        if (ws.slice(0, h).join(' ').toLowerCase() === ws.slice(h).join(' ').toLowerCase()) {
            return ws.slice(0, h).join(' ');
        }
    }
    return full;
};

export function DrawerMenu({
    visible,
    slideAnim,
    driverAccount,
    activeRouteId = 'home',
    email = '',
    onClose,
    onNavigateHome,
    onNavigateInbox,
    onNavigateAccount,
    onNavigateEarnings,
    onNavigateAnalytics,
    onNavigateSupport,
    onNavigateWallet,
    onSignOut,
    acceptAllTypes = false,
    onToggleAcceptAllTypes,
}: Props) {
    const insets = useSafeAreaInsets();
    const [dndActive, setDndActive] = useState(isDrivingMode());
    const [stats, setStats] = useState<{ rating: string; completed: number; ratedTrips: number; totalHistory: number } | null>(null);
    const [statsError, setStatsError] = useState(false);
    const carId = useDriverStore((s) => s.carId);
    const car = useDriverStore((s) => s.car);
    const photoUrl = useDriverStore((s) => s.photoUrl);
    const [imgError, setImgError] = useState(false);

    // Usar carId del store, con car?.id como fallback por si el store tardó en sincronizar
    const resolvedCarId = carId ?? car?.id ?? null;

    useEffect(() => {
        setDndActive(isDrivingMode());
        if (visible && driverAccount?.userId) {
            void loadStatsWithCache(driverAccount.userId);
        }
    }, [visible, driverAccount?.userId, resolvedCarId]);

    useEffect(() => {
        setImgError(false);
    }, [photoUrl, driverAccount?.documents?.profilePhotoUri]);

    const CACHE_KEY = `drawer_stats_${driverAccount?.userId ?? 'unknown'}`;

    const loadStatsWithCache = async (userId: string) => {
        // 1. Leer caché y mostrar INMEDIATAMENTE — sin ningún estado de carga visible
        try {
            const cached = await AsyncStorage.getItem(`drawer_stats_${userId}`);
            if (cached) {
                setStats(JSON.parse(cached));
            }
        } catch { /* ignorar */ }
        // 2. Refrescar SOLO el caché en background — nunca toca la UI mientras el drawer está abierto
        //    La próxima vez que se abra el drawer verá los datos frescos de forma instantánea
        void refreshCacheInBackground();
    };

    const refreshCacheInBackground = async () => {
        try {
            const storeState = useDriverStore.getState();
            const currentCarId = storeState.carId ?? storeState.car?.id ?? null;
            if (!currentCarId) return;

            const completedOrders = await fetchCompletedOrders(currentCarId);
            const ratedOrders = completedOrders.filter(o => o.providerRating != null && o.providerRating > 0);
            const avgRating = ratedOrders.length > 0
                ? ratedOrders.reduce((acc, curr) => acc + (curr.providerRating || 0), 0) / ratedOrders.length
                : null;

            const freshStats = {
                rating: avgRating !== null ? avgRating.toFixed(1) : '--',
                completed: completedOrders.length,
                totalHistory: completedOrders.length,
                ratedTrips: ratedOrders.length,
            };
            // Actualizar el caché y la UI de inmediato
            await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(freshStats));
            setStats(freshStats);
            setStatsError(false);
        } catch (e: any) {
            console.warn('[DrawerMenu] Background cache refresh error:', e);
            setStatsError(true);
        }
    };

    const toggleDnd = useCallback(async () => {
        if (dndActive) {
            await exitDrivingMode();
        } else {
            await enterDrivingMode();
        }
        setDndActive(prev => !prev);
    }, [dndActive]);

    if (!visible) return null;

    const tierConfig = getTierBadgeConfig(driverAccount?.vehicleTier);

    const translateX = slideAnim.interpolate({
        inputRange: [0, 1],
        outputRange: [-DRAWER_WIDTH, 0],
    });

    const backdropOpacity = slideAnim.interpolate({
        inputRange: [0, 1],
        outputRange: [0, 1],
    });

    const navItems: MenuItem[] = [
        {
            id: 'home',
            icon: 'home-outline',
            label: 'Inicio',
            onPress: () => { onClose(); setTimeout(onNavigateHome, 220); },
        },
        {
            id: 'inbox',
            icon: 'mail-outline',
            label: 'Inbox',
            onPress: () => { onClose(); setTimeout(onNavigateInbox, 220); },
        },
    ];

    const driverItems: MenuItem[] = [
        {
            id: 'wallet',
            icon: 'wallet-outline',
            label: 'Mi Billetera',
            onPress: () => { onClose(); setTimeout(onNavigateWallet, 220); },
        },
        {
            id: 'analytics',
            icon: 'stats-chart-outline',
            label: 'Mi Rendimiento',
            onPress: () => { onClose(); setTimeout(onNavigateAnalytics, 220); },
        },
        {
            id: 'account',
            icon: 'person-outline',
            label: 'Mi Perfil',
            onPress: () => { onClose(); setTimeout(onNavigateAccount, 220); },
        },
        {
            id: 'support',
            icon: 'headset-outline',
            label: 'Soporte',
            onPress: () => {
                onClose();
                setTimeout(onNavigateSupport, 220);
            },
        },
    ];

    const renderItem = (item: MenuItem) => {
        return (
            <TouchableOpacity
                key={item.id}
                style={styles.menuItem}
                onPress={item.onPress}
                activeOpacity={0.7}
                accessibilityRole="menuitem"
                accessibilityLabel={
                    item.badge && item.badge > 0
                        ? `${item.label}, ${item.badge} notificaciones sin leer`
                        : item.label
                }
                accessibilityHint={`Navegar a ${item.label}`}
            >
                <View style={styles.menuItemIcon} accessible={false}>
                    <Icon
                        name={item.icon}
                        size={20}
                        color="#3C3C43"
                        accessible={false}
                    />
                </View>
                <Text style={styles.menuItemText} accessible={false}>
                    {item.label}
                </Text>
                {item.badge != null && item.badge > 0 && (
                    <View style={styles.menuBadge} accessible={false}>
                        <Text style={styles.menuBadgeText} accessible={false}>{item.badge}</Text>
                    </View>
                )}
            </TouchableOpacity>
        );
    };

    return (
        <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
            <Animated.View style={[styles.backdrop, { opacity: backdropOpacity }]}>
                <TouchableOpacity
                    style={StyleSheet.absoluteFill}
                    onPress={onClose}
                    activeOpacity={1}
                    accessibilityRole="button"
                    accessibilityLabel="Cerrar menú"
                    accessibilityHint="Toca para cerrar el menú lateral"
                />
            </Animated.View>

            <Animated.View style={[styles.drawer, { transform: [{ translateX }] }]}>
                <ScrollView showsVerticalScrollIndicator={false} bounces={false} contentContainerStyle={{ flexGrow: 1 }}>
                    {/* Header estilo vertical según referencia */}
                    <View style={[styles.drawerHeader, { paddingTop: insets.top + 10 }]}>
                        <View
                            style={[styles.avatarContainer]}
                            accessible={true}
                            accessibilityRole="image"
                            accessibilityLabel={`Foto de perfil de ${cleanDriverName(driverAccount)}`}
                        >
                            <View style={styles.avatar} accessible={false}>
                                {photoUrl && !imgError ? (
                                    <Image source={{ uri: photoUrl, cache: 'force-cache' }} style={styles.avatarImage} resizeMode="cover" onError={() => setImgError(true)} />
                                ) : driverAccount.documents?.profilePhotoUri && !imgError ? (
                                    <S3Image path={driverAccount.documents.profilePhotoUri} style={styles.avatarImage} resizeMode="cover" fallbackInitials={getInitials(driverAccount)} />
                                ) : (
                                    <Text style={styles.avatarText}>{getInitials(driverAccount)}</Text>
                                )}
                            </View>

                            {/* Premium Service Tier Badge en la posición original (esquina superior derecha) */}
                            <View style={[styles.premiumTierBadge, { backgroundColor: tierConfig.bg, borderColor: tierConfig.border }]}>
                                <Icon name={tierConfig.icon} size={12} color={tierConfig.text} style={{ marginRight: 4 }} />
                                <Text style={[styles.premiumTierText, { color: tierConfig.text }]}>
                                    {tierConfig.label}
                                </Text>
                            </View>
                        </View>
                        
                        <View style={styles.headerInfoVertical}>
                            <Text style={styles.drawerName} numberOfLines={2}>
                                {cleanDriverName(driverAccount)}
                            </Text>
                            <Text style={styles.drawerEmail} numberOfLines={1} ellipsizeMode="tail">
                                {email || 'conductor@godeluxe.mx'}
                            </Text>
                        </View>

                        {/* Tarjeta de Experiencia Driver */}
                        <View style={styles.experienceCard}>
                            <View style={styles.experienceTop}>
                                <View style={{ flex: 1 }}>
                                    <Text style={styles.experienceTitle}>TU EXPERIENCIA</Text>
                                    <View style={styles.starsContainer}>
                                        {[1, 2, 3, 4, 5].map((s) => (
                                            <Icon
                                                key={s}
                                                name={!stats || stats.rating === '--' ? 'star-outline' : (s <= Math.floor(Number(stats.rating)) ? 'star' : (s - 0.5 <= Number(stats.rating) ? 'star-half' : 'star-outline'))}
                                                size={12}
                                                color={statsError ? '#C7C7CC' : (!stats || stats.rating === '--' ? '#C7C7CC' : C.gold)}
                                                style={{ marginRight: 2 }}
                                                accessible={false}
                                            />
                                        ))}
                                    </View>
                                </View>
                                <Text style={styles.largeRating}>
                                    {statsError ? '--' : (stats?.rating ?? '--')}
                                </Text>
                            </View>

                            {statsError
                                ? <Text style={[styles.experienceSubtext, { color: '#EF4444' }]}>Sin datos disponibles</Text>
                                : <Text style={styles.experienceSubtext}>Basado en {stats?.ratedTrips ?? '--'} viajes calificados</Text>
                            }

                            <View style={styles.experienceStats}>
                                <View style={styles.statColumn}>
                                    <Text style={styles.statNumber}>{stats?.completed ?? '--'}</Text>
                                    <Text style={styles.statLabel}>finalizados</Text>
                                </View>
                                <View style={styles.statDivider} />
                                <View style={styles.statColumn}>
                                    <Text style={styles.statNumber}>{stats?.totalHistory ?? '--'}</Text>
                                    <Text style={styles.statLabel}>en historial</Text>
                                </View>
                            </View>
                        </View>
                    </View>

                    <View style={styles.menuContent}>
                        <View style={styles.section}>
                            {navItems.map(renderItem)}
                        </View>

                        <View style={styles.section}>
                            {driverItems.map(renderItem)}

                            <TouchableOpacity
                                style={styles.menuItem}
                                onPress={toggleDnd}
                                activeOpacity={0.7}
                                accessibilityRole="switch"
                                accessibilityLabel="Modo No Molestar"
                                accessibilityHint={dndActive ? 'Activado. Toca para desactivar' : 'Desactivado. Toca para activar'}
                                accessibilityState={{ checked: dndActive }}
                            >
                                <View style={[styles.menuItemIcon, dndActive && styles.menuItemIconActive]} accessible={false}>
                                    <Icon
                                        name={dndActive ? 'notifications-off-outline' : 'notifications-outline'}
                                        size={20}
                                        color={dndActive ? C.gold : '#3C3C43'}
                                        accessible={false}
                                    />
                                </View>
                                <View style={{ flex: 1 }} accessible={false}>
                                    <Text style={styles.menuItemText} accessible={false}>No Molestar</Text>
                                </View>
                                <View style={[styles.dndPill, dndActive && styles.dndPillActive]} accessible={false}>
                                    <Text style={[styles.dndPillText, dndActive && styles.dndPillTextActive]} accessible={false}>
                                        {dndActive ? 'ON' : 'OFF'}
                                    </Text>
                                </View>
                            </TouchableOpacity>

                            {/* ── Switch: Aceptar todos los servicios (modo prueba) ── */}
                            <TouchableOpacity
                                style={styles.menuItem}
                                onPress={onToggleAcceptAllTypes}
                                activeOpacity={0.7}
                                accessibilityRole="switch"
                                accessibilityLabel="Aceptar todos los servicios"
                                accessibilityHint={acceptAllTypes ? 'Activado. Filtrando por tu tier. Toca para ver todos los tipos.' : 'Desactivado. Toca para aceptar cualquier tipo de servicio'}
                                accessibilityState={{ checked: acceptAllTypes }}
                            >
                                <View style={[styles.menuItemIcon, acceptAllTypes && styles.menuItemIconTestActive]} accessible={false}>
                                    <Icon
                                        name="options-outline"
                                        size={20}
                                        color={acceptAllTypes ? '#FF9500' : '#3C3C43'}
                                        accessible={false}
                                    />
                                </View>
                                <View style={{ flex: 1 }} accessible={false}>
                                    <Text style={styles.menuItemText} accessible={false}>Todos los servicios</Text>
                                    <Text style={styles.menuItemSubtext} accessible={false}>Modo prueba</Text>
                                </View>
                                <View style={[styles.dndPill, acceptAllTypes && styles.testPillActive]} accessible={false}>
                                    <Text style={[styles.dndPillText, acceptAllTypes && styles.dndPillTextActive]} accessible={false}>
                                        {acceptAllTypes ? 'ON' : 'OFF'}
                                    </Text>
                                </View>
                            </TouchableOpacity>
                        </View>

                        {/* Cerrar sesión: inline en la lista, igual que app cliente */}
                        <View style={styles.signOutSection}>
                            <TouchableOpacity
                                style={styles.signOutButton}
                                onPress={onSignOut}
                                activeOpacity={0.7}
                                accessibilityRole="button"
                                accessibilityLabel="Cerrar sesión"
                                accessibilityHint="Cierra tu sesión actual y regresa a la pantalla de inicio de sesión"
                            >
                                <View style={styles.signOutIcon}>
                                    <Icon name="log-out-outline" size={20} color={C.error} accessible={false} />
                                </View>
                                <Text style={styles.signOutText} accessible={false}>Cerrar sesión</Text>
                            </TouchableOpacity>
                        </View>
                    </View>
                </ScrollView>
            </Animated.View>
        </View>
    );
}

const styles = StyleSheet.create({
    backdrop: {
        ...StyleSheet.absoluteFillObject,
        backgroundColor: 'rgba(0,0,0,0.5)',
    },
    drawer: {
        position: 'absolute',
        top: 0,
        left: 0,
        bottom: 0,
        width: DRAWER_WIDTH,
        backgroundColor: '#FFFFFF',
        zIndex: L.layer.sidebar,
    },
    // ── Header: fondo oscuro, igual que app cliente ──
    drawerHeader: {
        backgroundColor: '#1C1C1E',
        paddingBottom: 20,
        paddingHorizontal: 20,
        borderBottomWidth: 0,
    },
    avatarContainer: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        marginBottom: 14,
    },
    avatar: {
        width: 64,
        height: 64,
        borderRadius: 32,
        backgroundColor: '#2C2C2E',
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 2,
        borderColor: 'rgba(255,255,255,0.15)',
        overflow: 'hidden',
    },
    avatarImage: {
        width: '100%',
        height: '100%',
    },
    avatarText: {
        color: '#FFFFFF',
        fontSize: 26,
        fontWeight: '700',
    },
    headerInfoVertical: {
        marginBottom: 16,
        marginTop: 2,
    },
    drawerName: {
        color: '#FFFFFF',
        fontSize: 18,
        fontWeight: '700',
        marginBottom: 3,
    },
    drawerEmail: {
        color: 'rgba(255,255,255,0.55)',
        fontSize: 13,
    },
    premiumTierBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 12,
        borderWidth: 1,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.15,
        shadowRadius: 4,
        elevation: 3,
    },
    premiumTierText: {
        fontSize: 10,
        fontWeight: '800',
        letterSpacing: 0.5,
    },
    // ── Tarjeta de Experiencia (original) ──
    experienceCard: {
        backgroundColor: '#FFFFFF',
        borderRadius: 12,
        padding: 12,
        shadowColor: '#000',
        shadowOpacity: 0.15,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 2 },
        elevation: 6,
        borderWidth: 1,
        borderColor: 'rgba(212, 175, 55, 0.3)',
    },
    experienceTop: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
    },
    experienceTitle: {
        color: '#8E8E93',
        fontSize: 11,
        fontWeight: '800',
        letterSpacing: 0.5,
        marginBottom: 4,
    },
    starsContainer: {
        flexDirection: 'row',
    },
    largeRating: {
        color: '#1C1C1E',
        fontSize: 24,
        fontWeight: '800',
    },
    experienceSubtext: {
        color: '#8E8E93',
        fontSize: 11,
        marginTop: 4,
        marginBottom: 12,
    },
    experienceStats: {
        flexDirection: 'row',
        alignItems: 'center',
        borderTopWidth: 1,
        borderTopColor: '#F2F2F7',
        paddingTop: 12,
    },
    statColumn: {
        flex: 1,
    },
    statNumber: {
        color: '#1C1C1E',
        fontSize: 16,
        fontWeight: '800',
        marginBottom: 2,
    },
    statLabel: {
        color: '#8E8E93',
        fontSize: 11,
    },
    statDivider: {
        width: 1,
        height: 24,
        backgroundColor: '#F2F2F7',
        marginHorizontal: 16,
    },
    menuContent: {
        flex: 1,
        paddingTop: 8,
    },
    section: {
        paddingHorizontal: 0,
    },
    sectionDivider: {
        paddingHorizontal: 20,
        paddingTop: 18,
        paddingBottom: 6,
    },
    sectionTitle: {
        color: '#AEAEB2',
        fontSize: 10,
        fontWeight: '700',
        letterSpacing: 1.2,
    },
    // ── Items: igual que app cliente — sin borderRadius, con separador ──
    menuItem: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 20,
        paddingVertical: 14,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: '#E5E5EA',
        marginVertical: 0,
    },
    menuItemActive: {
        backgroundColor: '#FAFAF5',
    },
    activeBar: {
        position: 'absolute',
        left: 0,
        top: 10,
        bottom: 10,
        width: 3,
        borderTopRightRadius: 4,
        borderBottomRightRadius: 4,
        backgroundColor: C.gold,
    },
    // ── Iconos circulares, igual que app cliente (gris uniforme, sin colores) ──
    menuItemIcon: {
        width: 38,
        height: 38,
        borderRadius: 19,
        backgroundColor: '#F0F0F3',
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: 14,
    },
    menuItemIconActive: {
        backgroundColor: 'rgba(212, 175, 55, 0.1)',
    },
    menuItemText: {
        flex: 1,
        color: '#1C1C1E',
        fontSize: 16,
        fontWeight: '500',
    },
    menuItemTextActive: {
        color: C.gold,
        fontWeight: '700',
    },
    menuBadge: {
        backgroundColor: C.error,
        borderRadius: 10,
        minWidth: 18,
        height: 18,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 4,
    },
    menuBadgeText: {
        color: '#fff',
        fontSize: 10,
        fontWeight: '800',
    },
    dndPill: {
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 12,
        backgroundColor: '#F2F2F7',
    },
    dndPillActive: {
        backgroundColor: '#EF4444',
    },
    dndPillText: {
        color: '#8E8E93',
        fontSize: 10,
        fontWeight: '800',
    },
    dndPillTextActive: {
        color: '#FFFFFF',
    },
    menuItemIconTestActive: {
        backgroundColor: 'rgba(255, 149, 0, 0.12)',
        borderColor: 'rgba(255, 149, 0, 0.3)',
    },
    menuItemSubtext: {
        color: '#AEAEB2',
        fontSize: 11,
        marginTop: 1,
    },
    testPillActive: {
        backgroundColor: '#FF9500',
    },
    // ── Cerrar sesión: inline en la lista, separador arriba, igual que cliente ──
    signOutSection: {
        marginTop: 8,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: '#E5E5EA',
        paddingBottom: 12,
    },
    signOutButton: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 20,
        paddingVertical: 16,
    },
    signOutIcon: {
        width: 38,
        height: 38,
        borderRadius: 19,
        backgroundColor: 'rgba(255, 59, 48, 0.08)',
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: 14,
    },
    signOutText: {
        color: C.error,
        fontSize: 16,
        fontWeight: '600',
        flex: 1,
    },
    versionText: {
        display: 'none', // eliminado por diseño
    },
});

export default DrawerMenu;
