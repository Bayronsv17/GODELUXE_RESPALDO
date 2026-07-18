import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { Animated, Dimensions, ScrollView, StyleSheet } from 'react-native';
import RatingScreen from '../src/screens/RatingScreen';
import CancelTripModal from '../src/components/CancelTripModal';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_key: string, fallback?: string) => fallback ?? _key,
  }),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 24, right: 0, bottom: 20, left: 0 }),
}));

const setPhoneSize = (width: number, height: number) => {
  const metrics = { width, height, scale: 2, fontScale: 1 };
  Dimensions.set({ window: metrics, screen: metrics });
};

describe('mobile responsive layout safeguards', () => {
  const renderers: ReactTestRenderer.ReactTestRenderer[] = [];

  beforeEach(() => {
    setPhoneSize(320, 568);
    jest.spyOn(Animated, 'timing').mockImplementation(() => ({
      start: (callback?: (result: { finished: boolean }) => void) => callback?.({ finished: true }),
      stop: jest.fn(),
      reset: jest.fn(),
    }) as any);
    jest.spyOn(Animated, 'spring').mockImplementation(() => ({
      start: (callback?: (result: { finished: boolean }) => void) => callback?.({ finished: true }),
      stop: jest.fn(),
      reset: jest.fn(),
    }) as any);
  });

  afterEach(() => {
    ReactTestRenderer.act(() => {
      renderers.splice(0).forEach((renderer) => renderer.unmount());
      setPhoneSize(750, 1334);
    });
    jest.restoreAllMocks();
  });

  it('keeps the rating form scrollable on a short phone and when the keyboard opens', () => {
    let renderer: ReactTestRenderer.ReactTestRenderer | undefined;

    ReactTestRenderer.act(() => {
      renderer = ReactTestRenderer.create(<RatingScreen onSubmit={jest.fn()} />);
    });
    renderers.push(renderer!);

    const scroll = renderer!.root.findByProps({ testID: 'rating-scroll' });
    expect(scroll.type).toBe(ScrollView);
    expect(scroll.props.keyboardShouldPersistTaps).toBe('handled');
    expect(StyleSheet.flatten(scroll.props.contentContainerStyle).paddingHorizontal).toBe(18);
  });

  it('caps the cancellation sheet to the usable height and makes its content scrollable', () => {
    let renderer: ReactTestRenderer.ReactTestRenderer | undefined;

    ReactTestRenderer.act(() => {
      renderer = ReactTestRenderer.create(
        <CancelTripModal visible onConfirm={jest.fn()} onDismiss={jest.fn()} />,
      );
    });
    renderers.push(renderer!);

    const sheet = renderer!.root.findByProps({ testID: 'cancel-trip-sheet' });
    const sheetStyle = StyleSheet.flatten(sheet.props.style);

    expect(sheetStyle.maxHeight).toBe(544);
    expect(sheetStyle.paddingBottom).toBe(20);
    expect(sheet.findAllByType(ScrollView)).toHaveLength(1);
  });
});
