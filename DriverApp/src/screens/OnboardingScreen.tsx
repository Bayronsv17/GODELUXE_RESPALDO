/**
 * OnboardingScreen.tsx — US-65
 * Tutorial de 4 pasos para conductores recién aprobados.
 * Se muestra una sola vez y queda marcado en AsyncStorage.
 */
import React, { useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Dimensions,
  ScrollView,
  Animated,
  StatusBar,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { C } from '../theme/colors';
import { T } from '../theme/typography';

export const ONBOARDING_DONE_KEY = '@godeluxe_onboarding_done';

const { width: SW } = Dimensions.get('window');

interface Slide {
  icon: string;
  iconColor: string;
  title: string;
  description: string;
  highlight?: string;
}

const SLIDES: Slide[] = [
  {
    icon: 'crown',
    iconColor: C.gold,
    title: '¡Bienvenido a la Élite GODELUXE!',
    description:
      'Tu cuenta ha sido verificada y aprobada con éxito. Ahora formas parte de nuestra flota premium de conductores con acceso a las mejores tarifas del mercado.',
    highlight: 'Flota Premium Verificada',
  },
  {
    icon: 'lightning-bolt',
    iconColor: '#10B981',
    title: 'Conexión Inteligente',
    description:
      'Presiona el botón CONECTARME en tu panel inferior para ponerte en línea. El sistema buscará automáticamente los mejores viajes cercanos a tu ubicación.',
    highlight: 'Búsqueda Activa en Tiempo Real',
  },
  {
    icon: 'cash-multiple',
    iconColor: '#3B82F6',
    title: 'Control Total de tus Ganancias',
    description:
      'Monitorea tus ingresos del día, viajes completados y horas activas directamente desde tu widget principal. Aprovecha los multiplicadores exclusivos de tu categoría (Go Lite, Taxi, Lux, Crew, Green).',
    highlight: 'Transparencia Financiera',
  },
  {
    icon: 'navigation',
    iconColor: '#8B5CF6',
    title: 'Navegación y Chat Integrado',
    description:
      'Gestiona cada fase de tu viaje (En camino, Esperando, En viaje) con fluidez. Comunícate de forma segura con el pasajero a través de nuestro chat cifrado en tiempo real.',
    highlight: 'Herramientas de Viaje Avanzadas',
  },
  {
    icon: 'shield-star',
    iconColor: '#EF4444',
    title: 'Seguridad Total en cada Kilómetro',
    description:
      'Tu tranquilidad es nuestra prioridad. Cuentas con un botón SOS de emergencia visible en todo momento y monitoreo GPS continuo durante cada servicio.',
    highlight: 'Protección GODELUXE 24/7',
  },
];

interface Props {
  onDone: () => void;
}

export default function OnboardingScreen({ onDone }: Props) {
  const [current, setCurrent] = useState(0);
  const scrollRef = useRef<ScrollView>(null);
  const progressAnim = useRef(new Animated.Value(0)).current;

  const isLast = current === SLIDES.length - 1;

  const goTo = (index: number) => {
    scrollRef.current?.scrollTo({ x: index * SW, animated: true });
    setCurrent(index);
    Animated.timing(progressAnim, {
      toValue: index / (SLIDES.length - 1),
      duration: 280,
      useNativeDriver: false,
    }).start();
  };

  const handleNext = () => {
    if (isLast) {
      finishOnboarding();
    } else {
      goTo(current + 1);
    }
  };

  const finishOnboarding = async () => {
    try {
      await AsyncStorage.setItem(ONBOARDING_DONE_KEY, '1');
    } catch { /* ignorar */ }
    onDone();
  };

  const progressWidth = progressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0%', '100%'],
  });

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

      {/* Skip button */}
      <TouchableOpacity
        style={styles.skipBtn}
        onPress={finishOnboarding}
        accessibilityRole="button"
        accessibilityLabel="Saltar tutorial"
      >
        <Text style={styles.skipText}>Saltar</Text>
      </TouchableOpacity>

      {/* Slides */}
      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        scrollEnabled={false}
        style={styles.slider}
      >
        {SLIDES.map((slide, i) => (
          <View key={i} style={styles.slide}>
            {/* Icon */}
            <View style={[styles.iconCircle, { borderColor: slide.iconColor + '40', backgroundColor: slide.iconColor + '18' }]}>
              <Icon name={slide.icon} size={64} color={slide.iconColor} />
            </View>

            {/* Highlight pill */}
            {slide.highlight && (
              <View style={[styles.highlightPill, { borderColor: slide.iconColor + '50' }]}>
                <Icon name="star-four-points" size={11} color={slide.iconColor} />
                <Text style={[styles.highlightText, { color: slide.iconColor }]}>{slide.highlight}</Text>
              </View>
            )}

            <Text style={styles.slideTitle}>{slide.title}</Text>
            <Text style={styles.slideDesc}>{slide.description}</Text>
          </View>
        ))}
      </ScrollView>

      {/* Bottom controls */}
      <View style={styles.bottomWrap}>
        {/* Progress bar */}
        <View style={styles.progressTrack}>
          <Animated.View style={[styles.progressFill, { width: progressWidth }]} />
        </View>

        {/* Dot indicators */}
        <View style={styles.dotsRow}>
          {SLIDES.map((_, i) => (
            <TouchableOpacity key={i} onPress={() => goTo(i)}>
              <View style={[styles.dot, i === current && styles.dotActive]} />
            </TouchableOpacity>
          ))}
        </View>

        {/* Navigation */}
        <View style={styles.navRow}>
          {current > 0 ? (
            <TouchableOpacity
              style={styles.backBtn}
              onPress={() => goTo(current - 1)}
              accessibilityRole="button"
              accessibilityLabel="Paso anterior"
            >
              <Icon name="arrow-left" size={20} color="#8E8E93" />
            </TouchableOpacity>
          ) : (
            <View style={{ width: 48 }} />
          )}

          <TouchableOpacity
            style={[styles.nextBtn, isLast && styles.nextBtnFinal]}
            onPress={handleNext}
            accessibilityRole="button"
            accessibilityLabel={isLast ? 'Comenzar a conducir' : 'Siguiente paso'}
          >
            <Text style={styles.nextBtnText}>
              {isLast ? '¡Comenzar!' : 'Siguiente'}
            </Text>
            {!isLast && <Icon name="arrow-right" size={18} color="#FFFFFF" />}
          </TouchableOpacity>
        </View>

        {/* Step counter */}
        <Text style={styles.stepCounter}>{current + 1} / {SLIDES.length}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: C.bgPrimary,
  },
  skipBtn: {
    position: 'absolute',
    top: 52,
    right: 20,
    zIndex: 10,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 20,
    backgroundColor: C.bgSecondary,
    borderWidth: 1,
    borderColor: C.border,
  },
  skipText: {
    ...T.label,
    color: C.textMuted,
  },
  slider: {
    flex: 1,
  },
  slide: {
    width: SW,
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 36,
    paddingTop: 80,
  },
  iconCircle: {
    width: 140,
    height: 140,
    borderRadius: 70,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 32,
  },
  highlightPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderRadius: 20,
    marginBottom: 18,
  },
  highlightText: {
    ...T.label,
  },
  slideTitle: {
    ...T.h2,
    color: C.textPrimary,
    textAlign: 'center',
    marginBottom: 16,
  },
  slideDesc: {
    ...T.body,
    color: C.textSecond,
    textAlign: 'center',
    lineHeight: 26,
  },
  bottomWrap: {
    paddingHorizontal: 24,
    paddingBottom: 40,
    paddingTop: 16,
    gap: 16,
  },
  progressTrack: {
    height: 2,
    backgroundColor: C.border,
    borderRadius: 2,
    overflow: 'hidden',
  },
  progressFill: {
    height: 2,
    backgroundColor: C.gold,
    borderRadius: 2,
  },
  dotsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: C.border,
  },
  dotActive: {
    backgroundColor: C.gold,
    width: 24,
    borderRadius: 4,
  },
  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  backBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: C.bgSecondary,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: C.border,
  },
  nextBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: C.gold,
    paddingVertical: 16,
    borderRadius: 16,
  },
  nextBtnFinal: {
    backgroundColor: C.gold,
  },
  nextBtnText: {
    ...T.body,
    fontWeight: '800',
    color: C.textOnGold,
  },
  stepCounter: {
    ...T.small,
    color: C.textMuted,
    textAlign: 'center',
  },
});
