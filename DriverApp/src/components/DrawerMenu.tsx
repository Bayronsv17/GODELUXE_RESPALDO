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
    Linking,
    Alert,
} from 'react-native';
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
    onSignOut: () => void;
    /** Modo prueba: ignora el filtro de tier y acepta todos los tipos de servicio */
    acceptAllTypes?: boolean;
    onToggleAcceptAllTypes?: () => void;
}

const getTierBadgeConfig = (tier?: DriverAccount['vehicleTier']) => {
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
    onSignOut,
    acceptAllTypes = false,
    onToggleAcceptAllTypes,
}: Props) {
    const insets = useSafeAreaInsets();
    const [dndActive, setDndActive] = useState(isDrivingMode());
    const [stats, setStats] = useState({ rating: '5.0', completed: 0, ratedTrips: 0, totalHistory: 0 });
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
            void fetchMenuStats();
        }
    }, [visible, driverAccount?.userId, resolvedCarId]);

    useEffect(() => {
        setImgError(false);
    }, [photoUrl, driverAccount?.documents?.profilePhotoUri]);

    const fetchMenuStats = async () => {
        try {
            if (!resolvedCarId) return;
            setStatsError(false);
            const completedOrders = await fetchCompletedOrders(resolvedCarId);
            const ratedOrders = completedOrders.filter(o => o.providerRating != null && o.providerRating > 0);
            
            let avgRating = 5.0;
            if (ratedOrders.length > 0) {
                const totalRating = ratedOrders.reduce((acc, curr) => acc + (curr.providerRating || 0), 0);
                avgRating = totalRating / ratedOrders.length;
            }

            setStats({
                rating: avgRating.toFixed(1),
                completed: completedOrders.length,
                totalHistory: completedOrders.length,
                ratedTrips: ratedOrders.length,
            });
        } catch (e) {
            console.warn('[DrawerMenu] Error fetching stats:', e);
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
            iconBg: 'rgba(212, 175, 55, 0.12)',
            iconColor: '#D4AF37',
        },
        {
            id: 'inbox',
            icon: 'mail-outline',
            label: 'Inbox',
            onPress: () => { onClose(); setTimeout(onNavigateInbox, 220); },
            iconBg: 'rgba(59, 130, 246, 0.12)',
            iconColor: '#3B82F6',
        },
    ];

    const driverItems: MenuItem[] = [
        {
            id: 'earnings',
            icon: 'cash-outline',
            label: 'Ganancias',
            onPress: () => { onClose(); setTimeout(onNavigateEarnings, 220); },
            iconBg: 'rgba(16, 185, 129, 0.12)',
            iconColor: '#10B981',
        },
        {
            id: 'analytics',
            icon: 'stats-chart-outline',
            label: 'Analítica',
            onPress: () => { onClose(); setTimeout(onNavigateAnalytics, 220); },
            iconBg: 'rgba(16, 185, 129, 0.12)',
            iconColor: '#10B981',
        },
        {
            id: 'account',
            icon: 'person-outline',
            label: 'Mi Perfil',
            onPress: () => { onClose(); setTimeout(onNavigateAccount, 220); },
            iconBg: 'rgba(147, 51, 234, 0.12)',
            iconColor: '#9333EA',
        },
    ];

    const supportItems: MenuItem[] = [
        {
            id: 'help',
            icon: 'help-circle-outline',
            label: 'Ayuda',
            onPress: () => {
                onClose();
                Linking.openURL('https://wa.me/5215500000000?text=Hola%2C%20necesito%20ayuda').catch(() => {
                    Alert.alert('Soporte', 'Comunícate a soporte@godeluxe.mx');
                });
            },
            iconBg: 'rgba(245, 158, 11, 0.12)',
            iconColor: '#F59E0B',
        },
    ];

    const renderItem = (item: MenuItem) => {
        const isActive = activeRouteId === item.id;
        return (
            <TouchableOpacity
                key={item.id}
                style={[styles.menuItem, isActive && styles.menuItemActive]}
                onPress={item.onPress}
                activeOpacity={0.7}
                accessibilityRole="menuitem"
                accessibilityLabel={
                    item.badge && item.badge > 0
                        ? `${item.label}, ${item.badge} notificaciones sin leer`
                        : item.label
                }
                accessibilityState={{ selected: isActive }}
                accessibilityHint={`Navegar a ${item.label}`}
            >
                {isActive && <View style={styles.activeBar} accessible={false} />}
                <View style={[styles.menuItemIcon, { backgroundColor: isActive ? 'transparent' : (item.iconBg || '#F2F2F7') }]} accessible={false}>
                    <Icon
                        name={item.icon}
                        size={20}
                        color={isActive ? C.gold : (item.iconColor || '#8E8E93')}
                        accessible={false}
                    />
                </View>
                <Text style={[styles.menuItemText, isActive && styles.menuItemTextActive]} accessible={false}>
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
                            accessibilityLabel={`Foto de perfil de ${driverAccount.firstName} ${driverAccount.lastName}`}
                        >
                            <View style={styles.avatar} accessible={false}>
                                {photoUrl && !imgError ? (
                                    <Image source={{ uri: photoUrl }} style={styles.avatarImage} resizeMode="cover" onError={() => setImgError(true)} />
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
                                {driverAccount.firstName} {driverAccount.lastName}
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
                                                name={s <= Math.floor(Number(stats.rating)) ? "star" : (s - 0.5 <= Number(stats.rating) ? "star-half" : "star-outline")}
                                                size={12}
                                                color={statsError ? '#C7C7CC' : C.gold}
                                                style={{ marginRight: 2 }}
                                            />
                                        ))}
                                    </View>
                                </View>
                                <Text style={styles.largeRating}>{statsError ? '--' : stats.rating}</Text>
                            </View>
                            
                            {statsError
                                ? <Text style={[styles.experienceSubtext, { color: '#EF4444' }]}>Error al cargar historial</Text>
                                : <Text style={styles.experienceSubtext}>Basado en {stats.ratedTrips} viajes calificados</Text>
                            }
                            
                            <View style={styles.experienceStats}>
                                <View style={styles.statColumn}>
                                    <Text style={styles.statNumber}>{stats.completed}</Text>
                                    <Text style={styles.statLabel}>finalizados</Text>
                                </View>
                                <View style={styles.statDivider} />
                                <View style={styles.statColumn}>
                                    <Text style={styles.statNumber}>{stats.totalHistory}</Text>
                                    <Text style={styles.statLabel}>en historial</Text>
                                </View>
                            </View>
                        </View>
                    </View>

                    <View style={styles.menuContent}>
                        <View style={styles.section}>
                            {navItems.map(renderItem)}
                        </View>

                        <View style={styles.sectionDivider}>
                            <Text style={styles.sectionTitle}>CONDUCTOR</Text>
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
                                        color={dndActive ? C.gold : '#8E8E93'}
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
                                        color={acceptAllTypes ? '#FF9500' : '#8E8E93'}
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

                        <View style={styles.sectionDivider}>
                            <Text style={styles.sectionTitle}>SOPORTE</Text>
                        </View>
                        <View style={styles.section}>
                            {supportItems.map(renderItem)}
                        </View>

                        <View style={{ flex: 1 }} />

                        <View style={styles.footer}>
                            <TouchableOpacity
                                style={styles.signOutButton}
                                onPress={onSignOut}
                                activeOpacity={0.7}
                                accessibilityRole="button"
                                accessibilityLabel="Cerrar sesión"
                                accessibilityHint="Cierra tu sesión actual y regresa a la pantalla de inicio de sesión"
                            >
                                <Icon name="log-out-outline" size={20} color={C.error} accessible={false} />
                                <Text style={styles.signOutText} accessible={false}>Cerrar sesión</Text>
                            </TouchableOpacity>
                            <Text style={styles.versionText}>v{require('../../package.json').version} · GoDeluxe Driver</Text>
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
    drawerHeader: {
        backgroundColor: '#1C1C1E',
        paddingBottom: 20,
        paddingHorizontal: 20,
    },
    avatarContainer: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        marginBottom: 16,
    },
    avatar: {
        width: 60,
        height: 60,
        borderRadius: 30,
        backgroundColor: '#2C2C2E',
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 2,
        borderColor: 'rgba(255,255,255,0.1)',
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
        marginBottom: 24,
        marginTop: 4,
    },
    drawerName: {
        color: '#FFFFFF',
        fontSize: 18,
        fontWeight: '700',
        marginBottom: 4,
    },
    drawerEmail: {
        color: '#8E8E93',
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
        shadowOpacity: 0.3,
        shadowRadius: 4,
        elevation: 4,
    },
    premiumTierText: {
        fontSize: 10,
        fontWeight: '800',
        letterSpacing: 0.5,
    },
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
        paddingTop: 10,
    },
    section: {
        paddingHorizontal: 8,
    },
    sectionDivider: {
        paddingHorizontal: 24,
        paddingTop: 20,
        paddingBottom: 8,
    },
    sectionTitle: {
        color: '#8E8E93',
        fontSize: 10,
        fontWeight: '700',
        letterSpacing: 1,
    },
    menuItem: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingVertical: 12,
        borderRadius: 12,
        marginVertical: 1,
    },
    menuItemActive: {
        backgroundColor: 'rgba(212, 175, 55, 0.08)',
    },
    activeBar: {
        position: 'absolute',
        left: 0,
        top: 12,
        bottom: 12,
        width: 3,
        borderTopRightRadius: 4,
        borderBottomRightRadius: 4,
        backgroundColor: C.gold,
    },
    menuItemIcon: {
        width: 36,
        height: 36,
        borderRadius: 10,
        backgroundColor: '#F2F2F7',
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: 12,
    },
    menuItemIconActive: {
        backgroundColor: 'transparent',
    },
    menuItemText: {
        flex: 1,
        color: '#1C1C1E',
        fontSize: 15,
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
        paddingVertical: 3,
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
        backgroundColor: 'rgba(255, 149, 0, 0.1)',
    },
    menuItemSubtext: {
        color: '#8E8E93',
        fontSize: 11,
        marginTop: 1,
    },
    testPillActive: {
        backgroundColor: '#FF9500',
    },
    footer: {
        padding: 24,
        borderTopWidth: 1,
        borderTopColor: '#F2F2F7',
    },
    signOutButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 12,
        marginBottom: 16,
        paddingVertical: 12,
        paddingHorizontal: 16,
        backgroundColor: 'rgba(255, 59, 48, 0.08)',
        borderRadius: 14,
        borderWidth: 1,
        borderColor: 'rgba(255, 59, 48, 0.2)',
    },
    signOutText: {
        color: C.error,
        fontSize: 15,
        fontWeight: '700',
    },
    versionText: {
        color: '#C7C7CC',
        fontSize: 11,
        textAlign: 'center',
    },
});

export default DrawerMenu;
