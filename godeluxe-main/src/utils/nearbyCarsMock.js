/**
 * nearbyCarsMock — Genera coches simulados alrededor de una coordenada.
 *
 * performance.md: sin cálculos en render — se llama con useMemo en HomeScreen.
 * Reemplazar por llamada a /drivers/nearby?lat=&lng=&radius= cuando haya backend.
 *
 * @param {number} latitude
 * @param {number} longitude
 * @param {number} [count=5]
 * @returns {Array<{id: string, latitude: number, longitude: number, heading: number, type: string}>}
 */
export const generateNearbyCars = (latitude, longitude, count = 5) => {
  const types = ['UberX', 'UberBlack', 'UberXL', 'Comfort', 'UberX'];
  // ~0.004 grado ≈ 400 m — caben dentro de delta 0.012
  const maxOffset = 0.004;

  return Array.from({ length: count }, (_, i) => ({
    id: `nearby-car-${i}`,
    latitude:  latitude  + (Math.random() - 0.5) * maxOffset,
    longitude: longitude + (Math.random() - 0.5) * maxOffset,
    heading:   Math.random() * 360,
    type:      types[i % types.length],
  }));
};
