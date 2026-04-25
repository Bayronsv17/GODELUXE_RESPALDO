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
import { getDriverTripHistory, getDriverDetail } from '../services/goDeluxeApiService';

import { L } from '../theme/layout';

const DRAWER_WIDTH = L.sidebar.width;
const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = L.window;

interface MenuItem {
    id: string;
    icon: string;
    label: string;
    onPress: () => void;
    danger?: boolean;
    badge?: number;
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
}

const getTierLabel = (tier?: DriverAccount['vehicleTier']) => {
    if (tier === 'DELUXE') return 'DELUXE';
    if (tier === 'DELUXE_BLACK') return 'BLACK';
    if (tier === 'DELUXE_SUV') return 'SUV';
    return tier ?? '';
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
}: Props) {
    const insets = useSafeAreaInsets();
    const [dndActive, setDndActive] = useState(isDrivingMode());
    const [stats, setStats] = useState({ rating: '5.0', completed: 0, ratedTrips: 0, totalHistory: 0 });

    useEffect(() => {
        setDndActive(isDrivingMode());
        if (visible && driverAccount?.userId) {
            void fetchMenuStats();
        }
    }, [visible, driverAccount?.userId]);

    const fetchMenuStats = async () => {
        try {
            const detail = await getDriverDetail(driverAccount.userId!);
            const rating = detail?.rating ? Number(detail.rating).toFixed(1) : '5.0';
            
            const history = await getDriverTripHistory(driverAccount.userId!);
            const completedCount = history.trips?.filter(t => t.status === 'completed').length || 0;
            const totalHistory = history.trips?.length || 0;

            setStats({
                rating,
                completed: completedCount,
                totalHistory: totalHistory,
                ratedTrips: Math.floor(completedCount * 0.8), // Placeholder logic for "viajes calificados" since ratings logic might differ
            });
        } catch (e) {
            console.warn('[DrawerMenu] Error fetching stats:', e);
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
            id: 'earnings',
            icon: 'cash-outline',
            label: 'Ganancias',
            onPress: () => { onClose(); setTimeout(onNavigateEarnings, 220); },
        },
        {
            id: 'analytics',
            icon: 'stats-chart-outline',
            label: 'Analítica',
            onPress: () => { onClose(); setTimeout(onNavigateAnalytics, 220); },
        },
        {
            id: 'account',
            icon: 'person-outline',
            label: 'Mi Perfil',
            onPress: () => { onClose(); setTimeout(onNavigateAccount, 220); },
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
                <View style={[styles.menuItemIcon, isActive && styles.menuItemIconActive]} accessible={false}>
                    <Icon
                        name={item.icon}
                        size={20}
                        color={isActive ? C.gold : '#8E8E93'}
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
                                {driverAccount.documents?.profilePhotoUri ? (
                                    <Image source={{ uri: driverAccount.documents.profilePhotoUri }} style={styles.avatarImage} resizeMode="cover" />
                                ) : (
                                    <Text style={styles.avatarText}>{getInitials(driverAccount)}</Text>
                                )}
                            </View>
                            <View style={styles.tierOverlay} accessible={false}>
                                <Text style={styles.tierOverlayText}>{getTierLabel(driverAccount.vehicleTier)}</Text>
                            </View>
                        </View>
                        
                        <View style={styles.headerInfoVertical}>
                            <Text style={styles.drawerName} numberOfLines={1}>
                                {driverAccount.firstName} {driverAccount.lastName}
                            </Text>
                            <Text style={styles.drawerEmail} numberOfLines={1}>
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
                                                color={C.gold}
                                                style={{ marginRight: 2 }}
                                            />
                                        ))}
                                    </View>
                                </View>
                                <Text style={styles.largeRating}>{stats.rating}</Text>
                            </View>
                            
                            <Text style={styles.experienceSubtext}>Basado en {stats.ratedTrips} viajes calificados</Text>
                            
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
                                accessibilityHint={dndActive ? 'Activado. Toca para desactivar las notificaciones silenciosas' : 'Desactivado. Toca para silenciar las notificaciones mientras manejas'}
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
        paddingBottom: 24,
        paddingHorizontal: 16,
    },
    avatarContainer: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        marginBottom: 16,
    },
    avatar: {
        width: 72,
        height: 72,
        borderRadius: 36,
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
        marginBottom: 20,
    },
    drawerName: {
        color: '#FFFFFF',
        fontSize: 22,
        fontWeight: '700',
        marginBottom: 2,
    },
    drawerEmail: {
        color: '#8E8E93',
        fontSize: 14,
    },
    tierOverlay: {
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 6,
        backgroundColor: 'rgba(255,255,255,0.1)',
        marginTop: 4,
    },
    tierOverlayText: {
        color: C.gold,
        fontSize: 10,
        fontWeight: '800',
        letterSpacing: 0.5,
    },
    experienceCard: {
        backgroundColor: '#FFFFFF',
        borderRadius: 16,
        padding: 16,
        shadowColor: '#000',
        shadowOpacity: 0.2,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 4 },
        elevation: 10,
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
        fontSize: 12,
        marginTop: 8,
        marginBottom: 16,
    },
    experienceStats: {
        flexDirection: 'row',
        alignItems: 'center',
        borderTopWidth: 1,
        borderTopColor: '#F2F2F7',
        paddingTop: 16,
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
        backgroundColor: '#34C759',
    },
    dndPillText: {
        color: '#8E8E93',
        fontSize: 10,
        fontWeight: '800',
    },
    dndPillTextActive: {
        color: '#FFFFFF',
    },
    footer: {
        padding: 24,
        borderTopWidth: 1,
        borderTopColor: '#F2F2F7',
    },
    signOutButton: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        marginBottom: 16,
    },
    signOutText: {
        color: C.error,
        fontSize: 15,
        fontWeight: '600',
    },
    versionText: {
        color: '#C7C7CC',
        fontSize: 11,
        textAlign: 'center',
    },
});

export default DrawerMenu;
