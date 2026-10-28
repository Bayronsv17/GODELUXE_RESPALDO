import React from 'react';
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  Pressable,
  Modal,
  FlatList,
  Keyboard,
} from 'react-native';
import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import Icon from 'react-native-vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { FinancialProfile } from '../types/financialProfile';
import {
  financialProfileIssues,
  normalizeRfc,
} from '../types/financialProfile';
import {
  lookupPostalCode,
  normalizeAddressName,
} from '../utils/mexicanPostalAddress';
import { mexicanStateCode } from '../../backend/src/validation/mexican-identity';

export const MEXICAN_STATES = [
  'Aguascalientes',
  'Baja California',
  'Baja California Sur',
  'Campeche',
  'Chiapas',
  'Chihuahua',
  'Ciudad de México',
  'Coahuila',
  'Colima',
  'Durango',
  'Estado de México',
  'Guanajuato',
  'Guerrero',
  'Hidalgo',
  'Jalisco',
  'Michoacán',
  'Morelos',
  'Nayarit',
  'Nuevo León',
  'Oaxaca',
  'Puebla',
  'Querétaro',
  'Quintana Roo',
  'San Luis Potosí',
  'Sinaloa',
  'Sonora',
  'Tabasco',
  'Tamaulipas',
  'Tlaxcala',
  'Veracruz',
  'Yucatán',
  'Zacatecas',
];
type Props = {
  value: FinancialProfile;
  onChange: (value: FinancialProfile) => void;
  curp?: string;
  city: string;
  onCityChange: (value: string) => void;
  disabled?: boolean;
};
type AddressField = keyof FinancialProfile | 'city';
type Selector = 'state' | 'city' | 'addressLine2';

export function FinancialProfileFields({
  value,
  onChange,
  curp,
  city,
  onCityChange,
  disabled = false,
}: Props) {
  const insets = useSafeAreaInsets();
  const issues = financialProfileIssues(value, { curp, city });
  const [touched, setTouched] = React.useState<
    Partial<Record<AddressField, boolean>>
  >({});
  const [selector, setSelector] = React.useState<Selector | null>(null);
  const [query, setQuery] = React.useState('');
  const places = React.useMemo(
    () => lookupPostalCode(value.postalCode),
    [value.postalCode],
  );
  const statePlaces = places.filter(
    place => place.stateCode === mexicanStateCode(value.state),
  );
  const cityPlaces = statePlaces.filter(place =>
    [place.city, place.municipality].some(
      name => normalizeAddressName(name) === normalizeAddressName(city),
    ),
  );
  const cities = [...new Set(statePlaces.map(place => place.city))].sort(
    (a, b) => a.localeCompare(b, 'es'),
  );
  const colonies = [
    ...new Set(cityPlaces.flatMap(place => place.colonies)),
  ].sort((a, b) => a.localeCompare(b, 'es'));
  const options = (
    selector === 'state'
      ? MEXICAN_STATES
      : selector === 'city'
      ? cities
      : colonies
  ).filter(name =>
    normalizeAddressName(name).includes(normalizeAddressName(query)),
  );
  const fieldError = (field: AddressField) => {
    const content = field === 'city' ? city : value[field];
    return issues[field] && (touched[field] || content) ? (
      <Text
        testID={`financial-${field}-error`}
        accessibilityRole="alert"
        style={styles.error}
      >
        {issues[field]}
      </Text>
    ) : null;
  };
  const openSelector = (field: Selector) => {
    Keyboard.dismiss();
    setTouched(previous => ({ ...previous, [field]: true }));
    setQuery('');
    setSelector(field);
  };
  const closeSelector = () => {
    setSelector(null);
    setQuery('');
  };
  const selectOption = (item: string) => {
    if (selector === 'state') {
      const changed = mexicanStateCode(item) !== mexicanStateCode(value.state);
      onChange({
        ...value,
        state: item,
        ...(changed ? { postalCode: '', addressLine2: '' } : {}),
      });
      if (changed) onCityChange('');
    } else if (selector === 'city') {
      onCityChange(item);
      if (normalizeAddressName(item) !== normalizeAddressName(city))
        onChange({ ...value, addressLine2: '' });
    } else if (selector === 'addressLine2')
      onChange({ ...value, addressLine2: item });
    closeSelector();
  };
  const changePostalCode = (text: string) => {
    const postalCode = text.replace(/\D/g, '').slice(0, 5);
    if (postalCode === value.postalCode) return;
    const nextPlaces = lookupPostalCode(postalCode);
    const nextStates = [...new Set(nextPlaces.map(place => place.state))];
    const nextCities = [...new Set(nextPlaces.map(place => place.city))];
    onChange({
      ...value,
      postalCode,
      state: nextStates.length === 1 ? nextStates[0] : '',
      addressLine2: '',
    });
    onCityChange(nextCities.length === 1 ? nextCities[0] : '');
  };
  const openBirthDatePicker = () => {
    Keyboard.dismiss();
    const maximum = new Date();
    maximum.setHours(0, 0, 0, 0);
    maximum.setFullYear(maximum.getFullYear() - 18);
    const current = /^\d{4}-\d{2}-\d{2}$/.test(value.birthDate)
      ? new Date(`${value.birthDate}T12:00:00`)
      : maximum;
    DateTimePickerAndroid.open({
      value: Number.isNaN(current.getTime()) ? maximum : current,
      mode: 'date',
      minimumDate: new Date(1900, 0, 1),
      maximumDate: maximum,
      onChange: (event, date) => {
        if (event.type !== 'set' || !date) return;
        setTouched(previous => ({ ...previous, birthDate: true }));
        onChange({
          ...value,
          birthDate: `${date.getFullYear()}-${String(
            date.getMonth() + 1,
          ).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`,
        });
      },
    });
  };
  const selectorField = (
    field: Selector,
    label: string,
    content: string,
    placeholder: string,
    unavailable = false,
  ) => (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <Pressable
        testID={`financial-${field}`}
        accessibilityRole="button"
        accessibilityLabel={label}
        disabled={disabled || unavailable}
        onPress={() => openSelector(field)}
        style={[styles.input, styles.select, unavailable && styles.unavailable]}
      >
        <Text
          style={[
            styles.optionText,
            styles.flex,
            !content && styles.placeholder,
          ]}
        >
          {content || placeholder}
        </Text>
        <Icon name="chevron-down" size={18} color="#757575" />
      </Pressable>
      {fieldError(field)}
    </View>
  );

  return (
    <View style={styles.group}>
      <Text style={styles.hint}>
        Usa tus datos personales y el domicilio de tu identificación. El código
        postal determina las ciudades y colonias disponibles.
      </Text>
      <View style={styles.field}>
        <Text style={styles.label}>Fecha de nacimiento</Text>
        <Pressable
          testID="financial-birthDate"
          accessibilityRole="button"
          accessibilityLabel="Fecha de nacimiento"
          disabled={disabled}
          onPress={openBirthDatePicker}
          style={styles.input}
        >
          <Text style={styles.optionText}>
            {value.birthDate
              ? value.birthDate.split('-').reverse().join('/')
              : 'Selecciona tu fecha'}
          </Text>
        </Pressable>
        {fieldError('birthDate')}
      </View>
      <View style={styles.field}>
        <Text style={styles.label}>RFC personal (13 caracteres)</Text>
        <TextInput
          testID="financial-rfc"
          accessibilityLabel="RFC personal (13 caracteres)"
          value={value.rfc}
          editable={!disabled}
          maxLength={40}
          autoCapitalize="characters"
          autoCorrect={false}
          onBlur={() => setTouched(previous => ({ ...previous, rfc: true }))}
          onChangeText={text => onChange({ ...value, rfc: normalizeRfc(text) })}
          style={styles.input}
        />
        <Text style={styles.hint}>
          Cópialo de tu constancia de situación fiscal del SAT. No uses tu CURP
          ni un RFC genérico.
        </Text>
        {fieldError('rfc')}
      </View>
      <Text style={styles.sectionTitle}>Tu domicilio</Text>
      <View style={styles.field}>
        <Text style={styles.label}>Código postal</Text>
        <TextInput
          testID="financial-postalCode"
          accessibilityLabel="Código postal"
          value={value.postalCode}
          editable={!disabled}
          maxLength={5}
          keyboardType="number-pad"
          placeholder="5 dígitos"
          placeholderTextColor="#777"
          onBlur={() =>
            setTouched(previous => ({ ...previous, postalCode: true }))
          }
          onChangeText={changePostalCode}
          style={styles.input}
        />
        {fieldError('postalCode')}
        {!!places.length && !value.addressLine2 && (
          <Text style={styles.hint}>
            Selecciona tu colonia para completar el domicilio.
          </Text>
        )}
      </View>
      {selectorField(
        'state',
        'Estado',
        MEXICAN_STATES.find(
          name => mexicanStateCode(name) === mexicanStateCode(value.state),
        ) || value.state,
        'Se completa con tu código postal',
      )}
      {selectorField(
        'city',
        'Ciudad o municipio',
        city,
        'Ingresa primero tu código postal',
        !cities.length,
      )}
      {selectorField(
        'addressLine2',
        'Colonia o localidad',
        value.addressLine2,
        city ? 'Selecciona tu colonia' : 'Selecciona primero tu ciudad',
        !colonies.length,
      )}
      <View style={styles.field}>
        <Text style={styles.label}>Calle y número de tu domicilio</Text>
        <TextInput
          testID="financial-addressLine1"
          accessibilityLabel="Calle y número de tu domicilio"
          value={value.addressLine1}
          editable={!disabled}
          maxLength={200}
          autoCapitalize="words"
          autoCorrect={false}
          placeholder="Ej. Avenida Reforma 123, interior 2"
          placeholderTextColor="#777"
          onBlur={() =>
            setTouched(previous => ({ ...previous, addressLine1: true }))
          }
          onChangeText={text => onChange({ ...value, addressLine1: text })}
          style={styles.input}
        />
        <Text style={styles.hint}>
          Incluye el número exterior y el interior, si tienes. Si no tiene
          número, escribe S/N.
        </Text>
        {fieldError('addressLine1')}
      </View>
      <Modal
        visible={selector !== null}
        transparent
        animationType="slide"
        onRequestClose={closeSelector}
      >
        <View style={styles.modal}>
          <Pressable
            accessibilityLabel="Cerrar selector"
            onPress={closeSelector}
            style={StyleSheet.absoluteFill}
          />
          <View
            style={[
              styles.sheet,
              { paddingBottom: Math.max(insets.bottom, 16) },
            ]}
          >
            <View style={styles.handle} />
            <Text style={styles.sectionTitle}>
              {selector === 'state'
                ? 'Selecciona tu estado'
                : selector === 'city'
                ? 'Selecciona tu ciudad o municipio'
                : 'Selecciona tu colonia'}
            </Text>
            <TextInput
              accessibilityLabel="Buscar"
              placeholder="Buscar"
              placeholderTextColor="#777"
              value={query}
              onChangeText={setQuery}
              style={styles.input}
            />
            <FlatList
              data={options}
              keyboardShouldPersistTaps="handled"
              keyExtractor={name => name}
              ListEmptyComponent={
                <Text style={styles.hint}>
                  No hay coincidencias. Revisa el código postal o tu búsqueda.
                </Text>
              }
              renderItem={({ item }) => (
                <Pressable
                  accessibilityRole="button"
                  style={styles.option}
                  onPress={() => selectOption(item)}
                >
                  <Text style={styles.optionText}>{item}</Text>
                </Pressable>
              )}
            />
            <Pressable
              accessibilityRole="button"
              onPress={closeSelector}
              style={styles.close}
            >
              <Text style={styles.label}>Cerrar</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}
const styles = StyleSheet.create({
  group: { gap: 14 },
  field: { gap: 6 },
  label: { color: '#292929', fontSize: 14, fontWeight: '600' },
  hint: { color: '#686868', fontSize: 13, lineHeight: 19 },
  error: { color: '#a12622', fontSize: 13, lineHeight: 19 },
  input: {
    minHeight: 50,
    borderWidth: 1,
    borderColor: '#dedbd6',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    color: '#181818',
    backgroundColor: '#fff',
    justifyContent: 'center',
  },
  select: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  unavailable: { backgroundColor: '#f7f7f7' },
  placeholder: { color: '#777' },
  flex: { flex: 1 },
  sectionTitle: { fontSize: 18, fontWeight: '700', color: '#181818' },
  modal: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,.4)',
  },
  sheet: {
    height: '70%',
    backgroundColor: '#fff',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: 20,
    gap: 14,
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#d1d1d1',
    alignSelf: 'center',
    marginBottom: 4,
  },
  option: {
    paddingVertical: 17,
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  optionText: { fontSize: 16, color: '#181818' },
  close: { padding: 14, alignItems: 'center' },
});
