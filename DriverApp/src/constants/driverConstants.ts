import { VehicleTier } from '../types';

export const TIER_MOCK_DATA: Record<VehicleTier, { label: string; desc: string; multiplier: number; icon: string; color: string }> = {
  LITE:    { label: 'Go Lite',    desc: 'Viajes económicos y eficientes',            multiplier: 1.0, icon: 'car-outline',     color: '#3A86FF' },
  COMFORT: { label: 'Go Comfort', desc: 'Autos recientes con mayor espacio',         multiplier: 1.3, icon: 'leaf-outline',    color: '#06D6A0' },
  BLACK:   { label: 'Go Black',   desc: 'Servicio de lujo y alta gama',              multiplier: 1.8, icon: 'star-outline',    color: '#1C1C1E' },
  XL:      { label: 'Go XL',      desc: 'Vehículos para grupos de hasta 6 personas', multiplier: 1.5, icon: 'people-outline',  color: '#FFBE0B' },
  MOTO:    { label: 'Go Moto',    desc: 'Traslados rápidos en moto',                 multiplier: 0.8, icon: 'bicycle-outline', color: '#EF476F' },
  GREEN:   { label: 'Go Green',   desc: 'Vehículos eléctricos o híbridos',           multiplier: 1.2, icon: 'flash-outline',   color: '#2ECC71' },
};

/**
 * Qué tipos de órdenes puede aceptar cada tier de conductor.
 * Un conductor de tier superior puede tomar viajes de menor categoría.
 * Un conductor de tier inferior NO puede tomar viajes de mayor categoría.
 */
export const TIER_COMPATIBILITY: Record<VehicleTier, VehicleTier[]> = {
  LITE:    ['LITE'],
  COMFORT: ['LITE', 'COMFORT'],
  BLACK:   ['LITE', 'COMFORT', 'BLACK', 'XL', 'GREEN'],
  XL:      ['LITE', 'XL'],
  MOTO:    ['MOTO'],
  GREEN:   ['LITE', 'GREEN'],
};

/**
 * Verifica si un conductor con el tier dado puede aceptar una orden del tipo especificado.
 * @param driverTier  Tier del conductor (ej. 'BLACK')
 * @param orderType   Tipo de la orden en el schema (ej. 'GO LITE', 'LITE', 'Go Lite')
 *
 * Fail-open: si el tipo de la orden no coincide con ningún tier conocido,
 * se deja pasar (true) para no bloquear órdenes con formatos inesperados.
 */
export const isOrderCompatible = (driverTier: VehicleTier, orderType: string): boolean => {
  // Normalizar: "GO LITE" → "LITE", "Go Black" → "BLACK", "GODELUXE" → "DELUXE"
  const normalized = orderType.toUpperCase().replace(/\s+/g, '').replace(/^GO/, '');

  const allKnownTiers: VehicleTier[] = ['LITE', 'COMFORT', 'BLACK', 'XL', 'MOTO', 'GREEN'];

  // Si el tipo no se reconoce como ningún tier conocido → fail-open (dejar pasar)
  const isKnownTier = allKnownTiers.some(t => normalized === t || normalized.includes(t));
  if (!isKnownTier) {
    console.log(`[isOrderCompatible] Tipo '${orderType}' no reconocido como tier → permitido (fail-open)`);
    return true;
  }

  const compatible = TIER_COMPATIBILITY[driverTier] ?? (['LITE'] as VehicleTier[]);
  return compatible.some(tier => normalized === tier || normalized.includes(tier));
};

