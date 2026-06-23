import React from 'react';
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    ScrollView,
    StatusBar,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { S3Image } from '../components/S3Image';
import { useDriverStore } from '../store/useDriverStore';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

interface Props {
    onBack: () => void;
    onDeleteAccount?: () => void;
}

const TIER_LABELS: Record<string, string> = {
    LITE: 'Go Lite',
    COMFORT: 'Go Comfort',
    BLACK: 'Go Lux',
    XL: 'Go Crew',
    MOTO: 'Go Taxi',
    GREEN: 'Go Green',
};

export default function ProfileScreen({ onBack, onDeleteAccount }: Props) {
    const { driverAccount: user } = useDriverStore();
    const insets = useSafeAreaInsets();

    if (!user) return null; // Safety check

    // Deduplicate and clean names safely (no substring matching - only exact equals or repeated halves)
    const cleanName = (name?: string) => {
        if (!name) return '';
        const t = name.replace(/\s+/g, ' ').trim();
        const ws = t.split(/\s+/);
        // Intra-field duplicate: "Juan Manuel Juan Manuel" → "Juan Manuel"
        if (ws.length > 1 && ws.length % 2 === 0) {
            const half = ws.length / 2;
            if (ws.slice(0, half).join(' ').toLowerCase() === ws.slice(half).join(' ').toLowerCase()) {
                return ws.slice(0, half).join(' ');
            }
        }
        return t;
    };

    const firstNameClean = cleanName(user.firstName);
    const lastNameClean = cleanName(user.lastName);

    // Combine, only deduplicating when first === last exactly
    let fullName = (!lastNameClean || firstNameClean.toLowerCase() === lastNameClean.toLowerCase())
        ? firstNameClean
        : `${firstNameClean} ${lastNameClean}`.trim();

    // Cross-field duplicate check: "Juan Manuel Juan Manuel" after combining
    const words = fullName.split(/\s+/);
    if (words.length > 1 && words.length % 2 === 0) {
        const half = words.length / 2;
        if (words.slice(0, half).join(' ').toLowerCase() === words.slice(half).join(' ').toLowerCase()) {
            fullName = words.slice(0, half).join(' ');
        }
    }

    const infoRows = [
        { icon: 'call', label: 'Teléfono', value: user.phone },
        { icon: 'location', label: 'Ciudad', value: user.city },
        { icon: 'card', label: 'CURP', value: user.curp },
    ];

    const vehicleRows = [
        { icon: 'car', label: 'Modelo', value: user.vehicleModel },
        { icon: 'pricetag', label: 'Placa', value: user.vehiclePlate },
        { icon: 'ribbon', label: 'Categoría', value: TIER_LABELS[user.vehicleTier] ?? user.vehicleTier },
    ];

    const docRows = [
        { icon: 'document-text', label: 'Licencia de conducir', uri: user.documents?.licensePhotoUri },
        { icon: 'document-attach', label: 'Tarjeta de circulación', uri: user.documents?.circulationCardPhotoUri },
        { icon: 'person-circle', label: 'Foto de perfil', uri: user.documents?.profilePhotoUri },
    ];

    const isApproved = user.status === 'APPROVED';

    return (
        <View style={[styles.container, { backgroundColor: '#F8F9FB' }]}>
            <StatusBar barStyle="dark-content" backgroundColor="#F8F9FB" translucent={false} />

            {/* Header */}
            <View style={[styles.header, { paddingTop: 12 }]}>
                <TouchableOpacity onPress={onBack} style={styles.backBtn} activeOpacity={0.7}>
                    <Icon name="arrow-back" size={22} color="#1C1C1E" />
                </TouchableOpacity>
                <Text style={styles.headerTitle}>Mi Perfil</Text>
                <View style={{ width: 40 }} />
            </View>

            <ScrollView 
                contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 32 }]} 
                showsVerticalScrollIndicator={false}
            >
                {/* Hero Card */}
                <View style={styles.heroCard}>
                    <View style={styles.avatarContainer}>
                        <View style={[styles.avatarCircle, isApproved && styles.avatarCircleVerified]}>
                            {user.documents?.profilePhotoUri ? (
                                <S3Image path={user.documents.profilePhotoUri} style={styles.avatarImg} />
                            ) : (
                                <Icon name="person" size={48} color="#AEAEB2" />
                            )}
                        </View>
                        {isApproved && (
                            <View style={styles.verifiedBadgeContainer}>
                                <Icon name="checkmark-circle" size={24} color="#34C759" />
                            </View>
                        )}
                    </View>

                    <Text style={styles.fullName}>{fullName}</Text>
                    
                    <View style={[styles.statusBadge, isApproved ? styles.statusBadgeApproved : styles.statusBadgePending]}>
                        <View style={[styles.statusDot, isApproved ? styles.statusDotApproved : styles.statusDotPending]} />
                        <Text style={[styles.statusText, isApproved ? styles.statusTextApproved : styles.statusTextPending]}>
                            {isApproved ? 'Verificado' : 'Pendiente de Aprobación'}
                        </Text>
                    </View>
                </View>

                {/* Multiplier / VIP Card */}
                <View style={styles.vipCard}>
                    <View style={styles.vipCardLeft}>
                        <View style={styles.vipIconCircle}>
                            <Icon name="sparkles" size={20} color="#F5C518" />
                        </View>
                        <View style={{ flex: 1 }}>
                            <Text style={styles.vipLabel}>MULTIPLICADOR DE GANANCIAS</Text>
                            <Text style={styles.vipSubtitle}>Tarifa base aumentada para conductor VIP</Text>
                        </View>
                    </View>
                    <Text style={styles.vipValue}>×{user.earningsMultiplier?.toFixed(2) ?? '1.00'}</Text>
                </View>

                {/* Personal Info Card */}
                <Text style={styles.sectionHeader}>INFORMACIÓN PERSONAL</Text>
                <View style={styles.infoGroupCard}>
                    {infoRows.map((row, index) => (
                        <View key={row.label} style={styles.infoRow}>
                            <View style={styles.iconWrapper}>
                                <Icon name={row.icon} size={18} color="#3C3C43" />
                            </View>
                            <View style={[styles.infoTextContainer, index < infoRows.length - 1 && styles.rowBorder]}>
                                <Text style={styles.infoLabel}>{row.label}</Text>
                                <Text style={styles.infoValue}>{row.value || 'No proporcionado'}</Text>
                            </View>
                        </View>
                    ))}
                </View>

                {/* Vehicle Info Card */}
                <Text style={styles.sectionHeader}>VEHÍCULO ASOCIADO</Text>
                <View style={styles.infoGroupCard}>
                    {vehicleRows.map((row, index) => (
                        <View key={row.label} style={styles.infoRow}>
                            <View style={styles.iconWrapper}>
                                <Icon name={row.icon} size={18} color="#3C3C43" />
                            </View>
                            <View style={[styles.infoTextContainer, index < vehicleRows.length - 1 && styles.rowBorder]}>
                                <Text style={styles.infoLabel}>{row.label}</Text>
                                <Text style={styles.infoValue}>{row.value || 'No proporcionado'}</Text>
                            </View>
                        </View>
                    ))}
                </View>

                {/* Documents Card */}
                <Text style={styles.sectionHeader}>DOCUMENTACIÓN</Text>
                <View style={styles.infoGroupCard}>
                    {docRows.map((doc, index) => (
                        <View key={doc.label} style={styles.infoRow}>
                            <View style={styles.iconWrapper}>
                                <Icon name={doc.icon} size={18} color="#3C3C43" />
                            </View>
                            <View style={[styles.docRowRight, index < docRows.length - 1 && styles.rowBorder]}>
                                <Text style={styles.docLabel}>{doc.label}</Text>
                                <View style={[styles.docBadge, doc.uri ? styles.docBadgeOk : styles.docBadgeMissing]}>
                                    <Icon name={doc.uri ? 'checkmark-sharp' : 'close-sharp'} size={11} color={doc.uri ? '#34C759' : '#FF3B30'} />
                                    <Text style={[styles.docBadgeText, doc.uri ? styles.docBadgeTextOk : styles.docBadgeTextMissing]}>
                                        {doc.uri ? 'Subido' : 'Pendiente'}
                                    </Text>
                                </View>
                            </View>
                        </View>
                    ))}
                </View>

                {/* Legal notice */}
                <View style={styles.supportNotice}>
                    <Icon name="lock-closed" size={16} color="#8E8E93" />
                    <Text style={styles.supportNoticeText}>
                        Para modificar tus datos o actualizar los documentos oficiales del vehículo, por favor comunícate con el canal de soporte.
                    </Text>
                </View>

                {/* Account Deletion */}
                {onDeleteAccount && (
                    <TouchableOpacity
                        style={styles.deleteBtn}
                        onPress={onDeleteAccount}
                        activeOpacity={0.7}
                    >
                        <Icon name="trash-outline" size={18} color="#FF3B30" />
                        <Text style={styles.deleteText}>Eliminar mi cuenta</Text>
                    </TouchableOpacity>
                )}
            </ScrollView>
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 16,
        paddingBottom: 12,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: '#E5E5EA',
        backgroundColor: '#F8F9FB',
    },
    backBtn: {
        width: 40,
        height: 40,
        borderRadius: 20,
        backgroundColor: '#FFFFFF',
        alignItems: 'center',
        justifyContent: 'center',
        shadowColor: '#000',
        shadowOpacity: 0.05,
        shadowRadius: 4,
        shadowOffset: { width: 0, height: 2 },
        elevation: 2,
    },
    headerTitle: {
        fontSize: 18,
        fontWeight: '700',
        color: '#1C1C1E',
        letterSpacing: -0.4,
    },
    scroll: {
        paddingHorizontal: 16,
        paddingTop: 16,
    },
    
    // Hero Card
    heroCard: {
        backgroundColor: '#FFFFFF',
        borderRadius: 20,
        padding: 24,
        alignItems: 'center',
        shadowColor: '#000',
        shadowOpacity: 0.03,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 4 },
        elevation: 3,
        marginBottom: 16,
    },
    avatarContainer: {
        position: 'relative',
        marginBottom: 14,
    },
    avatarCircle: {
        width: 96,
        height: 96,
        borderRadius: 48,
        backgroundColor: '#F2F2F7',
        borderWidth: 2,
        borderColor: '#E5E5EA',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
    },
    avatarCircleVerified: {
        borderColor: '#34C759',
    },
    avatarImg: {
        width: 96,
        height: 96,
        borderRadius: 48,
    },
    verifiedBadgeContainer: {
        position: 'absolute',
        bottom: 0,
        right: 0,
        backgroundColor: '#FFFFFF',
        borderRadius: 12,
        width: 24,
        height: 24,
        alignItems: 'center',
        justifyContent: 'center',
        shadowColor: '#000',
        shadowOpacity: 0.15,
        shadowRadius: 3,
        shadowOffset: { width: 0, height: 1 },
        elevation: 2,
    },
    fullName: {
        fontSize: 22,
        fontWeight: '700',
        color: '#1C1C1E',
        textAlign: 'center',
        marginBottom: 8,
        letterSpacing: -0.5,
    },
    statusBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 100,
        borderWidth: 1,
    },
    statusBadgeApproved: {
        backgroundColor: 'rgba(52, 199, 89, 0.08)',
        borderColor: 'rgba(52, 199, 89, 0.2)',
    },
    statusBadgePending: {
        backgroundColor: 'rgba(255, 149, 0, 0.08)',
        borderColor: 'rgba(255, 149, 0, 0.2)',
    },
    statusDot: {
        width: 6,
        height: 6,
        borderRadius: 3,
    },
    statusDotApproved: {
        backgroundColor: '#34C759',
    },
    statusDotPending: {
        backgroundColor: '#FF9500',
    },
    statusText: {
        fontSize: 12,
        fontWeight: '600',
    },
    statusTextApproved: {
        color: '#34C759',
    },
    statusTextPending: {
        color: '#FF9500',
    },

    // VIP Multiplier Card
    vipCard: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        backgroundColor: '#1C1C1E',
        borderRadius: 18,
        padding: 18,
        shadowColor: '#000',
        shadowOpacity: 0.15,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 4 },
        elevation: 4,
        marginBottom: 24,
    },
    vipCardLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        flex: 1,
    },
    vipIconCircle: {
        width: 36,
        height: 36,
        borderRadius: 18,
        backgroundColor: 'rgba(245, 197, 24, 0.15)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    vipLabel: {
        fontSize: 11,
        fontWeight: '800',
        color: '#F5C518',
        letterSpacing: 0.8,
    },
    vipSubtitle: {
        fontSize: 11,
        color: '#AEAEB2',
        marginTop: 2,
    },
    vipValue: {
        fontSize: 26,
        fontWeight: '800',
        color: '#FFFFFF',
        letterSpacing: -0.5,
    },

    // Section Titles
    sectionHeader: {
        fontSize: 12,
        fontWeight: '700',
        color: '#8E8E93',
        letterSpacing: 1.0,
        marginBottom: 8,
        marginLeft: 4,
    },

    // Grouped Cards
    infoGroupCard: {
        backgroundColor: '#FFFFFF',
        borderRadius: 18,
        shadowColor: '#000',
        shadowOpacity: 0.02,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 2 },
        elevation: 2,
        marginBottom: 20,
        overflow: 'hidden',
    },
    infoRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingLeft: 16,
    },
    iconWrapper: {
        width: 36,
        height: 36,
        borderRadius: 18,
        backgroundColor: '#F0F0F3',
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: 14,
    },
    infoTextContainer: {
        flex: 1,
        paddingRight: 16,
        paddingVertical: 14,
    },
    rowBorder: {
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: '#E5E5EA',
    },
    infoLabel: {
        fontSize: 11,
        color: '#8E8E93',
        marginBottom: 4,
        fontWeight: '500',
    },
    infoValue: {
        fontSize: 15,
        fontWeight: '600',
        color: '#1C1C1E',
    },

    // Document Specific Row
    docRowRight: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingRight: 16,
        paddingVertical: 16,
    },
    docLabel: {
        fontSize: 15,
        fontWeight: '600',
        color: '#1C1C1E',
    },
    docBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 6,
    },
    docBadgeOk: {
        backgroundColor: 'rgba(52, 199, 89, 0.08)',
    },
    docBadgeMissing: {
        backgroundColor: 'rgba(255, 59, 48, 0.08)',
    },
    docBadgeText: {
        fontSize: 11,
        fontWeight: '700',
    },
    docBadgeTextOk: {
        color: '#34C759',
    },
    docBadgeTextMissing: {
        color: '#FF3B30',
    },

    // Legal & Support Notice
    supportNotice: {
        flexDirection: 'row',
        gap: 10,
        backgroundColor: '#F2F2F7',
        borderRadius: 14,
        padding: 14,
        marginTop: 8,
    },
    supportNoticeText: {
        color: '#8E8E93',
        fontSize: 12,
        lineHeight: 18,
        flex: 1,
    },
    deleteBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(255, 59, 48, 0.08)',
        borderRadius: 14,
        paddingVertical: 14,
        marginTop: 20,
        gap: 8,
        borderWidth: 1,
        borderColor: 'rgba(255, 59, 48, 0.2)',
    },
    deleteText: {
        color: '#FF3B30',
        fontSize: 14,
        fontWeight: '700',
    },
});
