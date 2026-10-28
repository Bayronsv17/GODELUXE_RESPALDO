import {
  lookupPostalCode,
  postalAddressIssues,
} from '../src/utils/mexicanPostalAddress';
import { isFinancialProfileComplete } from '../src/types/financialProfile';

const address = {
  state: 'Nayarit',
  postalCode: '63923',
  addressLine1: 'Calle Encino 25',
  addressLine2: 'Benito Juárez',
};
test('63923 includes the correct Nayarit municipality and colony', () => {
  expect(lookupPostalCode('63923')).toEqual([
    expect.objectContaining({
      state: 'Nayarit',
      stateCode: 'NAY',
      municipality: 'Ahuacatlán',
      city: 'Ahuacatlán',
      colonies: expect.arrayContaining(['Benito Juárez']),
    }),
  ]);
  expect(postalAddressIssues(address, 'Ahuacatlán')).toEqual({});
});
test.each(['Nayarit', 'NAY', 'nayarit'])(
  'accepts %s and accent differences',
  state => {
    expect(
      postalAddressIssues(
        { ...address, state, addressLine2: 'Col. Benito Juarez' },
        'Ahuacatlan',
      ),
    ).toEqual({});
  },
);
test.each([
  [{ state: 'Jalisco' }, 'Ahuacatlán', 'state'],
  [{}, 'Tepic', 'city'],
  [{ addressLine2: 'Tepic Centro' }, 'Ahuacatlán', 'addressLine2'],
  [{ addressLine2: '' }, 'Ahuacatlán', 'addressLine2'],
  [{ postalCode: '00000' }, 'Ahuacatlán', 'postalCode'],
  [{ addressLine1: 'Calle Encino' }, 'Ahuacatlán', 'addressLine1'],
])(
  'blocks a mismatched or missing address field %j',
  (override, city, field) => {
    const value = { ...address, ...override };
    expect(postalAddressIssues(value, city)).toHaveProperty(field);
    expect(
      isFinancialProfileComplete(
        { ...value, birthDate: '1990-01-01', rfc: 'GARC900101AB3' },
        'GARC900101MNTBRC08',
        city,
      ),
    ).toBe(false);
  },
);
test('allows S/N and checks CDMX municipalities against their postal code', () => {
  expect(
    postalAddressIssues(
      { ...address, addressLine1: 'Calle Encino S/N' },
      'Ahuacatlán',
    ),
  ).toEqual({});
  const mexicoCity = {
    ...address,
    postalCode: '06700',
    state: 'Ciudad de México',
    addressLine2: 'Roma Norte',
  };
  expect(postalAddressIssues(mexicoCity, 'Cuauhtémoc')).toEqual({});
  expect(postalAddressIssues(mexicoCity, 'Álvaro Obregón')).toHaveProperty(
    'city',
  );
});
test('the catalog covers all 32 Mexican states and preserves leading zeroes', () => {
  const data = require('../src/data/postal/mexico.json');
  expect(new Set(data.places.map((place: string[]) => place[0])).size).toBe(32);
  expect(lookupPostalCode('01000')[0]).toEqual(
    expect.objectContaining({
      state: 'Ciudad de México',
      colonies: ['San Ángel'],
    }),
  );
  expect(lookupPostalCode('1000')).toEqual([]);
});
