import { AppDialog } from './ui/AppDialog';
import React, { useState } from 'react';
import {
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { useTranslation } from 'react-i18next';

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
        <AppDialog visible={visible} title={t('cancelTrip.title', 'Cancel trip')} message={subtitle}
          icon="wrong-location" tone="danger" testID="cancel-trip-sheet" onDismiss={handleDismiss}
          actions={[
            { label: t('cancelTrip.confirmLabel', 'Confirm cancellation'), onPress: handleConfirm,
              variant: 'danger', disabled: !selected,
              accessibilityHint: selected ? t('cancelTrip.confirmHintSelected', { reason: t('cancelTrip.reasons.' + selected, selected) }) : t('cancelTrip.confirmHintMissing', 'Select a reason before continuing') },
            { label: t('cancelTrip.back', 'Back to trip'), onPress: handleDismiss, variant: 'secondary',
              accessibilityHint: t('cancelTrip.backHint', 'Close this dialog and return to the trip screen') },
          ]}>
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

        </AppDialog>
    );
}

const styles = StyleSheet.create({
    warningBox: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 8,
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
        borderColor: '#B3261E',
        backgroundColor: '#FDEDED',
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
        borderColor: '#B3261E',
    },
    radioDot: {
        width: 9,
        height: 9,
        borderRadius: 5,
        backgroundColor: '#B3261E',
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
});
