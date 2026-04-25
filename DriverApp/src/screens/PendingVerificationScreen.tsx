import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, SafeAreaView, TouchableOpacity, ActivityIndicator } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { getDriverDetail } from '../services/goDeluxeApiService';
import { useDriverStore } from '../store/useDriverStore';
import { useAuthStore } from '../store/useAuthStore';

const DRIVER_ACCOUNT_STORAGE_KEY = '@godeluxe_driver_account';

interface Props {
    onRefresh: () => void;
    onSignOut: () => void;
}

export function PendingVerificationScreen({ onRefresh, onSignOut }: Props) {
    const { authUser } = useAuthStore();
    const { driverAccount, setDriverAccount } = useDriverStore();
    const [checking, setChecking] = useState(false);
    const [lastChecked, setLastChecked] = useState<string | null>(null);

    /**
     * Consulta el backend REST para ver si el conductor fue aprobado.
     * El backend retorna el conductor con su status actual.
     * Si status existe y no es OFFLINE → el admin ya actualizó el perfil → conductor aprobado.
     * 
     * NOTA: Hasta que el backend tenga un campo "approved" explícito,
     * interpretamos que cualquier conductor que existe en el backend
     * y no estaba antes en estado APPROVED, puede ser aprobado manualmente
     * via PATCH /drivers/{driverId}/status con status: "APPROVED".
     */
    const checkApprovalStatus = useCallback(async (manual = false) => {
        if (!authUser?.userId || !driverAccount) return;
        if (manual) setChecking(true);
        try {
            // Buscamos si el ID de este conductor ya aparece en la bóveda de "Aprobados"
            const url = `https://nzx17tqoaf.execute-api.us-east-2.amazonaws.com/drivers?status=APPROVED`;
            const response = await fetch(url);
            
            if (response.ok) {
                const data = await response.json();
                const approvedDrivers = data.drivers || [];
                const isApproved = approvedDrivers.some((d: any) => d.driver_id === authUser.userId);

                if (isApproved && driverAccount.status !== 'APPROVED') {
                    const updatedAccount = { ...driverAccount, status: 'APPROVED' as const };
                    setDriverAccount(updatedAccount);
                    // Persistir el nuevo estado para que sobreviva reinicios
                    await AsyncStorage.setItem(
                        `${DRIVER_ACCOUNT_STORAGE_KEY}:${authUser.userId}`,
                        JSON.stringify(updatedAccount),
                    ).catch(() => {});
                    console.log('[PendingVerification] ¡Conductor APROBADO! Activando shell...');
                }
            }
            setLastChecked(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
        } catch (err) {
            console.warn('[PendingVerification] Error al verificar estado REST:', err);
        } finally {
            if (manual) setChecking(false);
        }
    }, [authUser?.userId, driverAccount, setDriverAccount]);

    // Comprobación inicial (ahorro estricto de costos, sin polling ni AppState)
    useEffect(() => {
        // Primera comprobación al montar
        void checkApprovalStatus();
    }, [checkApprovalStatus]);

    const handleManualRefresh = () => {
        void checkApprovalStatus(true);
        onRefresh();
    };

    return (
        <SafeAreaView style={styles.container}>
            <View style={styles.content}>
                <View style={styles.iconWrap}>
                    <Icon name="clock-time-three-outline" size={64} color="#1C1C1E" />
                </View>
                <Text style={styles.title}>Validando Documentos</Text>
                <Text style={styles.message}>
                    Hemos recibido toda tu información exitosamente. Nuestro equipo administrativo está verificando tus documentos. Te notificaremos cuando tu cuenta esté aprobada para comenzar a conducir con GODELUX.
                </Text>

                <View style={styles.pollInfo}>
                    <Icon name="refresh" size={13} color="#6B6B6B" />
                    <Text style={styles.pollInfoText}>
                        {lastChecked
                            ? `Verificado a las ${lastChecked} · Actualización manual`
                            : 'Verificando estado...'}
                    </Text>
                </View>

                <TouchableOpacity
                    style={[styles.refreshBtn, checking && styles.refreshBtnDisabled]}
                    onPress={handleManualRefresh}
                    disabled={checking}
                    accessibilityRole="button"
                    accessibilityLabel="Verificar estado de aprobación"
                    accessibilityState={{ busy: checking }}
                >
                    {checking ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                        <Text style={styles.refreshBtnText}>Verificar estado ahora</Text>
                    )}
                </TouchableOpacity>
            </View>

            <TouchableOpacity
                style={styles.signOutBtn}
                onPress={onSignOut}
                accessibilityRole="button"
                accessibilityLabel="Cerrar sesión"
            >
                <Text style={styles.signOutBtnText}>Cerrar sesión</Text>
            </TouchableOpacity>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: '#FFFFFF',
        justifyContent: 'space-between',
        padding: 24,
    },
    content: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    iconWrap: {
        width: 120,
        height: 120,
        borderRadius: 60,
        backgroundColor: 'rgba(28, 28, 30, 0.05)',
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 32,
        borderWidth: 1,
        borderColor: 'rgba(28, 28, 30, 0.1)',
    },
    title: {
        color: '#1C1C1E',
        fontSize: 28,
        fontWeight: '700',
        marginBottom: 16,
        textAlign: 'center',
    },
    message: {
        color: '#636366',
        fontSize: 16,
        textAlign: 'center',
        lineHeight: 24,
        marginBottom: 24,
    },
    pollInfo: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        marginBottom: 24,
    },
    pollInfoText: {
        color: '#8E8E93',
        fontSize: 12,
    },
    refreshBtn: {
        backgroundColor: '#1C1C1E',
        paddingVertical: 14,
        paddingHorizontal: 32,
        borderRadius: 12,
        width: '100%',
        alignItems: 'center',
        minHeight: 50,
        justifyContent: 'center',
    },
    refreshBtnDisabled: {
        opacity: 0.6,
    },
    refreshBtnText: {
        color: '#FFFFFF',
        fontSize: 16,
        fontWeight: '700',
    },
    signOutBtn: {
        paddingVertical: 16,
        alignItems: 'center',
    },
    signOutBtnText: {
        color: '#ef4444',
        fontSize: 15,
        fontWeight: '600',
    },
});
