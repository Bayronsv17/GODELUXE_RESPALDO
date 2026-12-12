import React from "react";
import { View, Text, Pressable } from "react-native";
import IonIcons from 'react-native-vector-icons/Ionicons';
import LinearGradient from 'react-native-linear-gradient';
import { BottomSheetScrollView } from '@gorhom/bottom-sheet';
import styles from "./styles";
import UberTypeRow from "../UberTypeRow";

import typesData from '../../assets/data/types';
import { calcDynamicDuration } from '../../utils/tripPricing';

const UberTypes = ({
        onConfirm,
        isConfirming = false,
        isEstimating = false,
        distanceKm = 0,
        durationMin = 0,
        selectedTypeId = null,
        onSelectType,
        fareByType = {},
        quoteAdjustmentPercent = 0,
        onChangeQuoteAdjustment,
        quotedPrice = null,
        hasBackendFare = false,
        isFallbackFare = false,
    additionalOptions = [],
    selectedAdditionalOptionIds = [],
    onToggleAdditionalOption,
}) => {
    const selectedType = typesData.find((type) => type.id === selectedTypeId) ?? typesData[0];
    const quoteSteps = [-10, -5, 0, 5, 10, 15, 20];
    const selectedStep = quoteSteps.includes(quoteAdjustmentPercent) ? quoteAdjustmentPercent : 0;

    return(
        <BottomSheetScrollView contentContainerStyle={styles.contentContainer}>
            <LinearGradient
                colors={['#14181F', '#0B0E13']}
                start={{ x: 0, y: 0 }}
                end={{ x: 0, y: 1 }}
                style={styles.quoteSection}
            >
                <View style={styles.eyebrowRow}>
                    <View style={styles.eyebrowDot} />
                    <Text style={styles.eyebrowText}>Control de tarifa</Text>
                </View>
                <Text style={styles.sectionTitleDark}>Ajustar tarifa</Text>
                <Text style={styles.quoteDescription}>
                    Puedes mover el precio dentro de un rango controlado antes de confirmar.
                </Text>

                <View style={styles.quoteStepsRow}>
                    {quoteSteps.map((step) => {
                        const active = step === selectedStep;
                        const canAdjust = hasBackendFare || (isFallbackFare && !isEstimating);
                        return (
                            <Pressable
                                key={step}
                                style={[styles.quoteStep, active && styles.quoteStepActive, !canAdjust && styles.quoteStepDisabled]}
                                onPress={() => onChangeQuoteAdjustment?.(step)}
                                disabled={!canAdjust}
                                accessibilityRole="button"
                                accessibilityLabel={`Ajustar tarifa ${step}%`}
                            >
                                <Text style={[styles.quoteStepText, active && styles.quoteStepTextActive]}>
                                    {step === 0 ? 'Base' : `${step > 0 ? '+' : ''}${step}%`}
                                </Text>
                            </Pressable>
                        );
                    })}
                </View>

                <LinearGradient
                    colors={['#1E304D', '#1A2842']}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 0, y: 1 }}
                    style={styles.quoteSummary}
                >
                    <Text style={styles.quoteSummaryLabel}>Tarifa acordada</Text>
                    <View style={styles.priceRow}>
                        <Text style={styles.quoteSummaryValue}>
                            {quotedPrice != null ? `$${quotedPrice}` : '···'}
                        </Text>
                        <View style={styles.rangeChip}>
                            <IonIcons name="add-circle-outline" size={14} color="#86EFAC" />
                            <Text style={styles.rangeChipText}>Rango permitido</Text>
                        </View>
                    </View>
                    <Text style={styles.quoteSummaryNote}>
                        {isEstimating
                            ? 'Calculando tarifa aproximada...'
                            : hasBackendFare
                                ? 'Se enviará como monto final del viaje.'
                                : isFallbackFare
                                    ? 'Tarifa estimada localmente. Se ajustará al confirmar.'
                                    : 'Esperando validación del servidor para evitar diferencias de tarifa.'}
                    </Text>
                </LinearGradient>

                <View style={styles.footNote}>
                    <View style={styles.footIcon}>
                        <IonIcons name="information-circle-outline" size={12} color="rgba(255,255,255,0.7)" />
                    </View>
                    <Text style={styles.footText}>
                        {quotedPrice != null
                            ? `El ajuste solo aplica antes de confirmar. El pasajero ve el monto final de $${quotedPrice}.`
                            : 'El ajuste solo aplica antes de confirmar. El pasajero ve el monto final.'}
                    </Text>
                </View>
            </LinearGradient>

            {typesData.map((type) => {
              const backendPrice = fareByType?.[type.type];
              const displayPrice =
                typeof backendPrice === 'number' && Number.isFinite(backendPrice)
                  ? Math.max(1, Math.round(backendPrice * (1 + quoteAdjustmentPercent / 100)))
                  : type.price;
              const dynDuration = calcDynamicDuration(type.type, durationMin);
              return (
                <UberTypeRow
                  key={type.id}
                  type={type}
                  isSelected={selectedTypeId === type.id}
                  onPress={() => onSelectType?.(type.id)}
                                    dynamicPrice={displayPrice}
                  dynamicDuration={dynDuration}
                />
              );
            })}

            <View style={styles.infoSection}>
                <Text style={styles.sectionTitle}>Detalles del viaje</Text>
                <View style={styles.infoRow}>
                    <Text style={styles.infoLabel}>Categoría:</Text>
                    <Text style={styles.infoValue}>{selectedType?.type ?? 'Go Taxi'}</Text>
                </View>
                <View style={styles.infoRow}>
                    <Text style={styles.infoLabel}>Monto acordado:</Text>
                    <Text style={styles.infoValue}>${quotedPrice ?? selectedType?.price ?? 0}</Text>
                </View>
                <View style={styles.infoRow}>
                    <Text style={styles.infoLabel}>Distancia estimada:</Text>
                    <Text style={styles.infoValue}>{distanceKm > 0 ? `${distanceKm} km` : '—'}</Text>
                </View>
                <View style={styles.infoRow}>
                    <Text style={styles.infoLabel}>Tiempo estimado:</Text>
                    <Text style={styles.infoValue}>{durationMin > 0 ? `${durationMin} min` : '—'}</Text>
                </View>

            </View>

            <View style={styles.infoSection}>
                <Text style={styles.sectionTitle}>Opciones adicionales</Text>
                {additionalOptions.map((option) => {
                    const isSelected = selectedAdditionalOptionIds.includes(option.id);

                    return (
                        <Pressable
                            key={option.id}
                            style={[styles.optionRow, isSelected && styles.optionRowSelected]}
                            onPress={() => onToggleAdditionalOption?.(option.id)}
                            accessibilityRole="button"
                            accessibilityState={{ selected: isSelected }}
                            accessibilityLabel={`${option.label}${isSelected ? ', activado' : ', desactivado'}`}
                        >
                            <IonIcons
                                name={option.iconName}
                                size={18}
                                color={isSelected ? '#0f766e' : '#555'}
                                style={{ marginRight: 8 }}
                            />
                            <Text style={styles.optionText}>{option.label}</Text>
                            <IonIcons
                                name={isSelected ? 'checkmark-circle' : 'ellipse-outline'}
                                size={18}
                                color={isSelected ? '#0f766e' : '#a3a3a3'}
                                style={styles.optionCheck}
                            />
                        </Pressable>
                    );
                })}
            </View>

            <Pressable
              onPress={onConfirm}
              disabled={isConfirming || quotedPrice == null}
              style={[styles.confirmButton, (isConfirming || quotedPrice == null) && { opacity: 0.5 }]}
            >
                <Text style={{color: 'white', fontWeight: 'bold'}}>
                    {isConfirming
                        ? 'Confirmando...'
                        : quotedPrice != null
                            ? `Confirmar ${selectedType?.type ?? 'Go Taxi'} por $${quotedPrice}`
                            : 'Esperando tarifa validada'}
                </Text>
            </Pressable>
        </BottomSheetScrollView>
    );
};
export default UberTypes;