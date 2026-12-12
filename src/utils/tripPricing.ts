const PRICE_CONFIG: Record<string, { base: number; perKm: number }> = {
  'Go Taxi': { base: 18, perKm: 0.8 },
  'Go Select': { base: 22, perKm: 1.0 },
  'Go Deluxe': { base: 30, perKm: 1.3 },
  'Go Crew': { base: 26, perKm: 1.15 },
  'Go Moto': { base: 10, perKm: 0.55 },
  'Go Green': { base: 20, perKm: 0.95 },
  // Legacy aliases
  UberX: { base: 18, perKm: 0.8 },
  Comfort: { base: 22, perKm: 1.0 },
  Black: { base: 30, perKm: 1.3 },
  XL: { base: 26, perKm: 1.15 },
  Moto: { base: 10, perKm: 0.55 },
  Green: { base: 20, perKm: 0.95 },
  UberXL: { base: 26, perKm: 1.15 },
};

const DURATION_MULTIPLIER: Record<string, number> = {
  'Go Taxi': 1.0,
  'Go Select': 1.0,
  'Go Deluxe': 1.05,
  'Go Crew': 1.1,
  'Go Moto': 0.85,
  'Go Green': 1.02,
  // Legacy aliases
  UberX: 1.0,
  Comfort: 1.0,
  Black: 1.05,
  XL: 1.1,
  Moto: 0.85,
  Green: 1.02,
  UberXL: 1.1,
};

export const calcDynamicPrice = (type: string, distanceKm: number): number => {
  const config = PRICE_CONFIG[type] ?? { base: 18, perKm: 0.8 };
  return Math.round(config.base + config.perKm * (distanceKm || 0));
};

export const calcDynamicDuration = (type: string, durationMin: number): number => {
  const multiplier = DURATION_MULTIPLIER[type] ?? 1.0;
  return Math.round((durationMin || 0) * multiplier);
};