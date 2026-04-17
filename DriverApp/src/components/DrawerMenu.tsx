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
    onClose: () => void;
    onNavigateHome: () => void;
    onNavigateInbox: () => void;
    onNavigateAccount: () => void;
    onNavigateEarnings: () => void;
    onNavigateAnalytics: () => void;
    onSignOut: () => void;
}

const getTierLabel = (tier?: DriverAccount['vehicleTier']) => {
    if (tier === 'DELUXE') return 'GODELUX';
    if (tier === 'DELUXE_BLACK') return 'GODELUX BLACK';
    if (tier === 'DELUXE_SUV') return 'GODELUX SUV';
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
    onClose,
    onNavigateHome,
    onNavigateInbox,
    onNavigateAccount,
    onNavigateEarnings,
    onNavigateAnalytics,
    onSignOut,
}: Props) {
    const insets = useSafeAreaInsets();

    // ── Estado DND ─────────────────────────────────────────────────────────────
    const [dndActive, setDndActive] = useState(isDrivingMode());

    useEffect(() => {
        // Sincronizar con el flag en memoria cada vez que el drawer se abre
        setDndActive(isDrivingMode());
    }, [visible]);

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
        {
            id: 'vehicle',
            icon: 'car-outline',
            label: 'Mi vehículo',
            // Redirige al perfil donde está la info del vehículo
            onPress: () => { onClose(); setTimeout(onNavigateAccount, 220); },
        },
        {
            id: 'docs',
            icon: 'document-text-outline',
            label: 'Mis documentos',
            // Redirige al perfil donde está el estado de documentos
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
                Linking.openURL('https://wa.me/5215500000000?text=Hola%2C%20necesito%20ayuda%20con%20GoDeluxe').catch(() => {
                    Alert.alert('Soporte', 'Comunícate a soporte@godeluxe.mx');
                });
            },
        },
        {
            id: 'report',
            icon: 'alert-circle-outline',
            label: 'Reportar un problema',
            onPress: () => {
                onClose();
                Linking.openURL('mailto:soporte@godeluxe.mx?subject=Reporte%20de%20problema%20GoDeluxe%20Driver').catch(() => {
                    Alert.alert('Soporte', 'Envía un correo a soporte@godeluxe.mx');
                });
            },
        },
    ];

    const renderItem = (item: MenuItem) => (
        <TouchableOpacity
            key={item.id}
            style={styles.menuItem}
            onPress={item.onPress}
            activeOpacity={0.7}
        >
            <View style={[styles.menuItemIcon, item.danger && styles.menuItemIconDanger]}>
                <Icon
                    name={item.icon}
                    size={20}
                    color={item.danger ? '#FF3B30' : '#8E8E93'}
                />
            </View>
            <Text style={[styles.menuItemText, item.danger && styles.menuItemTextDanger]}>
                {item.label}
            </Text>
            {item.badge != null && item.badge > 0 && (
                <View style={styles.menuBadge}>
                    <Text style={styles.menuBadgeText}>{item.badge}</Text>
                </View>
            )}
        </TouchableOpacity>
    );

    return (
        <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
            {/* Backdrop */}
            <Animated.View style={[styles.backdrop, { opacity: backdropOpacity }]}>
                <TouchableOpacity style={StyleSheet.absoluteFill} onPress={onClose} activeOpacity={1} />
            </Animated.View>

            {/* Drawer */}
            <Animated.View style={[
                styles.drawer, 
                { 
                    transform: [{ translateX }],
                }
            ]}>
                <ScrollView showsVerticalScrollIndicator={false} bounces={false} contentContainerStyle={{ flexGrow: 1 }}>
                    {/* Header del conductor */}
                    <View style={styles.drawerHeader}>
                        <View style={[styles.avatar, { overflow: 'hidden' }]}>
                            {driverAccount.documents?.profilePhotoUri ? (
                                <Image source={{ uri: driverAccount.documents.profilePhotoUri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
                            ) : (
                                <Text style={styles.avatarText}>{getInitials(driverAccount)}</Text>
                            )}
                        </View>
                        <Text style={styles.drawerName} numberOfLines={1}>
                            {driverAccount.firstName} {driverAccount.lastName}
                        </Text>
                        <View style={styles.tierBadge}>
                            <Icon name="star" size={10} color="#1C1C1E" />
                            <Text style={styles.tierBadgeText}>{getTierLabel(driverAccount.vehicleTier)}</Text>
                        </View>
                        <Text style={styles.drawerPhone} numberOfLines={1}>
                            {driverAccount.phone}
                        </Text>
                    </View>

                    {/* Sección: Navegación */}
                    <View style={styles.section}>
                        {navItems.map(renderItem)}
                    </View>

                    <View style={styles.divider} />

                    {/* Sección: Conductor */}
                    <View style={styles.sectionHeader}>
                        <Text style={styles.sectionTitle}>Conductor</Text>
                    </View>
                    <View style={styles.section}>
                        {driverItems.map(renderItem)}
                        {/* ── Toggle: Modo No Molestar ── */}
                        <TouchableOpacity
                            style={styles.menuItem}
                            onPress={toggleDnd}
                            activeOpacity={0.7}
                        >
                            <View style={[styles.menuItemIcon, dndActive && styles.menuItemIconDndActive]}>
                                <Icon
                                    name={dndActive ? 'notifications-off-outline' : 'notifications-outline'}
                                    size={20}
                                    color={dndActive ? C.textPrimary : C.textMuted}
                                />
                            </View>
                            <View style={{ flex: 1 }}>
                                <Text style={styles.menuItemText}>Modo No Molestar</Text>
                                <Text style={styles.menuItemSubtext}>
                                    {dndActive ? 'Activo — notificaciones suprimidas' : 'Inactivo — notificaciones normales'}
                                </Text>
                            </View>
                            {/* Pill visual */}
                            <View style={[styles.dndPill, dndActive && styles.dndPillActive]}>
                                <Text style={[styles.dndPillText, dndActive && styles.dndPillTextActive]}>
                                    {dndActive ? 'ON' : 'OFF'}
                                </Text>
                            </View>
                        </TouchableOpacity>
                    </View>

                    <View style={styles.divider} />

                    {/* Sección: Soporte */}
                    <View style={styles.sectionHeader}>
                        <Text style={styles.sectionTitle}>Soporte</Text>
                    </View>
                    <View style={styles.section}>
                        {supportItems.map(renderItem)}
                    </View>

                    <View style={styles.divider} />

                    {/* Cerrar sesión */}
                    <View style={styles.section}>
                        <TouchableOpacity
                            style={styles.menuItem}
                            onPress={onSignOut}
                            activeOpacity={0.7}
                        >
                            <View style={[styles.menuItemIcon, styles.menuItemIconDanger]}>
                                <Icon name="log-out-outline" size={20} color={C.error} />
                            </View>
                            <Text style={[styles.menuItemText, styles.menuItemTextDanger]}>
                                Cerrar sesión
                            </Text>
                        </TouchableOpacity>
                    </View>

                    {/* Versión */}
                    <View style={styles.versionWrap}>
                        <Text style={styles.versionText}>goDeluxe Driver · v{(() => { try { return require('../../package.json').version; } catch { return '1.0'; } })()}</Text>
                    </View>
                </ScrollView>
            </Animated.View>
        </View>
    );
}

const styles = StyleSheet.create({
    backdrop: {
        ...StyleSheet.absoluteFillObject,
        backgroundColor: 'rgba(0,0,0,0.4)',
    },
    drawer: {
        position: 'absolute',
        top: 0,
        left: 0,
        bottom: 0,
        width: DRAWER_WIDTH,
        backgroundColor: '#FFFFFF',
        zIndex: L.layer.sidebar,
        // Sombra iOS
        shadowColor: '#000',
        shadowOffset: { width: 4, height: 0 },
        shadowOpacity: 0.18,
        shadowRadius: 16,
        // Elevation Android
        elevation: 20,
    },
    drawerHeader: {
        backgroundColor: '#1C1C1E', // Match client Header
        paddingTop: 64,
        paddingBottom: 28,
        paddingHorizontal: 24,
    },
    avatar: {
        width: 64,
        height: 64,
        borderRadius: 32,
        backgroundColor: '#FFFFFF',
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 16,
    },
    avatarText: {
        color: '#1C1C1E',
        ...T.h3,
        fontSize: 28,
        fontWeight: '700',
    },
    drawerName: {
        color: '#FFFFFF',
        ...T.h3,
        fontSize: 20,
        fontWeight: '700',
        marginBottom: 4,
    },
    tierBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        backgroundColor: 'rgba(28,28,30,0.08)',
        borderWidth: 1,
        borderColor: 'rgba(28,28,30,0.2)',
        borderRadius: 12,
        paddingHorizontal: 10,
        paddingVertical: 3,
        alignSelf: 'flex-start',
        marginBottom: 6,
    },
    tierBadgeText: {
        color: C.textPrimary,
        fontSize: 10,
        fontWeight: '800',
        letterSpacing: 0.5,
    },
    drawerPhone: {
        color: '#AEAEB2',
        fontSize: 13,
    },
    section: {
        paddingVertical: 6,
        paddingHorizontal: 10,
    },
    sectionHeader: {
        paddingHorizontal: 20,
        paddingTop: 10,
        paddingBottom: 2,
    },
    sectionTitle: {
        color: C.textMuted,
        ...T.label,
        fontSize: 11,
        letterSpacing: 0.8,
        textTransform: 'uppercase',
    },
    menuItem: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 24,
        paddingVertical: 18,
    },
    menuItemIcon: {
        width: 40,
        height: 40,
        borderRadius: 20,
        backgroundColor: '#F2F2F7',
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: 16,
    },
    menuItemIconDanger: {
        backgroundColor: 'rgba(255,59,48,0.10)',
    },
    menuItemText: {
        flex: 1,
        color: '#1C1C1E',
        fontSize: 15,
        fontWeight: '500',
    },
    menuItemSubtext: {
        color: '#636366',
        fontSize: 11,
        fontWeight: '500',
        marginTop: 1,
    },
    menuItemIconDndActive: {
        backgroundColor: 'rgba(28,28,30,0.1)',
    },
    dndPill: {
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: 20,
        backgroundColor: '#F9F9F9',
        borderWidth: 1,
        borderColor: '#E5E5EA',
    },
    dndPillActive: {
        backgroundColor: 'rgba(28,28,30,0.1)',
        borderColor: 'rgba(28,28,30,0.3)',
    },
    dndPillText: {
        color: '#8E8E93',
        fontSize: 11,
        fontWeight: '800',
        letterSpacing: 0.5,
    },
    dndPillTextActive: {
        color: '#1C1C1E',
    },
    menuItemTextDanger: {
        color: '#FF3B30',
    },
    menuBadge: {
        backgroundColor: '#FF3B30',
        borderRadius: 10,
        minWidth: 20,
        height: 20,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 5,
    },
    menuBadgeText: {
        color: '#fff',
        fontSize: 10,
        fontWeight: '800',
    },
    divider: {
        height: 1,
        backgroundColor: '#E5E5EA',
        marginHorizontal: 16,
        marginVertical: 4,
    },
    versionWrap: {
        paddingHorizontal: 20,
        paddingTop: 16,
        paddingBottom: 32,
    },
    versionText: {
        color: '#8E8E93',
        fontSize: 12,
        fontWeight: '500',
    },
});

export default DrawerMenu;
