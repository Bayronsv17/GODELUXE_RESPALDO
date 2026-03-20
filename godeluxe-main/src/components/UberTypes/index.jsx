import React from "react";
import { View, Text, Pressable} from "react-native";
import { BottomSheetScrollView } from '@gorhom/bottom-sheet';
import styles from "./styles";
import UberTypeRow from "../UberTypeRow";

import typesData from '../../assets/data/types';

// Multiplicadores de precio por tipo de coche
const PRICE_CONFIG = {
  UberX:   { base: 18, perKm: 0.8 },
  Comfort:  { base: 22, perKm: 1.0 },
  UberXL:   { base: 28, perKm: 1.2 },
};

// Multiplicadores de duración por tipo (Comfort = más rápido)
const DURATION_MULTIPLIER = {
  UberX:   1.0,
  Comfort:  0.9,
  UberXL:   1.05,
};

const calcDynamicPrice = (type, distanceKm) => {
  const cfg = PRICE_CONFIG[type] ?? { base: 18, perKm: 0.8 };
  return Math.round(cfg.base + cfg.perKm * (distanceKm || 0));
};

const calcDynamicDuration = (type, durationMin) => {
  const mult = DURATION_MULTIPLIER[type] ?? 1.0;
  return Math.round((durationMin || 0) * mult);
};

const UberTypes = ({ onConfirm, isConfirming = false, distanceKm = 0, durationMin = 0, selectedTypeId = null, onSelectType }) => {
    return(
        <BottomSheetScrollView contentContainerStyle={styles.contentContainer}>
            {typesData.map((type) => {
              const dynPrice    = calcDynamicPrice(type.type, distanceKm);
              const dynDuration = calcDynamicDuration(type.type, durationMin);
              return (
                <UberTypeRow
                  key={type.id}
                  type={type}
                  isSelected={selectedTypeId === type.id}
                  onPress={() => onSelectType?.(type.id)}
                  dynamicPrice={dynPrice}
                  dynamicDuration={dynDuration}
                />
              );
            })}

            <View style={styles.infoSection}>
                <Text style={styles.sectionTitle}>Detalles del viaje</Text>
                <View style={styles.infoRow}>
                    <Text style={styles.infoLabel}>Distancia estimada:</Text>
                    <Text style={styles.infoValue}>{distanceKm > 0 ? `${distanceKm} km` : '—'}</Text>
                </View>
                <View style={styles.infoRow}>
                    <Text style={styles.infoLabel}>Tiempo estimado:</Text>
                    <Text style={styles.infoValue}>{durationMin > 0 ? `${durationMin} min` : '—'}</Text>
                </View>
                <View style={styles.infoRow}>
                    <Text style={styles.infoLabel}>Método de pago:</Text>
                    <Text style={styles.infoValue}>Visa •••• 4242</Text>
                </View>
            </View>

            <View style={styles.infoSection}>
                <Text style={styles.sectionTitle}>Opciones adicionales</Text>
                <View style={styles.optionRow}>
                    <Text style={styles.optionText}>🎵 Seleccionar música</Text>
                </View>
                <View style={styles.optionRow}>
                    <Text style={styles.optionText}>❄️ Aire acondicionado</Text>
                </View>
                <View style={styles.optionRow}>
                    <Text style={styles.optionText}>📦 Espacio para equipaje</Text>
                </View>
            </View>

            <Pressable
              onPress={onConfirm}
              disabled={isConfirming}
              style={[styles.confirmButton, isConfirming && { opacity: 0.6 }]}
            >
                <Text style={{color: 'white', fontWeight: 'bold'}}>
                  {isConfirming ? 'Confirmando...' : 'Confirmar'}
                </Text>
            </Pressable>
        </BottomSheetScrollView>
    );
};
export default UberTypes;