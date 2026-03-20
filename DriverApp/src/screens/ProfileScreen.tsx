import React, { useState } from 'react';
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    ScrollView,
    Image,
    Alert,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { DriverAccount } from '../types';

import { useDriverStore } from '../store/useDriverStore';

interface Props {
    onBack: () => void;
}

const TIER_LABELS: Record<string, string> = {
    DELUXE: 'Deluxe',
    DELUXE_BLACK: 'Deluxe Black',
    DELUXE_SUV: 'Deluxe SUV',
};

export default function ProfileScreen({ onBack }: Props) {
    const { driverAccount: user } = useDriverStore();
    if (!user) return null; // Safety check

    const fullName = `${user.firstName} ${user.lastName}`;


    const infoRows = [
        { icon: 'phone', label: 'Teléfono', value: user.phone },
        { icon: 'city', label: 'Ciudad', value: user.city },
        { icon: 'card-account-details', label: 'CURP', value: user.curp },
    ];

    const vehicleRows = [
        { icon: 'car', label: 'Modelo', value: user.vehicleModel },
        { icon: 'card-text', label: 'Placa', value: user.vehiclePlate },
        { icon: 'shield-star', label: 'Categoría', value: TIER_LABELS[user.vehicleTier] ?? user.vehicleTier },
    ];

    const docRows = [
        { icon: 'card-account-details', label: 'Licencia de conducir', uri: user.documents?.licensePhotoUri },
        { icon: 'file-document', label: 'Tarjeta de circulación', uri: user.documents?.circulationCardPhotoUri },
        { icon: 'account-circle', label: 'Foto de perfil', uri: user.documents?.profilePhotoUri },
    ];

    return (
        <View style={styles.container}>
            {/* Header */}
            <View style={styles.header}>
                <TouchableOpacity onPress={onBack} style={styles.backBtn}>
                    <Icon name="arrow-left" size={22} color="#FFFFFF" />
                </TouchableOpacity>
                <Text style={styles.headerTitle}>Mi Perfil</Text>
                <View style={{ width: 36 }} />
            </View>

            <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>

                {/* Avatar + name */}
                <View style={styles.avatarSection}>
                    <View style={styles.avatarCircle}>
                        {user.documents?.profilePhotoUri ? (
                            <Image source={{ uri: user.documents.profilePhotoUri }} style={styles.avatarImg} />
                        ) : (
                            <Icon name="account" size={44} color="#F5C518" />
                        )}
                    </View>
                    <Text style={styles.fullName}>{fullName}</Text>
                    <View style={styles.statusBadge}>
                        <View style={styles.statusDot} />
                        <Text style={styles.statusText}>
                            {user.status === 'APPROVED' ? 'Verificado' : 'Pendiente'}
                        </Text>
                    </View>
                </View>

                {/* Earnings multiplier */}
                <View style={styles.multiplierCard}>
                    <Icon name="trending-up" size={20} color="#F5C518" />
                    <View style={{ flex: 1 }}>
                        <Text style={styles.multiplierLabel}>Multiplicador de ganancias</Text>
                        <Text style={styles.multiplierValue}>×{user.earningsMultiplier?.toFixed(2) ?? '1.00'}</Text>
                    </View>
                </View>

                {/* Personal info */}
                <Text style={styles.sectionTitle}>Información personal</Text>
                <View style={styles.card}>
                    {infoRows.map((row, i) => (
                        <View key={row.label} style={[styles.row, i < infoRows.length - 1 && styles.rowDivider]}>
                            <Icon name={row.icon} size={18} color="#F5C518" />
                            <View style={{ flex: 1 }}>
                                <Text style={styles.rowLabel}>{row.label}</Text>
                                <Text style={styles.rowValue}>{row.value || '—'}</Text>
                            </View>
                        </View>
                    ))}
                </View>

                {/* Vehicle info */}
                <Text style={styles.sectionTitle}>Vehículo</Text>
                <View style={styles.card}>
                    {vehicleRows.map((row, i) => (
                        <View key={row.label} style={[styles.row, i < vehicleRows.length - 1 && styles.rowDivider]}>
                            <Icon name={row.icon} size={18} color="#F5C518" />
                            <View style={{ flex: 1 }}>
                                <Text style={styles.rowLabel}>{row.label}</Text>
                                <Text style={styles.rowValue}>{row.value || '—'}</Text>
                            </View>
                        </View>
                    ))}
                </View>

                {/* Documents */}
                <Text style={styles.sectionTitle}>Documentos</Text>
                <View style={styles.card}>
                    {docRows.map((doc, i) => (
                        <View key={doc.label} style={[styles.row, i < docRows.length - 1 && styles.rowDivider]}>
                            <Icon name={doc.icon} size={18} color="#F5C518" />
                            <Text style={styles.rowValue}>{doc.label}</Text>
                            <View style={[styles.docStatus, doc.uri ? styles.docOk : styles.docMissing]}>
                                <Icon name={doc.uri ? 'check' : 'alert'} size={12} color="#fff" />
                                <Text style={styles.docStatusText}>{doc.uri ? 'Subido' : 'Falta'}</Text>
                            </View>
                        </View>
                    ))}
                </View>

                {/* Note */}
                <View style={styles.noteBox}>
                    <Icon name="information-outline" size={15} color="#6B6B6B" />
                    <Text style={styles.noteText}>
                        Para actualizar tus documentos o datos del vehículo, contacta a soporte. Los cambios requieren re-validación.
                    </Text>
                </View>

                <View style={{ height: 32 }} />
            </ScrollView>
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: '#0A0A0A',
    },
    header: {
        backgroundColor: '#111111',
        borderBottomWidth: 1,
        borderBottomColor: '#1E1E1E',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingTop: 52,
        paddingBottom: 16,
        paddingHorizontal: 16,
    },
    backBtn: {
        width: 36,
        height: 36,
        borderRadius: 18,
        backgroundColor: '#1A1A1A',
        alignItems: 'center',
        justifyContent: 'center',
    },
    headerTitle: {
        color: '#FFFFFF',
        fontSize: 18,
        fontWeight: '800',
    },
    scroll: {
        paddingHorizontal: 20,
        paddingTop: 24,
    },
    avatarSection: {
        alignItems: 'center',
        marginBottom: 24,
    },
    avatarCircle: {
        width: 88,
        height: 88,
        borderRadius: 44,
        backgroundColor: 'rgba(245,197,24,0.10)',
        borderWidth: 1,
        borderColor: 'rgba(245,197,24,0.25)',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
        marginBottom: 12,
    },
    avatarImg: {
        width: 88,
        height: 88,
        borderRadius: 44,
    },
    fullName: {
        color: '#FFFFFF',
        fontSize: 22,
        fontWeight: '800',
        marginBottom: 6,
    },
    statusBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        backgroundColor: 'rgba(34,197,94,0.1)',
        paddingHorizontal: 12,
        paddingVertical: 5,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: 'rgba(34,197,94,0.2)',
    },
    statusDot: {
        width: 7,
        height: 7,
        borderRadius: 4,
        backgroundColor: '#22c55e',
    },
    statusText: {
        color: '#22c55e',
        fontSize: 12,
        fontWeight: '700',
    },
    multiplierCard: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 14,
        backgroundColor: 'rgba(245,197,24,0.07)',
        borderWidth: 1,
        borderColor: 'rgba(245,197,24,0.2)',
        borderRadius: 18,
        padding: 16,
        marginBottom: 24,
    },
    multiplierLabel: {
        color: '#6B6B6B',
        fontSize: 12,
    },
    multiplierValue: {
        color: '#F5C518',
        fontSize: 20,
        fontWeight: '900',
    },
    sectionTitle: {
        color: '#6B6B6B',
        fontSize: 11,
        fontWeight: '700',
        textTransform: 'uppercase',
        letterSpacing: 1.2,
        marginBottom: 10,
        marginLeft: 4,
    },
    card: {
        backgroundColor: '#111111',
        borderRadius: 18,
        borderWidth: 1,
        borderColor: '#1E1E1E',
        marginBottom: 20,
        overflow: 'hidden',
    },
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 14,
        paddingHorizontal: 16,
        paddingVertical: 14,
    },
    rowDivider: {
        borderBottomWidth: 1,
        borderBottomColor: '#1A1A1A',
    },
    rowLabel: {
        color: '#5A5A5A',
        fontSize: 11,
        marginBottom: 2,
    },
    rowValue: {
        color: '#FFFFFF',
        fontSize: 14,
        fontWeight: '600',
        flex: 1,
    },
    docStatus: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 8,
    },
    docOk: { backgroundColor: 'rgba(34,197,94,0.2)' },
    docMissing: { backgroundColor: 'rgba(239,68,68,0.2)' },
    docStatusText: {
        color: '#FFFFFF',
        fontSize: 10,
        fontWeight: '700',
    },
    noteBox: {
        flexDirection: 'row',
        gap: 10,
        backgroundColor: '#111111',
        borderRadius: 14,
        padding: 14,
        borderWidth: 1,
        borderColor: '#1E1E1E',
    },
    noteText: {
        color: '#4A4A4A',
        fontSize: 12,
        lineHeight: 18,
        flex: 1,
    },
});
