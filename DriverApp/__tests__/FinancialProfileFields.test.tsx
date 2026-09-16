import React from 'react';
import Renderer, { act } from 'react-test-renderer';
import { FlatList } from 'react-native';
import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { FinancialProfileFields } from '../src/components/FinancialProfileFields';
import { emptyFinancialProfile } from '../src/types/financialProfile';

jest.mock('@react-native-community/datetimepicker', () => ({ DateTimePickerAndroid: { open: jest.fn() } }));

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
  act(() => { tree = Renderer.create(<FinancialProfileFields value={{ ...emptyFinancialProfile(), state: 'Nayarit' }} onChange={onChange} city="Tepic" onCityChange={onCityChange} />); });
  act(() => tree.root.findByProps({ testID: 'financial-city' }).props.onPress());
  expect(tree.root.findByType(FlatList).props.data).toContain('Tepic');
  expect(tree.root.findByType(FlatList).props.data).not.toContain('Guadalajara');
  act(() => tree.root.findByProps({ testID: 'financial-state' }).props.onPress());
  const option = tree.root.findByType(FlatList).props.renderItem({ item: 'Jalisco' });
  act(() => option.props.onPress());
  expect(onCityChange).toHaveBeenCalledWith('');
  expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ state: 'Jalisco' }));
  act(() => tree.unmount());
});
