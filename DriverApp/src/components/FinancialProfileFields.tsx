import React from 'react';
import { View, Text, TextInput, StyleSheet, Pressable, Modal, FlatList, Keyboard } from 'react-native';
import { State, City } from 'country-state-city';
import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import type { FinancialProfile } from '../types/financialProfile';

const fields: Array<{ key: keyof FinancialProfile; label: string; placeholder?: string; length: number }> = [
  { key: 'birthDate', label: 'Fecha de nacimiento', placeholder: 'AAAA-MM-DD', length: 10 },
  { key: 'rfc', label: 'RFC personal (13 caracteres)', length: 13 },
  { key: 'addressLine1', label: 'Calle y número de tu domicilio', length: 200 },
  { key: 'addressLine2', label: 'Colonia e interior (opcional)', length: 200 },
];
export const MEXICAN_STATES = ['Aguascalientes','Baja California','Baja California Sur','Campeche','Chiapas','Chihuahua','Ciudad de México','Coahuila','Colima','Durango','Estado de México','Guanajuato','Guerrero','Hidalgo','Jalisco','Michoacán','Morelos','Nayarit','Nuevo León','Oaxaca','Puebla','Querétaro','Quintana Roo','San Luis Potosí','Sinaloa','Sonora','Tabasco','Tamaulipas','Tlaxcala','Veracruz','Yucatán','Zacatecas'];
export function FinancialProfileFields({ value, onChange, city, onCityChange, disabled = false }: { value: FinancialProfile; onChange: (value: FinancialProfile) => void; city: string; onCityChange: (value: string) => void; disabled?: boolean }) {
  const [stateOpen, setStateOpen] = React.useState(false);
  const [cityOpen, setCityOpen] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const states = React.useMemo(() => State.getStatesOfCountry('MX').map(state => ({ ...state, name: ({ COA: 'Coahuila', MIC: 'Michoacán', VER: 'Veracruz' } as Record<string, string>)[state.isoCode] || state.name })), []);
  const selectedState = states.find(state => state.name === value.state || state.isoCode === value.state);
  const cities = React.useMemo(() => selectedState ? [...new Set(City.getCitiesOfState('MX', selectedState.isoCode).map(item => item.name))].sort((a, b) => a.localeCompare(b, 'es')) : [], [selectedState]);
  const normalize = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const options = (stateOpen ? states.map(state => state.name) : cities).filter(name => normalize(name).includes(normalize(query)));
  const closeSelector = () => { setStateOpen(false); setCityOpen(false); setQuery(''); };
  const openBirthDatePicker = () => {
    if (disabled) return;
    Keyboard.dismiss();
    const maximum = new Date();
    maximum.setHours(0, 0, 0, 0);
    maximum.setFullYear(maximum.getFullYear() - 18);
    const current = /^\d{4}-\d{2}-\d{2}$/.test(value.birthDate) ? new Date(`${value.birthDate}T12:00:00`) : maximum;
    DateTimePickerAndroid.open({
      value: Number.isNaN(current.getTime()) ? maximum : current,
      mode: 'date',
      minimumDate: new Date(1900, 0, 1),
      maximumDate: maximum,
      onChange: (event, date) => {
        if (event.type !== 'set' || !date) return;
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        onChange({ ...value, birthDate: `${year}-${month}-${day}` });
      },
    });
  };
  return <View style={styles.group}>
    <Text style={styles.hint}>Usaremos estos datos de tu expediente para verificar tu identidad y habilitar tus depósitos.</Text>
    {fields.map(field => <View key={field.key} style={styles.field}>
      <Text style={styles.label}>{field.label}</Text>
      {field.key === 'birthDate' ? <Pressable testID="financial-birthDate" accessibilityRole="button" accessibilityLabel={field.label} disabled={disabled} onPress={openBirthDatePicker} style={styles.input}><Text style={styles.optionText}>{value.birthDate ? value.birthDate.split('-').reverse().join('/') : 'Selecciona tu fecha'}</Text></Pressable> : <TextInput testID={`financial-${field.key}`} accessibilityLabel={field.label} value={value[field.key]} editable={!disabled}
        maxLength={field.length} placeholder={field.placeholder} placeholderTextColor="#777"
        autoCapitalize={field.key === 'rfc' ? 'characters' : 'words'} autoCorrect={false}
        keyboardType="default"
        onChangeText={text => onChange({ ...value, [field.key]: field.key === 'rfc' ? text.toUpperCase() : text })}
        style={styles.input} />}
    </View>)}
    <View style={styles.field}><Text style={styles.label}>Estado</Text><Pressable testID="financial-state" accessibilityRole="button" accessibilityLabel="Estado" disabled={disabled} onPress={() => { Keyboard.dismiss(); setQuery(''); setStateOpen(true); }} style={styles.input}><Text style={styles.optionText}>{value.state || 'Selecciona tu estado'}</Text></Pressable></View>
    <View style={styles.field}><Text style={styles.label}>Ciudad</Text><Pressable testID="financial-city" accessibilityRole="button" accessibilityLabel="Ciudad" disabled={disabled || !selectedState} onPress={() => { Keyboard.dismiss(); setQuery(''); setCityOpen(true); }} style={styles.input}><Text style={styles.optionText}>{city || (selectedState ? 'Selecciona tu ciudad' : 'Selecciona primero el estado')}</Text></Pressable></View>
    <View style={styles.field}><Text style={styles.label}>Código postal</Text><TextInput testID="financial-postalCode" accessibilityLabel="Código postal" value={value.postalCode} editable={!disabled} maxLength={5} keyboardType="number-pad" onChangeText={text => onChange({ ...value, postalCode: text.replace(/\D/g, '').slice(0, 5) })} style={styles.input} /></View>
    <Modal visible={stateOpen || cityOpen} transparent animationType="slide" onRequestClose={closeSelector}><View style={styles.modal}><View style={[styles.sheet, { height: '75%' }]}>
      <Text style={styles.label}>{stateOpen ? 'Selecciona tu estado' : `Ciudades de ${value.state}`}</Text>
      <TextInput accessibilityLabel="Buscar" placeholder="Buscar" value={query} onChangeText={setQuery} style={styles.input} />
      <FlatList data={options} keyboardShouldPersistTaps="handled" keyExtractor={name => name} ListEmptyComponent={<Text style={styles.hint}>No se encontraron ciudades en el catálogo para esta búsqueda.</Text>} renderItem={({ item }) => <Pressable accessibilityRole="button" style={styles.option} onPress={() => { if (stateOpen) { if (item !== value.state) onCityChange(''); onChange({ ...value, state: item }); } else { onCityChange(item); } closeSelector(); }}><Text style={styles.optionText}>{item}</Text></Pressable>} />
      <Pressable accessibilityRole="button" onPress={closeSelector} style={styles.option}><Text style={styles.label}>Cerrar</Text></Pressable>
    </View></View></Modal>
  </View>;
}
const styles = StyleSheet.create({ group: { gap: 14 }, field: { gap: 6 }, label: { color: '#292929', fontSize: 14, fontWeight: '600' }, hint: { color: '#686868', fontSize: 13, lineHeight: 19 }, input: { minHeight: 48, borderWidth: 1, borderColor: '#dedbd6', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, color: '#181818', backgroundColor: '#fff', justifyContent: 'center' }, modal: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,.35)' }, sheet: { maxHeight: '75%', backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, gap: 12 }, option: { paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: '#eee' }, optionText: { fontSize: 16, color: '#181818' } });
