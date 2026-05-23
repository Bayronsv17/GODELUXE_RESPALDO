/**
 * Constantes de tarifa. Cambiar aquí afecta todos los cálculos.
 */
export const BASE_FARE = 25.0;      // Tarifa base en MXN
export const RATE_PER_KM = 12.0;    // Tarifa por km en MXN

/**
 * Calcula la tarifa estimada de un viaje.
 * @param distanceKm Distancia en kilómetros
 * @param earningsMultiplier Multiplicador del conductor (según tier)
 */
export const calculateFare = (distanceKm: number, earningsMultiplier: number): number => {
    return (BASE_FARE + distanceKm * RATE_PER_KM) * earningsMultiplier;
};

/**
 * Calcula la tarifa estimada usando coordenadas (para historial).
 * Usa distancia euclidiana aproximada (rápido, no para producción con GPS real).
 */
export const estimateFareFromCoords = (
    originLat: number,
    originLon: number,
    destLat: number,
    destLon: number,
    earningsMultiplier: number,
): number => {
    const dx = originLon - destLon;
    const dy = originLat - destLat;
    const distanceKm = Math.sqrt(dx * dx + dy * dy) * 111;
    return calculateFare(distanceKm, earningsMultiplier);
};
