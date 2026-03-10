import React from 'react';
import { View, Text, StyleSheet, SafeAreaView, TouchableOpacity, Image } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';

interface Props {
    onRefresh: () => void;
    onSignOut: () => void;
}

export function PendingVerificationScreen({ onRefresh, onSignOut }: Props) {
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

                <TouchableOpacity style={styles.refreshBtn} onPress={onRefresh}>
                    <Text style={styles.refreshBtnText}>Actualizar estado</Text>
                </TouchableOpacity>
            </View>

            <TouchableOpacity style={styles.signOutBtn} onPress={onSignOut}>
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
        marginBottom: 40,
    },
    refreshBtn: {
        backgroundColor: '#F5C518',
        paddingVertical: 14,
        paddingHorizontal: 32,
        borderRadius: 12,
        width: '100%',
        alignItems: 'center',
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
