import { mexicanStateCode } from '../../backend/src/validation/mexican-identity';

export type PostalPlace = {
  stateCode: string;
  state: string;
  municipality: string;
  city: string;
  colonies: string[];
};
type Catalog = {
  places: [string, string, string, string][];
  codes: Record<string, [number, string[]][]>;
};
let catalog: Catalog | undefined;
const loadCatalog = (): Catalog => {
  if (!catalog) catalog = require('../data/postal/mexico.json') as Catalog;
  return catalog;
};
export const normalizeAddressName = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleUpperCase('es')
    .replace(/[^A-Z0-9]/g, '');

export function lookupPostalCode(postalCode: string): PostalPlace[] {
  if (!/^\d{5}$/.test(postalCode)) return [];
  const data = loadCatalog();
  return (data.codes[postalCode] ?? []).map(([id, colonies]) => {
    const [stateCode, state, municipality, city] = data.places[id];
    return { stateCode, state, municipality, city, colonies };
  });
}

export function postalAddressIssues(
  value: {
    state: string;
    postalCode: string;
    addressLine1: string;
    addressLine2: string;
  },
  city?: string,
) {
  const issues: Partial<
    Record<
      'addressLine1' | 'addressLine2' | 'postalCode' | 'state' | 'city',
      string
    >
  > = {};
  if (
    value.addressLine1.trim() &&
    !/\d|\bS\s*\/?\s*N\b/i.test(value.addressLine1)
  )
    issues.addressLine1 =
      'Incluye el número de tu domicilio o escribe S/N si no tiene número.';
  if (!/^\d{5}$/.test(value.postalCode)) return issues;
  const places = lookupPostalCode(value.postalCode);
  if (!places.length) {
    issues.postalCode =
      'No encontramos este código postal en el catálogo. Revísalo en tu identificación; si es correcto, contacta a soporte para actualizarlo.';
    return issues;
  }
  const stateCode = mexicanStateCode(value.state);
  const statePlaces = places.filter(place => place.stateCode === stateCode);
  if (!statePlaces.length)
    issues.state =
      'El estado no corresponde al código postal. Revisa ambos datos.';
  const cityPlaces =
    city === undefined
      ? statePlaces
      : statePlaces.filter(place =>
          [place.city, place.municipality].some(
            name => normalizeAddressName(name) === normalizeAddressName(city),
          ),
        );
  if (city !== undefined && statePlaces.length && !cityPlaces.length)
    issues.city =
      'La ciudad o municipio no corresponde al código postal seleccionado.';
  const colony = normalizeAddressName(
    value.addressLine2.replace(/^col(?:onia)?[.\s]+/i, ''),
  );
  if (!colony)
    issues.addressLine2 = 'Selecciona la colonia o localidad de tu domicilio.';
  else if (
    !(cityPlaces.length ? cityPlaces : statePlaces).some(place =>
      place.colonies.some(name => normalizeAddressName(name) === colony),
    )
  )
    issues.addressLine2 =
      'La colonia no corresponde a este código postal y ciudad. Selecciónala de la lista.';
  return issues;
}
