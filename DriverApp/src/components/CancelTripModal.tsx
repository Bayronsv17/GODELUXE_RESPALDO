import React, { useState } from 'react';
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    Modal,
    Animated,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';

const CANCEL_REASONS = [
    'El pasajero no se presentó',
    'Dirección incorrecta',
    'Emergencia personal',
    'Problema con el vehículo',
    'El pasajero solicitó cancelación',
    'Otro',
];

interface Props {
    visible: boolean;
    onConfirm: (reason: string) => void;
    onDismiss: () => void;
}

export default function CancelTripModal({ visible, onConfirm, onDismiss }: Props) {
    const [selected, setSelected] = useState<string | null>(null);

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
            accessibilityViewIsModal={true}
        >
            <View style={styles.overlay}>
                <View style={styles.sheet}>
                    {/* Header */}
                    <View style={styles.header}>
                        <View style={styles.warningIcon}>
                            <Icon name="alert-circle" size={24} color="#EF4444" />
                        </View>
                        <Text style={styles.title}>Cancelar viaje</Text>
                        <Text style={styles.subtitle}>Selecciona el motivo de cancelación</Text>
                    </View>

                    {/* Reasons */}
                    <View style={styles.reasons}>
                        {CANCEL_REASONS.map(reason => (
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

                    {/* Actions */}
                    <View style={styles.actions}>
                        <TouchableOpacity
                            style={styles.btnSecondary}
                            onPress={handleDismiss}
                            activeOpacity={0.8}
                            accessibilityRole="button"
                            accessibilityLabel="Volver"
                            accessibilityHint="Cierra este diálogo y regresa a la pantalla del viaje"
                        >
                            <Text style={styles.btnSecondaryText} accessible={false}>Volver</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={[styles.btnDanger, !selected && styles.btnDisabled]}
                            onPress={handleConfirm}
                            disabled={!selected}
                            activeOpacity={0.8}
                            accessibilityRole="button"
                            accessibilityLabel="Confirmar cancelación"
                            accessibilityHint={selected ? `Cancelar el viaje con el motivo: ${selected}` : 'Selecciona un motivo antes de continuar'}
                            accessibilityState={{ disabled: !selected }}
                        >
                            <Icon name="close-circle" size={16} color="#fff" accessible={false} />
                            <Text style={styles.btnDangerText} accessible={false}>Cancelar viaje</Text>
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
        backgroundColor: 'rgba(0,0,0,0.4)',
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
        paddingBottom: 20,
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
        marginBottom: 4,
    },
    subtitle: {
        color: '#636366',
        fontSize: 13,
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
        fontWeight: '600',
    },
    btnDanger: {
        flex: 2,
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
        fontWeight: '700',
    },
    btnDisabled: {
        opacity: 0.4,
    },
});
