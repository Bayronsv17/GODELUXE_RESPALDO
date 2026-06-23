import React, { useState } from 'react';
import {
    Modal,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';

const BEFORE_PICKUP_REASONS = [
    'No puedo llegar al punto de recogida',
    'Direccion incorrecta',
    'Emergencia personal',
    'Problema con el vehiculo',
    'El pasajero solicito cancelacion',
    'Otro',
];

const AT_PICKUP_REASONS = [
    'El pasajero no se presento',
    'No pude contactar al pasajero',
    'El pasajero solicito cancelacion',
    'La ubicacion de recogida es insegura',
    'Emergencia personal',
    'Problema con el vehiculo',
    'Otro',
];

interface Props {
    visible: boolean;
    onConfirm: (reason: string) => void;
    onDismiss: () => void;
    phase?: 'beforePickup' | 'atPickup';
}

export default function CancelTripModal({
    visible,
    onConfirm,
    onDismiss,
    phase = 'beforePickup',
}: Props) {
    const [selected, setSelected] = useState<string | null>(null);
    const reasons = phase === 'atPickup' ? AT_PICKUP_REASONS : BEFORE_PICKUP_REASONS;
    const subtitle = phase === 'atPickup'
        ? 'Selecciona el motivo. El pasajero sera notificado y el viaje se cerrara.'
        : 'Selecciona el motivo. Cancelar puede afectar la experiencia del pasajero.';

    const handleConfirm = () => {
        if (!selected) return;
        onConfirm(selected);
        setSelected(null);
    };

    const handleDismiss = () => {
        setSelected(null);
        onDismiss();
    };

    return (
        <Modal
            visible={visible}
            transparent
            animationType="fade"
            onRequestClose={handleDismiss}
            accessibilityViewIsModal
        >
            <View style={styles.overlay}>
                <View style={styles.sheet}>
                    <View style={styles.header}>
                        <View style={styles.warningIcon}>
                            <Icon name="alert-circle" size={24} color="#EF4444" />
                        </View>
                        <Text style={styles.title}>Cancelar viaje</Text>
                        <Text style={styles.subtitle}>{subtitle}</Text>
                    </View>

                    <View style={styles.warningBox}>
                        <Icon name="information-outline" size={18} color="#B45309" />
                        <Text style={styles.warningText}>
                            Revisa que no puedas continuar antes de cancelar. Esta accion no se puede deshacer.
                        </Text>
                    </View>

                    <View style={styles.reasons}>
                        {reasons.map(reason => (
                            <TouchableOpacity
                                key={reason}
                                style={[styles.reasonRow, selected === reason && styles.reasonRowSelected]}
                                onPress={() => setSelected(reason)}
                                activeOpacity={0.75}
                                accessibilityRole="radio"
                                accessibilityLabel={reason}
                                accessibilityState={{ checked: selected === reason }}
                            >
                                <View style={[styles.radio, selected === reason && styles.radioSelected]} accessible={false}>
                                    {selected === reason && <View style={styles.radioDot} />}
                                </View>
                                <Text style={[styles.reasonText, selected === reason && styles.reasonTextSelected]} accessible={false}>
                                    {reason}
                                </Text>
                            </TouchableOpacity>
                        ))}
                    </View>

                    <View style={styles.actions}>
                        <TouchableOpacity
                            style={styles.btnSecondary}
                            onPress={handleDismiss}
                            activeOpacity={0.8}
                            accessibilityRole="button"
                            accessibilityLabel="Volver"
                            accessibilityHint="Cierra este dialogo y regresa a la pantalla del viaje"
                        >
                            <Text style={styles.btnSecondaryText} accessible={false}>Volver al viaje</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={[styles.btnDanger, !selected && styles.btnDisabled]}
                            onPress={handleConfirm}
                            disabled={!selected}
                            activeOpacity={0.8}
                            accessibilityRole="button"
                            accessibilityLabel="Confirmar cancelacion"
                            accessibilityHint={selected ? `Cancelar el viaje con el motivo: ${selected}` : 'Selecciona un motivo antes de continuar'}
                            accessibilityState={{ disabled: !selected }}
                        >
                            <Icon name="close-circle" size={16} color="#fff" accessible={false} />
                            <Text style={styles.btnDangerText} accessible={false}>Confirmar</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </View>
        </Modal>
    );
}

const styles = StyleSheet.create({
    overlay: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.45)',
        justifyContent: 'flex-end',
    },
    sheet: {
        backgroundColor: '#FFFFFF',
        borderTopLeftRadius: 28,
        borderTopRightRadius: 28,
        paddingBottom: 36,
        borderTopWidth: 1,
        borderColor: '#E5E5EA',
    },
    header: {
        alignItems: 'center',
        paddingTop: 28,
        paddingBottom: 18,
        paddingHorizontal: 20,
        borderBottomWidth: 1,
        borderBottomColor: '#F9F9F9',
    },
    warningIcon: {
        width: 52,
        height: 52,
        borderRadius: 26,
        backgroundColor: 'rgba(255,59,48,0.12)',
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 12,
    },
    title: {
        color: '#1C1C1E',
        fontSize: 18,
        fontWeight: '800',
        marginBottom: 6,
    },
    subtitle: {
        color: '#636366',
        fontSize: 13,
        textAlign: 'center',
        lineHeight: 18,
    },
    warningBox: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 8,
        marginHorizontal: 20,
        marginTop: 14,
        backgroundColor: '#FFFBEB',
        borderWidth: 1,
        borderColor: '#FDE68A',
        borderRadius: 14,
        paddingHorizontal: 12,
        paddingVertical: 10,
    },
    warningText: {
        flex: 1,
        color: '#92400E',
        fontSize: 12,
        fontWeight: '600',
        lineHeight: 16,
    },
    reasons: {
        paddingHorizontal: 20,
        paddingTop: 16,
        gap: 8,
    },
    reasonRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        backgroundColor: '#F9F9F9',
        borderRadius: 14,
        paddingHorizontal: 16,
        paddingVertical: 14,
        borderWidth: 1,
        borderColor: '#E5E5EA',
    },
    reasonRowSelected: {
        borderColor: 'rgba(255,59,48,0.5)',
        backgroundColor: 'rgba(255,59,48,0.06)',
    },
    radio: {
        width: 20,
        height: 20,
        borderRadius: 10,
        borderWidth: 2,
        borderColor: '#D1D1D6',
        alignItems: 'center',
        justifyContent: 'center',
    },
    radioSelected: {
        borderColor: '#FF3B30',
    },
    radioDot: {
        width: 9,
        height: 9,
        borderRadius: 5,
        backgroundColor: '#FF3B30',
    },
    reasonText: {
        color: '#636366',
        fontSize: 14,
        fontWeight: '500',
        flex: 1,
    },
    reasonTextSelected: {
        color: '#1C1C1E',
    },
    actions: {
        flexDirection: 'row',
        gap: 10,
        paddingHorizontal: 20,
        paddingTop: 20,
    },
    btnSecondary: {
        flex: 1,
        backgroundColor: '#F9F9F9',
        borderRadius: 14,
        paddingVertical: 15,
        alignItems: 'center',
        borderWidth: 1,
        borderColor: '#E5E5EA',
    },
    btnSecondaryText: {
        color: '#8E8E93',
        fontSize: 15,
        fontWeight: '700',
    },
    btnDanger: {
        flex: 1,
        backgroundColor: '#FF3B30',
        borderRadius: 14,
        paddingVertical: 15,
        alignItems: 'center',
        flexDirection: 'row',
        justifyContent: 'center',
        gap: 8,
    },
    btnDangerText: {
        color: '#FFFFFF',
        fontSize: 15,
        fontWeight: '800',
    },
    btnDisabled: {
        opacity: 0.4,
    },
});
