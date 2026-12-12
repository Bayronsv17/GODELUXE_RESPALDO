/**
 * ScreenTransition — wrapper animado para transiciones entre pantallas.
 *
 * Usa Reanimated (transform + opacity, corre en el UI thread) para evitar
 * el swap instantáneo de pantallas.
 *
 * Variants:
 *  - push:    entra desde la derecha con fade (navegación tipo iOS)
 *  - slideUp: entra desde abajo con fade (pantallas tipo modal)
 *  - fade:    cross-fade puro (overlays sobre el mapa)
 *
 * Por defecto el contenido se desmonta al terminar la animación de salida.
 * Con keepMounted el contenido permanece montado aunque esté oculto (útil
 * para no perder estado ni recrear vistas nativas, p.ej. MapView).
 *
 * NOTA: no usar sobre pantallas que contengan MapView animado (Android
 * SurfaceView): ahí usar solo montaje/desmontaje instantáneo.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleProp, ViewStyle } from 'react-native';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import styles from './styles';

export type ScreenTransitionVariant = 'push' | 'slideUp' | 'fade';

interface ScreenTransitionProps {
  visible: boolean;
  variant?: ScreenTransitionVariant;
  /** Duración de entrada en ms (la salida es un poco más corta). */
  duration?: number;
  /** Mantiene el contenido montado cuando está oculto. */
  keepMounted?: boolean;
  /** Distancia de desplazamiento en px. Default 64. */
  offset?: number;
  pointerEvents?: 'auto' | 'box-none' | 'none';
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
}

const ENTER_EASING = Easing.bezier(0.2, 0.8, 0.2, 1);
const EXIT_EASING = Easing.bezier(0.4, 0, 1, 1);
const EXIT_DURATION_RATIO = 0.8;
const DEFAULT_DISTANCE = 64;

const ScreenTransition: React.FC<ScreenTransitionProps> = ({
  visible,
  variant = 'push',
  duration = 300,
  keepMounted = false,
  offset,
  pointerEvents,
  style,
  children,
}) => {
  const distance = offset ?? DEFAULT_DISTANCE;
  const progress = useSharedValue(0);
  const isMountedRef = useRef(visible || keepMounted);
  const [isMounted, setIsMounted] = useState(isMountedRef.current);

  const handleExitFinished = useCallback(() => {
    isMountedRef.current = false;
    setIsMounted(false);
  }, []);

  useEffect(() => {
    if (visible) {
      if (!isMountedRef.current) {
        isMountedRef.current = true;
        setIsMounted(true);
      }
      progress.value = withTiming(1, { duration, easing: ENTER_EASING });
      return;
    }

    if (!isMountedRef.current) return;

    progress.value = withTiming(
      0,
      { duration: duration * EXIT_DURATION_RATIO, easing: EXIT_EASING },
      (finished) => {
        if (finished && !keepMounted) {
          runOnJS(handleExitFinished)();
        }
      },
    );
  }, [visible, duration, keepMounted, progress, handleExitFinished]);

  const animatedStyle = useAnimatedStyle(() => {
    const progressValue = progress.value;

    if (variant === 'fade') {
      return { opacity: progressValue };
    }

    const translation = (1 - progressValue) * distance;

    return {
      opacity: progressValue,
      transform:
        variant === 'slideUp'
          ? [{ translateY: translation }]
          : [{ translateX: translation }],
    };
  }, [variant, distance]);

  if (!isMounted) {
    return null;
  }

  return (
    <Animated.View
      style={[styles.fill, style, animatedStyle]}
      pointerEvents={pointerEvents ?? (visible ? 'auto' : 'none')}
    >
      {children}
    </Animated.View>
  );
};

export default ScreenTransition;
