import React, { useCallback, useEffect, useState } from 'react';
import { 
    View, 
    Text, 
    StyleSheet, 
    SafeAreaView, 
    TouchableOpacity, 
    ActivityIndicator,
    Animated,
    Easing
} from 'react-native';
import { saveSecureData } from '../utils/secureStorage';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { fetchProviderStatus, fetchFullProviderAccount } from '../services/providerOnboardingService';
import { useDriverStore } from '../store/useDriverStore';
import { useAuthStore } from '../store/useAuthStore';
import { useTranslation } from 'react-i18next';

const DRIVER_ACCOUNT_STORAGE_KEY = '@godeluxe_driver_account';

interface Props {
    onRefresh: () => void;
    onSignOut: () => void;
}

export function PendingVerificationScreen({ onRefresh, onSignOut }: Props) {
    const { t } = useTranslation();
    const { authUser } = useAuthStore();
    const { driverAccount, setDriverAccount } = useDriverStore();
    const [checking, setChecking] = useState(false);
    
    // Animación de pulso para el icono
    const pulseAnim = React.useRef(new Animated.Value(1)).current;

    useEffect(() => {
        Animated.loop(
            Animated.sequence([
                Animated.timing(pulseAnim, {
                    toValue: 1.1,
                    duration: 1500,
                    easing: Easing.inOut(Easing.ease),
                    useNativeDriver: false,
                }),
                Animated.timing(pulseAnim, {
                    toValue: 1,
                    duration: 1500,
                    easing: Easing.inOut(Easing.ease),
                    useNativeDriver: false,
                }),
            ])
        ).start();
    }, [pulseAnim]);

    const checkApprovalStatus = useCallback(async (manual = false) => {
        if (!authUser?.userId || !driverAccount) return;
        if (manual) setChecking(true);
        try {
            // Consultar el status del Provider en AppSync (godeluxe-dev)
            const status = await fetchProviderStatus(authUser.userId);

            if (status && status !== driverAccount.status) {
                void 0;
                
                // Descargar TODO el perfil, no solo el status
                const fullAccount = await fetchFullProviderAccount(authUser.userId, authUser.email);
                
                if (fullAccount) {
                    setDriverAccount(fullAccount);
                    await saveSecureData(
                        `${DRIVER_ACCOUNT_STORAGE_KEY}:${authUser.userId}`,
                        JSON.stringify(fullAccount)
                    );
                }
            }
        } catch (err) {
            void 0;
        } finally {
            if (manual) setChecking(false);
        }
    }, [authUser?.userId, driverAccount, setDriverAccount]);

    useEffect(() => {
        void checkApprovalStatus();
    }, [checkApprovalStatus]);

    const handleManualRefresh = () => {
        void checkApprovalStatus(true);
        onRefresh();
    };

    return (
        <SafeAreaView style={styles.container}>
            <View style={styles.content}>
                <View style={styles.card}>
                    <Animated.View style={[styles.iconWrap, { transform: [{ scale: pulseAnim }] }]}>
                        <Icon name="shield-search" size={70} color="#1C1C1E" />
                    </Animated.View>
                    
                    <Text style={styles.title}>{t('pending.title', 'Validating documents')}</Text>
                    <Text style={styles.message}>
                        {t('pending.message', 'We received your information. Our team is reviewing your documents to protect GO DELUXE quality.')}
                    </Text>
                    
                    <View style={styles.divider} />
                    
                    <Text style={styles.subMessage}>
                        {t('pending.subMessage', 'We will notify you as soon as your account is approved so you can start earning.')}
                    </Text>
                </View>

                <TouchableOpacity
                    style={[styles.refreshBtn, checking && styles.refreshBtnDisabled]}
                    onPress={handleManualRefresh}
                    disabled={checking}
                >
                    {checking ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                        <>
                            <Icon name="refresh" size={20} color="#FFF" style={{ marginRight: 8 }} />
                            <Text style={styles.refreshBtnText}>{t('pending.refresh', 'Check status now')}</Text>
                        </>
                    )}
                </TouchableOpacity>
            </View>

            <TouchableOpacity style={styles.signOutBtn} onPress={onSignOut}>
                <Text style={styles.signOutBtnText}>{t('pending.signOut', 'Sign out')}</Text>
            </TouchableOpacity>

        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: '#F8F9FB', // Fondo suave
        padding: 24,
    },
    content: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
    },
    card: {
        backgroundColor: '#FFFFFF',
        borderRadius: 24,
        padding: 32,
        alignItems: 'center',
        width: '100%',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 10 },
        shadowOpacity: 0.05,
        shadowRadius: 20,
        elevation: 5,
        marginBottom: 32,
    },
    iconWrap: {
        width: 130,
        height: 130,
        borderRadius: 65,
        backgroundColor: '#F0F2F5',
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 24,
    },
    title: {
        color: '#1C1C1E',
        fontSize: 24,
        fontWeight: '800',
        marginBottom: 12,
        textAlign: 'center',
    },
    message: {
        color: '#636366',
        fontSize: 15,
        textAlign: 'center',
        lineHeight: 22,
        marginBottom: 20,
    },
    divider: {
        width: '40%',
        height: 1,
        backgroundColor: '#E5E5EA',
        marginBottom: 20,
    },
    subMessage: {
        color: '#8E8E93',
        fontSize: 13,
        textAlign: 'center',
        lineHeight: 18,
        fontStyle: 'italic',
    },
    refreshBtn: {
        backgroundColor: '#1C1C1E',
        flexDirection: 'row',
        height: 56,
        borderRadius: 16,
        width: '100%',
        alignItems: 'center',
        justifyContent: 'center',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.1,
        shadowRadius: 8,
        elevation: 3,
    },
    refreshBtnDisabled: {
        opacity: 0.7,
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
        color: '#FF3B30',
        fontSize: 15,
        fontWeight: '600',
    },
});
