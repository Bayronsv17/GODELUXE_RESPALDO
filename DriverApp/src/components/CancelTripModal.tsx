import React, { useState } from 'react';
import {
    Modal,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
    ScrollView,
    useWindowDimensions,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const BEFORE_PICKUP_REASONS = [
    'cannotReachPickup',
    'wrongAddress',
    'personalEmergency',
    'vehicleIssue',
    'riderCanceled',
    'other',
];

const AT_PICKUP_REASONS = [
    'noShow',
    'cannotContact',
    'riderCanceled',
    'unsafePickup',
    'personalEmergency',
    'vehicleIssue',
    'other',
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
    const { t } = useTranslation();
    const { height } = useWindowDimensions();
    const insets = useSafeAreaInsets();
    const [selected, setSelected] = useState<string | null>(null);
    const reasons = phase === 'atPickup' ? AT_PICKUP_REASONS : BEFORE_PICKUP_REASONS;
    const subtitle = phase === 'atPickup'
        ? t('cancelTrip.atPickupSubtitle', 'Select the reason. The passenger will be notified and the trip will close.')
        : t('cancelTrip.beforePickupSubtitle', 'Select the reason. Canceling may affect the passenger experience.');

    const handleConfirm = () => {
        if (!selected) return;
        onConfirm(t(`cancelTrip.reasons.${selected}`, selected));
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
                <View
                    testID="cancel-trip-sheet"
                    style={[
                        styles.sheet,
                        {
                            maxHeight: height - Math.max(insets.top, 12),
                            paddingBottom: Math.max(insets.bottom, 16),
                        },
                    ]}
                >
                    <ScrollView
                        contentContainerStyle={styles.sheetContent}
                        showsVerticalScrollIndicator={false}
                        bounces={false}
                    >
                    <View style={styles.header}>
                        <View style={styles.warningIcon}>
                            <Icon name="alert-circle" size={24} color="#EF4444" />
                        </View>
                        <Text style={styles.title}>{t('cancelTrip.title', 'Cancel trip')}</Text>
                        <Text style={styles.subtitle}>{subtitle}</Text>
                    </View>

                    <View style={styles.warningBox}>
                        <Icon name="information-outline" size={18} color="#B45309" />
                        <Text style={styles.warningText}>
                            {t('cancelTrip.warning', 'Make sure you cannot continue before canceling. This action cannot be undone.')}
                        </Text>
                    </View>

                    <View style={styles.reasons}>
                        {reasons.map(reason => {
                            const reasonLabel = t(`cancelTrip.reasons.${reason}`, reason);
                            return (
                            <TouchableOpacity
                                key={reason}
                                style={[styles.reasonRow, selected === reason && styles.reasonRowSelected]}
                                onPress={() => setSelected(reason)}
                                activeOpacity={0.75}
                                accessibilityRole="radio"
                                accessibilityLabel={reasonLabel}
                                accessibilityState={{ checked: selected === reason }}
                            >
                                <View style={[styles.radio, selected === reason && styles.radioSelected]} accessible={false}>
                                    {selected === reason && <View style={styles.radioDot} />}
                                </View>
                                <Text style={[styles.reasonText, selected === reason && styles.reasonTextSelected]} accessible={false}>
                                    {reasonLabel}
                                </Text>
                            </TouchableOpacity>
                        )})}
                    </View>

                    <View style={styles.actions}>
                        <TouchableOpacity
                            style={styles.btnSecondary}
                            onPress={handleDismiss}
                            activeOpacity={0.8}
                            accessibilityRole="button"
                            accessibilityLabel={t('cancelTrip.backLabel', 'Back')}
                            accessibilityHint={t('cancelTrip.backHint', 'Close this dialog and return to the trip screen')}
                        >
                            <Text style={styles.btnSecondaryText} accessible={false}>{t('cancelTrip.back', 'Back to trip')}</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={[styles.btnDanger, !selected && styles.btnDisabled]}
                            onPress={handleConfirm}
                            disabled={!selected}
                            activeOpacity={0.8}
                            accessibilityRole="button"
                            accessibilityLabel={t('cancelTrip.confirmLabel', 'Confirm cancellation')}
                            accessibilityHint={selected ? t('cancelTrip.confirmHintSelected', { reason: t(`cancelTrip.reasons.${selected}`, selected) }) : t('cancelTrip.confirmHintMissing', 'Select a reason before continuing')}
                            accessibilityState={{ disabled: !selected }}
                        >
                            <Icon name="close-circle" size={16} color="#fff" accessible={false} />
                            <Text style={styles.btnDangerText} accessible={false}>{t('cancelTrip.confirm', 'Confirm')}</Text>
                        </TouchableOpacity>
                    </View>
                    </ScrollView>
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
        borderTopWidth: 1,
        borderColor: '#E5E5EA',
        overflow: 'hidden',
    },
    sheetContent: {
        paddingBottom: 4,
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
