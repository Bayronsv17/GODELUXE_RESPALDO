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
    icon: 'check-decagram',
    iconColor: '#22c55e',
    title: '¡Cuenta aprobada!',
    description:
      'Tu perfil y documentos fueron verificados por nuestro equipo. Ya puedes comenzar a conducir con GODELUXE.',
    highlight: 'Bienvenido al equipo',
  },
  {
    icon: 'car-connected',
    iconColor: '#F5C518',
    title: 'Conéctate y gana',
    description:
      'Presiona el botón GO para ponerte en línea. Cuando haya un viaje disponible cerca de ti, recibirás una solicitud automáticamente.',
    highlight: 'Botón GO en el mapa',
  },
  {
    icon: 'lightning-bolt',
    iconColor: '#a78bfa',
    title: 'Acepta rápido',
    description:
      'Tienes 30 segundos para aceptar cada solicitud. Usa el mapa de zonas de demanda (colores rojo/amarillo/verde) para posicionarte en las mejores áreas.',
    highlight: 'Zonas de alta demanda = más viajes',
  },
  {
    icon: 'shield-check',
    iconColor: '#38bdf8',
    title: 'Tu seguridad primero',
    description:
      'Durante cualquier viaje puedes usar el botón SOS para contactar emergencias. El chat con el pasajero está cifrado extremo a extremo con AES-256.',
    highlight: 'SOS siempre disponible',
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
      <StatusBar barStyle="light-content" backgroundColor="#0A0A0A" />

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
              <Icon name="arrow-left" size={20} color="#6B6B6B" />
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
            {!isLast && <Icon name="arrow-right" size={18} color="#000" />}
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
    backgroundColor: '#0A0A0A',
  },
  skipBtn: {
    position: 'absolute',
    top: 52,
    right: 20,
    zIndex: 10,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.10)',
  },
  skipText: {
    color: '#6B6B6B',
    fontSize: 13,
    fontWeight: '600',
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
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  slideTitle: {
    color: '#FFFFFF',
    fontSize: 28,
    fontWeight: '800',
    textAlign: 'center',
    marginBottom: 16,
    letterSpacing: -0.3,
  },
  slideDesc: {
    color: '#8A8A8A',
    fontSize: 16,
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
    backgroundColor: '#1E1E1E',
    borderRadius: 2,
    overflow: 'hidden',
  },
  progressFill: {
    height: 2,
    backgroundColor: '#F5C518',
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
    backgroundColor: '#2A2A2A',
  },
  dotActive: {
    backgroundColor: '#F5C518',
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
    backgroundColor: '#1A1A1A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  nextBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#F5C518',
    paddingVertical: 16,
    borderRadius: 16,
  },
  nextBtnFinal: {
    backgroundColor: '#22c55e',
  },
  nextBtnText: {
    color: '#000000',
    fontSize: 16,
    fontWeight: '800',
  },
  stepCounter: {
    color: '#3A3A3A',
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
});
