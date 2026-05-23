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
import Icon from 'react-native-vector-icons/Ionicons';
import { T } from '../theme/typography';
import { C } from '../theme/colors';
import { DriverAccount } from '../types';

import { S3Image } from '../components/S3Image';

import { useDriverStore } from '../store/useDriverStore';
import { TIER_MOCK_DATA } from '../constants/driverConstants';
import { updateProviderMultiplier, fetchFullProviderAccount } from '../services/providerOnboardingService';
import { updateDriverCar } from '../services/amplifyDataService';

interface Props {
    onBack: () => void;
}

const TIER_LABELS: Record<string, string> = {
    LITE: 'Go Lite',
    COMFORT: 'Go Comfort',
    BLACK: 'Go Black',
    XL: 'Go XL',
    MOTO: 'Go Moto',
    GREEN: 'Go Green',
};

export default function ProfileScreen({ onBack }: Props) {
    const { driverAccount: user } = useDriverStore();
    if (!user) return null; // Safety check

    const fullName = `${user.firstName} ${user.lastName}`;


    const infoRows = [
        { icon: 'call-outline', label: 'Teléfono', value: user.phone },
        { icon: 'business-outline', label: 'Ciudad', value: user.city },
        { icon: 'id-card-outline', label: 'CURP', value: user.curp },
    ];

    const vehicleRows = [
        { icon: 'car-outline', label: 'Modelo', value: user.vehicleModel },
        { icon: 'card-outline', label: 'Placa', value: user.vehiclePlate },
        { icon: 'shield-checkmark-outline', label: 'Categoría', value: TIER_LABELS[user.vehicleTier] ?? user.vehicleTier },
    ];

    const docRows = [
        { icon: 'document-text-outline', label: 'Licencia de conducir', uri: user.documents?.licensePhotoUri },
        { icon: 'document-attach-outline', label: 'Tarjeta de circulación', uri: user.documents?.circulationCardPhotoUri },
        { icon: 'person-circle-outline', label: 'Foto de perfil', uri: user.documents?.profilePhotoUri },
    ];

    return (
        <View style={styles.container}>
            {/* Header */}
            <View style={styles.header}>
                <TouchableOpacity onPress={onBack} style={styles.backBtn}>
                    <Icon name="chevron-back" size={24} color={C.textPrimary} />
                </TouchableOpacity>
                <Text style={styles.headerTitle}>Mi Perfil</Text>
                <View style={{ width: 36 }} />
            </View>

            <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>

                {/* Avatar + name */}
                <View style={styles.avatarSection}>
                    <View style={styles.avatarCircle}>
                        {user.documents?.profilePhotoUri ? (
                            <S3Image path={user.documents.profilePhotoUri} style={styles.avatarImg} />
                        ) : (
                            <Icon name="person" size={44} color={C.textPrimary} />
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

                <View style={styles.multiplierCard}>
                    <Icon name="trending-up" size={20} color={C.textPrimary} />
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
                            <Icon name={row.icon} size={18} color={C.textPrimary} />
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
                            <Icon name={row.icon} size={18} color={C.textPrimary} />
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
                            <Icon name={doc.icon} size={18} color={C.textPrimary} />
                            <Text style={styles.rowValue}>{doc.label}</Text>
                            <View style={[styles.docStatus, doc.uri ? styles.docOk : styles.docMissing]}>
                                <Icon name={doc.uri ? 'checkmark-circle' : 'alert-circle'} size={12} color={C.textPrimary} />
                                <Text style={styles.docStatusText}>{doc.uri ? 'Subido' : 'Falta'}</Text>
                            </View>
                        </View>
                    ))}
                </View>

                {/* Note */}
                <View style={styles.noteBox}>
                    <Icon name="information-outline" size={15} color={C.textSecond} />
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
        backgroundColor: C.bgPrimary,
    },
    header: {
        backgroundColor: C.bgPrimary,
        borderBottomWidth: 1,
        borderBottomColor: C.border,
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
        backgroundColor: C.bgSecondary,
        alignItems: 'center',
        justifyContent: 'center',
    },
    headerTitle: {
        color: C.textPrimary,
        ...T.h3,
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
        backgroundColor: C.bgSecondary,
        borderWidth: 1,
        borderColor: C.border,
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
        color: C.textPrimary,
        ...T.h2,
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
        backgroundColor: C.bgSecondary,
        borderRadius: 18,
        padding: 16,
        marginBottom: 24,
    },
    multiplierLabel: {
        color: C.textSecond,
        fontSize: 12,
    },
    multiplierValue: {
        color: C.textPrimary,
        ...T.h2,
    },
    sectionTitle: {
        color: C.textSecond,
        ...T.label,
        textTransform: 'uppercase',
        letterSpacing: 1.2,
        marginBottom: 10,
        marginLeft: 4,
    },
    card: {
        backgroundColor: C.bgCard,
        borderRadius: 18,
        marginBottom: 20,
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: C.border,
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
        borderBottomColor: C.border,
    },
    rowLabel: {
        color: C.textSecond,
        fontSize: 11,
        marginBottom: 2,
    },
    rowValue: {
        color: C.textPrimary,
        ...T.body,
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
    docOk: { backgroundColor: 'rgba(34,197,94,0.1)' },
    docMissing: { backgroundColor: 'rgba(239,68,68,0.1)' },
    docStatusText: {
        color: C.textPrimary,
        fontSize: 10,
        fontWeight: '700',
    },
    noteBox: {
        flexDirection: 'row',
        gap: 10,
        backgroundColor: C.bgSecondary,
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
