import { VehicleTier } from '../types';

export const CANONICAL_DRIVER_SERVICES = [
  'Go Taxi',
  'Go Select',
  'Go Deluxe',
  'Go Crew',
  'Go Green',
] as const satisfies readonly VehicleTier[];

type ServiceConfig = {
  label: string;
  desc: string;
  multiplier: number;
  icon: string;
  color: string;
  image: any;
};

export const SERVICE_TIER_CONFIG: Record<VehicleTier, ServiceConfig> = {
  'Go Taxi': {
    label: 'Go Taxi',
    desc: 'Taxi local regular con respaldo, monitoreo y seguridad de la plataforma.',
    multiplier: 1.0,
    icon: 'car-outline',
    color: '#D97706',
    image: require('../assets/images/car_taxi.png'),
  },
  'Go Select': {
    label: 'Go Select',
    desc: 'Autos recientes con mayor espacio y una experiencia mas comoda.',
    multiplier: 1.15,
    icon: 'sparkles-outline',
    color: '#0284C7',
    image: require('../assets/images/car_lite.png'),
  },
  'Go Deluxe': {
    label: 'Go Deluxe',
    desc: 'Viajes premium en vehiculos de gama alta con conductores certificados.',
    multiplier: 1.35,
    icon: 'star-outline',
    color: '#1C1C1E',
    image: require('../assets/images/car_lux.png'),
  },
  'Go Crew': {
    label: 'Go Crew',
    desc: 'Vehiculos amplios para grupos, familias o equipos de trabajo.',
    multiplier: 1.25,
    icon: 'people-outline',
    color: '#4F46E5',
    image: require('../assets/images/car_crew.png'),
  },
  'Go Green': {
    label: 'Go Green',
    desc: 'Viajes sustentables en vehiculos electricos o hibridos.',
    multiplier: 1.1,
    icon: 'leaf-outline',
    color: '#059669',
    image: require('../assets/images/car_green.png'),
  },
};

const SERVICE_ALIASES: Record<string, VehicleTier> = {
  gotaxi: 'Go Taxi',
  taxi: 'Go Taxi',
  uberx: 'Go Taxi',
  lite: 'Go Taxi',
  golite: 'Go Taxi',
  moto: 'Go Taxi',
  gomoto: 'Go Taxi',
  goselect: 'Go Select',
  select: 'Go Select',
  comfort: 'Go Select',
  gocomfort: 'Go Select',
  godeluxe: 'Go Deluxe',
  deluxe: 'Go Deluxe',
  black: 'Go Deluxe',
  goblack: 'Go Deluxe',
  golux: 'Go Deluxe',
  lux: 'Go Deluxe',
  gocrew: 'Go Crew',
  crew: 'Go Crew',
  xl: 'Go Crew',
  goxl: 'Go Crew',
  uberxl: 'Go Crew',
  gogreen: 'Go Green',
  green: 'Go Green',
};

const SERVICE_QUERY_ALIASES: Record<VehicleTier, string[]> = {
  'Go Taxi': ['Go Taxi', 'Taxi', 'UberX', 'LITE', 'Lite', 'Go Lite', 'MOTO', 'Moto', 'Go Moto'],
  'Go Select': ['Go Select', 'Select', 'COMFORT', 'Comfort', 'Go Comfort'],
  'Go Deluxe': ['Go Deluxe', 'Deluxe', 'BLACK', 'Black', 'Go Black', 'Go Lux'],
  'Go Crew': ['Go Crew', 'Crew', 'XL', 'Go XL', 'UberXL'],
  'Go Green': ['Go Green', 'GREEN', 'Green'],
};

export const normalizeServiceTypeKey = (value?: string | null): string =>
  (value ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');

export const normalizeServiceType = (value?: string | null): VehicleTier | null => {
  const key = normalizeServiceTypeKey(value);
  if (!key) return null;
  return SERVICE_ALIASES[key] ?? null;
};

export const serviceAliasesFor = (service?: string | null): string[] => {
  const canonical = normalizeServiceType(service);
  if (!canonical) return [];

  return Array.from(new Set(SERVICE_QUERY_ALIASES[canonical]));
};

export const isKnownServiceType = (value?: string | null): boolean =>
  normalizeServiceType(value) != null;

export const isOrderCompatible = (driverService: string, orderType: string): boolean => {
  const normalizedDriverService = normalizeServiceType(driverService);
  const normalizedOrderService = normalizeServiceType(orderType);
  if (!normalizedDriverService || !normalizedOrderService) return false;
  return normalizedDriverService === normalizedOrderService;
};
