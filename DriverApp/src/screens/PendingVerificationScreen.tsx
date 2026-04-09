import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, SafeAreaView, TouchableOpacity, ActivityIndicator } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { client } from '../services/amplifyConfig';
import { useDriverStore } from '../store/useDriverStore';
import { useAuthStore } from '../store/useAuthStore';

const POLL_INTERVAL_MS = 30_000; // cada 30 segundos

interface Props {
    onRefresh: () => void;
    onSignOut: () => void;
}

export function PendingVerificationScreen({ onRefresh, onSignOut }: Props) {
    const { authUser } = useAuthStore();
    const { driverAccount, setDriverAccount } = useDriverStore();
    const [checking, setChecking] = useState(false);
    const [lastChecked, setLastChecked] = useState<string | null>(null);
    const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

    /**
     * Consulta AppSync para ver si el provider fue aprobado.
     * Si status === 'APPROVED' → actualiza el store → App.tsx reacciona y muestra el shell principal.
     */
    const checkApprovalStatus = useCallback(async (manual = false) => {
        if (!authUser?.userId || !driverAccount) return;
        if (manual) setChecking(true);
        try {
            const { data }: any = await (client as any).models.Provider.get({ id: authUser.userId });
            if (data?.status && data.status !== driverAccount.status) {
                // Estado cambió — actualizar el store local
                setDriverAccount({ ...driverAccount, status: data.status });
            }
            setLastChecked(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
        } catch (err) {
            console.warn('[PendingVerification] Error al verificar estado:', err);
        } finally {
            if (manual) setChecking(false);
        }
    }, [authUser?.userId, driverAccount, setDriverAccount]);

    // Polling automático cada 30 segundos
    useEffect(() => {
        // Primera comprobación al montar
        void checkApprovalStatus();

        intervalRef.current = setInterval(() => {
            void checkApprovalStatus();
        }, POLL_INTERVAL_MS);

        return () => {
            if (intervalRef.current) clearInterval(intervalRef.current);
        };
    }, [checkApprovalStatus]);

    const handleManualRefresh = () => {
        void checkApprovalStatus(true);
        // También llamar al onRefresh del padre para cualquier lógica adicional
        onRefresh();
    };

    return (
        <SafeAreaView style={styles.container}>
            <View style={styles.content}>
                <View style={styles.iconWrap}>
                    <Icon name="clock-time-three-outline" size={64} color="#F5C518" />
                </View>
                <Text style={styles.title}>Validando Documentos</Text>
                <Text style={styles.message}>
                    Hemos recibido toda tu información exitosamente. Nuestro equipo administrativo está verificando tus documentos. Te notificaremos cuando tu cuenta esté aprobada para comenzar a conducir con GODELUX.
                </Text>

                <View style={styles.pollInfo}>
                    <Icon name="refresh" size={13} color="#6B6B6B" />
                    <Text style={styles.pollInfoText}>
                        {lastChecked
                            ? `Verificado a las ${lastChecked} · Revisión automática cada 30s`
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
                        <ActivityIndicator size="small" color="#000000" />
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
        backgroundColor: '#000000',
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
        backgroundColor: 'rgba(245, 197, 24, 0.1)',
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 32,
        borderWidth: 1,
        borderColor: 'rgba(245, 197, 24, 0.3)',
    },
    title: {
        color: '#FFFFFF',
        fontSize: 28,
        fontWeight: '700',
        marginBottom: 16,
        textAlign: 'center',
    },
    message: {
        color: '#A0A0A0',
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
        color: '#6B6B6B',
        fontSize: 12,
    },
    refreshBtn: {
        backgroundColor: '#F5C518',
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
        color: '#000000',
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
