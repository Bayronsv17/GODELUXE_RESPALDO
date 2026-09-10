import React from 'react';
import Renderer from 'react-test-renderer';
import { Animated, Text } from 'react-native';
import RatingScreen from '../src/screens/RatingScreen';

jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (_key: string, fallback: string) => fallback }) }));

describe('passenger rating submission', () => {
  let screen: Renderer.ReactTestRenderer;
  beforeEach(() => {
    jest.spyOn(Animated, 'timing').mockImplementation(() => ({ start: jest.fn(), stop: jest.fn(), reset: jest.fn() }) as any);
    jest.spyOn(Animated, 'spring').mockImplementation(() => ({ start: jest.fn(), stop: jest.fn(), reset: jest.fn() }) as any);
  });
  afterEach(() => {
    Renderer.act(() => screen?.unmount());
    jest.restoreAllMocks();
  });

  it('keeps stars and comment after a failed request and permits a confirmed retry', async () => {
    const submit = jest.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(undefined);
    Renderer.act(() => { screen = Renderer.create(<RatingScreen onSubmit={submit} />); });
    expect(screen.root.findByProps({ testID: 'passenger-rating-submit' }).props.disabled).toBe(true);
    Renderer.act(() => {
      screen.root.findByProps({ testID: 'passenger-rating-star-4' }).props.onPress();
      screen.root.findByProps({ testID: 'passenger-rating-comment' }).props.onChangeText('Puntual');
    });
    await Renderer.act(async () => { await screen.root.findByProps({ testID: 'passenger-rating-submit' }).props.onPress(); });
    expect(submit).toHaveBeenCalledWith(4, 'Puntual');
    expect(screen.root.findByProps({ testID: 'passenger-rating-comment' }).props.value).toBe('Puntual');
    expect(screen.root.findAllByType(Text).some(node => String(node.props.children).includes('No se guardó'))).toBe(true);
    expect(screen.root.findByProps({ testID: 'passenger-rating-submit' }).props.disabled).toBe(false);
    await Renderer.act(async () => { await screen.root.findByProps({ testID: 'passenger-rating-submit' }).props.onPress(); });
    expect(submit).toHaveBeenCalledTimes(2);
    expect(screen.root.findAllByType(Text).some(node => String(node.props.children).includes('No se guardó'))).toBe(false);
  });

  it('blocks a double tap while the stars-only request is pending', async () => {
    let finish!: () => void;
    const submit = jest.fn(() => new Promise<void>(resolve => { finish = resolve; }));
    Renderer.act(() => { screen = Renderer.create(<RatingScreen onSubmit={submit} />); });
    Renderer.act(() => screen.root.findByProps({ testID: 'passenger-rating-star-5' }).props.onPress());
    let pending!: Promise<void>;
    Renderer.act(() => {
      const press = screen.root.findByProps({ testID: 'passenger-rating-submit' }).props.onPress;
      pending = press();
      void press();
    });
    expect(submit).toHaveBeenCalledTimes(1);
    expect(submit).toHaveBeenCalledWith(5, '');
    expect(screen.root.findByProps({ testID: 'passenger-rating-submit' }).props.disabled).toBe(true);
    expect(screen.root.findByProps({ testID: 'passenger-rating-comment' }).props.editable).toBe(false);
    await Renderer.act(async () => { finish(); await pending; });
  });
});
