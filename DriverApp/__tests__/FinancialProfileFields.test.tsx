import React from 'react';
import Renderer, { act } from 'react-test-renderer';
import { FlatList } from 'react-native';
import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { FinancialProfileFields } from '../src/components/FinancialProfileFields';
import { emptyFinancialProfile } from '../src/types/financialProfile';
import { isFinancialProfileComplete } from '../src/types/financialProfile';

jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top:0,right:0,bottom:24,left:0})}));

jest.mock('@react-native-community/datetimepicker', () => ({ DateTimePickerAndroid: { open: jest.fn() } }));

test('postal changes fill the full state and city, clear stale colony, and offer matching colonies', () => {
  let tree!: Renderer.ReactTestRenderer;
  const onChange = jest.fn();
  const onCityChange = jest.fn();
  const previous = {...emptyFinancialProfile(),state:'Jalisco',postalCode:'44100',addressLine2:'Guadalajara Centro'};
  act(() => {tree = Renderer.create(<FinancialProfileFields value={previous} city="Guadalajara" onChange={onChange} onCityChange={onCityChange} />);});
  act(() => tree.root.findByProps({testID:'financial-postalCode'}).props.onChangeText('63923'));
  const next = onChange.mock.calls[0][0];
  expect(next).toEqual(expect.objectContaining({state:'Nayarit',postalCode:'63923',addressLine2:''}));
  expect(onCityChange).toHaveBeenCalledWith('Ahuacatlán');
  act(() => tree.update(<FinancialProfileFields value={next} city="Ahuacatlán" onChange={onChange} onCityChange={onCityChange} />));
  act(() => tree.root.findByProps({testID:'financial-addressLine2'}).props.onPress());
  const list = tree.root.findByType(FlatList);
  expect(list.props.data).toEqual(['Benito Juárez','La Otra Banda']);
  act(() => list.props.renderItem({item:'Benito Juárez'}).props.onPress());
  expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({addressLine2:'Benito Juárez'}));
  act(() => tree.unmount());
});

test('flags an existing mismatched address without silently overwriting it', () => {
  const onChange = jest.fn();
  let tree!: Renderer.ReactTestRenderer;
  const value = {...emptyFinancialProfile(),postalCode:'63923',state:'Jalisco',addressLine2:'Tepic Centro'};
  act(() => {tree = Renderer.create(<FinancialProfileFields value={value} city="Tepic" onChange={onChange} onCityChange={jest.fn()} />);});
  expect(tree.root.findByProps({testID:'financial-state-error'}).props.children).toContain('no corresponde');
  expect(onChange).not.toHaveBeenCalled();
  act(() => tree.unmount());
});

test('birth date button opens the native picker and preserves the selected calendar date', () => {
  const onChange = jest.fn();
  let tree!: Renderer.ReactTestRenderer;
  act(() => { tree = Renderer.create(<FinancialProfileFields value={emptyFinancialProfile()} onChange={onChange} city="" onCityChange={jest.fn()} />); });
  act(() => tree.root.findByProps({ testID: 'financial-birthDate' }).props.onPress());
  const options = (DateTimePickerAndroid.open as jest.Mock).mock.calls[0][0];
  act(() => options.onChange({ type: 'dismissed' }));
  expect(onChange).not.toHaveBeenCalled();
  act(() => options.onChange({ type: 'set' }, new Date(1994, 1, 3)));
  expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ birthDate: '1994-02-03' }));
  act(() => tree.unmount());
});

test('city options belong to the selected state and changing state clears the city', () => {
  const onCityChange = jest.fn();
  const onChange = jest.fn();
  let tree!: Renderer.ReactTestRenderer;
  act(() => { tree = Renderer.create(<FinancialProfileFields value={{ ...emptyFinancialProfile(), state: 'Nayarit', postalCode: '63000', addressLine2: 'Tepic Centro' }} onChange={onChange} city="Tepic" onCityChange={onCityChange} />); });
  act(() => tree.root.findByProps({ testID: 'financial-city' }).props.onPress());
  expect(tree.root.findByType(FlatList).props.data).toContain('Tepic');
  expect(tree.root.findByType(FlatList).props.data).not.toContain('Guadalajara');
  act(() => tree.root.findByProps({ testID: 'financial-state' }).props.onPress());
  const option = tree.root.findByType(FlatList).props.renderItem({ item: 'Jalisco' });
  act(() => option.props.onPress());
  expect(onCityChange).toHaveBeenCalledWith('');
  expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ state: 'Jalisco', postalCode: '', addressLine2: '' }));
  act(() => tree.unmount());
});

test('shows a useful RFC correction beside the input and blocks the personal-data step', () => {
  const value = { birthDate: '1990-01-01', rfc: 'GARC900101AB1', addressLine1: 'Calle 1', addressLine2: 'Tepic Centro', state: 'Nayarit', postalCode: '63000' };
  let tree!: Renderer.ReactTestRenderer;
  act(() => { tree = Renderer.create(<FinancialProfileFields value={value} curp="GARC900101MNTBRC08" onChange={jest.fn()} city="Tepic" onCityChange={jest.fn()} />); });
  expect(tree.root.findByProps({ testID: 'financial-rfc-error' }).props.children).toContain('constancia del SAT');
  expect(isFinancialProfileComplete(value, 'GARC900101MNTBRC08')).toBe(false);
  expect(isFinancialProfileComplete({ ...value, rfc: 'GARC900101AB3' }, 'GARC900101MNTBRC08')).toBe(true);
  expect(isFinancialProfileComplete({ ...value, rfc: 'GARC900101AB3', birthDate: '1990-01-02' }, 'GARC900101MNTBRC08')).toBe(false);
  act(() => tree.unmount());
});
