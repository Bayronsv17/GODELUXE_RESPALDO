import React, { useEffect, useMemo, useRef, useState } from 'react';
import { InteractionManager } from 'react-native';
import {
  Alert,
  Animated,
  Image,
  KeyboardAvoidingView,
  LayoutAnimation,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  UIManager,
  Vibration,
  View,
  Modal,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { useTranslation } from 'react-i18next';
import { launchImageLibrary } from 'react-native-image-picker';

import { DriverAccount, VehicleTier } from '../types';
import { VEHICLE_BRANDS, VEHICLE_CATALOG } from '../data/vehicleCatalog';

type Props = {
  onComplete: (account: DriverAccount) => Promise<void> | void;
};

type Step = 1 | 2 | 3;

type SparklePreset = {
  inDuration: number;
  outDuration: number;
  side: number;
  shineColor: string;
};

const TIER_CONFIG: Record<VehicleTier, { labelKey: string; descriptionKey: string; multiplier: number }> = {
  DELUXE: {
    labelKey: 'tiers.deluxe.label',
    multiplier: 1,
    descriptionKey: 'tiers.deluxe.description',
  },
  DELUXE_BLACK: {
    labelKey: 'tiers.deluxeBlack.label',
    multiplier: 1.35,
    descriptionKey: 'tiers.deluxeBlack.description',
  },
  DELUXE_SUV: {
    labelKey: 'tiers.deluxeSUV.label',
    multiplier: 1.7,
    descriptionKey: 'tiers.deluxeSUV.description',
  },
};

const TIER_SPARKLE_PRESET: Record<VehicleTier, SparklePreset> = {
  DELUXE: {
    inDuration: 340,
    outDuration: 620,
    side: 20,
    shineColor: '#fde68a',
  },
  DELUXE_BLACK: {
    inDuration: 360,
    outDuration: 680,
    side: 24,
    shineColor: '#e5e7eb',
  },
  DELUXE_SUV: {
    inDuration: 380,
    outDuration: 720,
    side: 28,
    shineColor: '#fcd34d',
  },
};

const DEFAULT_CITY_SUGGESTIONS = [
  'Ciudad de México',
  'Guadalajara',
  'Monterrey',
  'Puebla',
  'Querétaro',
];

import {
  normalizeText,
  getMexicoCities,
  CURP_LOOKUP_URL,
  CURP_LOOKUP_FALLBACK_URL,
  onlyDigits,
  normalizePhone,
  normalizeCurp,
  isValidCurp,
  getDocumentDisplayName,
} from '../utils/registrationUtils';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

import { useAuthStore } from '../store/useAuthStore';
import { useDriverStore } from '../store/useDriverStore';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { submitProviderOnboarding } from '../services/providerOnboardingService';

const DRIVER_ACCOUNT_STORAGE_KEY = '@godeluxe_driver_account';

export default function DriverRegistrationScreen() {
  const { authUser } = useAuthStore();
  const { setDriverAccount } = useDriverStore();
  const { t } = useTranslation();
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [step, setStep] = useState<Step>(1);

  const [phoneInput, setPhoneInput] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [alertConfig, setAlertConfig] = useState<{ title?: string; message: string; onConfirm?: () => void } | null>(null);

  const showCustomAlert = (title: string, message: string) => {
    setAlertConfig({ title, message });
  };

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [city, setCity] = useState('');
  const [showCityOptions, setShowCityOptions] = useState(false);
  const [curp, setCurp] = useState('');
  const [vehicleYear, setVehicleYear] = useState('');
  const [vehicleBrand, setVehicleBrand] = useState('');
  const [vehicleModel, setVehicleModel] = useState('');
  const [showVehicleYearOptions, setShowVehicleYearOptions] = useState(false);
  const [showVehicleBrandOptions, setShowVehicleBrandOptions] = useState(false);
  const [showVehicleModelOptions, setShowVehicleModelOptions] = useState(false);
  const [vehiclePlate, setVehiclePlate] = useState('');
  const [vehicleTier, setVehicleTier] = useState<VehicleTier>('DELUXE');
  const [sparkleTier, setSparkleTier] = useState<VehicleTier | null>(null);

  const [profilePhotoUri, setProfilePhotoUri] = useState('');
  const [licensePhotoUri, setLicensePhotoUri] = useState('');
  const [circulationCardPhotoUri, setCirculationCardPhotoUri] = useState('');
  const sparkleAnim = useRef(new Animated.Value(0)).current;

  const [mexicoCities, setMexicoCities] = useState<string[]>([]);

  // Cargar ciudades DESPUÉS de la animación de transición al paso 2.
  // Evita que la UI se freezee al cambiar de paso.
  useEffect(() => {
    if (step !== 2) return;
    // runAfterInteractions espera a que termine la animación antes de calcular.
    const task = InteractionManager.runAfterInteractions(() => {
      setMexicoCities(getMexicoCities());
    });
    return () => task.cancel();
  }, [step]);

  const currentTier = TIER_CONFIG[vehicleTier];

  const filteredCityOptions = useMemo(() => {
    const query = normalizeText(city);
    if (!query) return DEFAULT_CITY_SUGGESTIONS;
    return mexicoCities.filter((cityOption) => normalizeText(cityOption).startsWith(query));
  }, [city, mexicoCities]);

  const vehicleYearOptions = useMemo(() => {
    const currentYear = new Date().getFullYear();
    return Array.from({ length: currentYear - 1989 }, (_, index) => String(currentYear - index));
  }, []);

  const vehicleModelOptions = useMemo(() => {
    if (!vehicleBrand) return [];
    return VEHICLE_CATALOG[vehicleBrand] ?? [];
  }, [vehicleBrand]);

  const isStep1Valid = onlyDigits(phoneInput).length >= 10 && termsAccepted;
  const isStep2Valid =
    Boolean(firstName.trim()) &&
    Boolean(lastName.trim()) &&
    Boolean(city.trim()) &&
    isValidCurp(normalizeCurp(curp)) &&
    Boolean(vehicleYear.trim()) &&
    Boolean(vehicleBrand.trim()) &&
    Boolean(vehicleModel.trim()) &&
    Boolean(vehiclePlate.trim());
  const isStep3Valid =
    Boolean(profilePhotoUri.trim()) &&
    Boolean(licensePhotoUri.trim()) &&
    Boolean(circulationCardPhotoUri.trim());

  const triggerTierSelection = (tierKey: VehicleTier) => {
    const preset = TIER_SPARKLE_PRESET[tierKey];

    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setVehicleTier(tierKey);
    setSparkleTier(tierKey);
    try {
      Vibration.vibrate(14);
    } catch { }

    sparkleAnim.stopAnimation();
    sparkleAnim.setValue(0);

    Animated.sequence([
      Animated.timing(sparkleAnim, {
        toValue: 1,
        duration: preset.inDuration,
        useNativeDriver: true,
      }),
      Animated.timing(sparkleAnim, {
        toValue: 0,
        duration: preset.outDuration,
        useNativeDriver: true,
      }),
    ]).start(() => setSparkleTier(null));
  };

  const goToStep2 = () => {
    const digits = onlyDigits(phoneInput);
    if (digits.length < 10) {
      showCustomAlert(t('alerts.invalidNumberTitle'), t('alerts.invalidNumberMessage'));
      return;
    }
    if (!termsAccepted) {
      showCustomAlert(t('alerts.missingConfirmationTitle'), t('alerts.missingConfirmationMessage'));
      return;
    }
    setStep(2);
  };

  const goToStep3 = () => {
    if (!firstName.trim() || !lastName.trim() || !city.trim() || !curp.trim()) {
      showCustomAlert(t('alerts.incompleteDataTitle'), t('alerts.incompleteDataMessage'));
      return;
    }

    const normalized = normalizeCurp(curp);
    if (!isValidCurp(normalized)) {
      showCustomAlert(t('alerts.invalidCurpTitle'), t('alerts.invalidCurpMessage'));
      return;
    }

    if (!vehicleYear.trim() || !vehicleBrand.trim() || !vehicleModel.trim() || !vehiclePlate.trim()) {
      showCustomAlert(t('alerts.incompleteVehicleTitle'), t('alerts.incompleteVehicleMessage'));
      return;
    }

    setStep(3);
  };

  const openCurpLookup = async () => {
    try {
      await Linking.openURL(CURP_LOOKUP_URL);
      return;
    } catch {
      try {
        await Linking.openURL(CURP_LOOKUP_FALLBACK_URL);
        return;
      } catch {
        showCustomAlert('CURP', 'No fue posible abrir la liga de consulta de CURP.');
      }
    }
  };

  const submitRegistration = async () => {
    if (!profilePhotoUri.trim() || !licensePhotoUri.trim() || !circulationCardPhotoUri.trim()) {
      showCustomAlert(t('alerts.incompleteDocumentsTitle'), t('alerts.incompleteDocumentsMessage'));
      return;
    }

    const phone = normalizePhone(phoneInput);
    const phoneDigits = onlyDigits(phone);

    const account: DriverAccount = {
      userId: `driver-${phoneDigits}`,
      phone,
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      city: city.trim(),
      curp: normalizeCurp(curp),
      serviceType: 'AUTO',
      vehicleModel: `${vehicleYear.trim()} ${vehicleBrand.trim()} ${vehicleModel.trim()}`.trim(),
      vehiclePlate: vehiclePlate.trim().toUpperCase(),
      vehicleTier,
      earningsMultiplier: currentTier.multiplier,
      documents: {
        profilePhotoUri: profilePhotoUri.trim(),
        licensePhotoUri: licensePhotoUri.trim(),
        circulationCardPhotoUri: circulationCardPhotoUri.trim(),
      },
      createdAt: new Date().toISOString(),
      status: 'PENDING_APPROVAL',
    };

    try {
      if (!authUser) throw new Error('No auth session');
      setIsSubmitting(true);

      // 1. Guardar localmente primero (respaldo instantáneo)
      await AsyncStorage.setItem(
        `${DRIVER_ACCOUNT_STORAGE_KEY}:${authUser.userId}`,
        JSON.stringify(account),
      );
      setDriverAccount(account);

      // 2. Subir a AppSync + S3 en segundo plano (no bloquea el UX)
      submitProviderOnboarding(authUser, account)
        .then(({ account: uploaded }) => {
          // Actualizar AsyncStorage con las URIs de S3 reales
          AsyncStorage.setItem(
            `${DRIVER_ACCOUNT_STORAGE_KEY}:${authUser.userId}`,
            JSON.stringify(uploaded),
          );
          setDriverAccount(uploaded);
        })
        .catch((err) => {
          // Fallo silencioso — el conductor ya pasó, el admin revisará después
          console.warn('providerOnboarding cloud sync failed:', err);
        });
    } catch (error) {
      showCustomAlert('Error', (error as Error)?.message || 'No fue posible completar el registro.');
    } finally {
      setIsSubmitting(false);
    }
  };


  const pickDocumentImage = async (field: 'profile' | 'license' | 'circulation') => {
    const result = await launchImageLibrary({
      mediaType: 'photo',
      selectionLimit: 1,
      includeBase64: false,
      quality: 0.5, // Fuerte compresión JPEG (50% calidad) para ahorrar ancho de banda
      maxWidth: 1200, // Limita resolución a 1200px
      maxHeight: 1200,
    });

    if (result.didCancel) return;

    if (result.errorCode || result.errorMessage) {
      showCustomAlert('Error', result.errorMessage || 'No fue posible seleccionar la imagen.');
      return;
    }

    const selectedUri = result.assets?.[0]?.uri;
    if (!selectedUri) {
      showCustomAlert('Error', 'No se obtuvo una imagen válida.');
      return;
    }

    if (field === 'profile') {
      setProfilePhotoUri(selectedUri);
      return;
    }

    if (field === 'license') {
      setLicensePhotoUri(selectedUri);
      return;
    }

    setCirculationCardPhotoUri(selectedUri);
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.headerRow}>
          {step > 1 ? (
            <TouchableOpacity
              style={styles.iconButton}
              onPress={() => setStep((prev) => (prev - 1) as Step)}
              accessibilityRole="button"
              accessibilityLabel="Volver al paso anterior"
            >
              <Icon name="arrow-left" size={24} color="#111827" importantForAccessibility="no" />
            </TouchableOpacity>
          ) : (
            <View style={styles.iconButtonPlaceholder} />
          )}
          <Image
            source={require('../assets/images/logo.png')}
            style={styles.headerLogo}
            resizeMode="contain"
          />

          <View style={styles.helpPill}>
            <Text style={styles.helpTextPill}>{t('registration.help')}</Text>
          </View>
        </View>

        <View
          style={styles.progressWrap}
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel={`Paso ${step} de 3`}
          accessibilityValue={{ min: 1, max: 3, now: step }}
        >
          {[1, 2, 3].map((progressStep) => {
            const isActive = progressStep <= step;
            return (
              <View
                key={`progress-${progressStep}`}
                style={[styles.progressDot, isActive && styles.progressDotActive]}
                importantForAccessibility="no"
              />
            );
          })}
          <Text style={styles.progressText} importantForAccessibility="no">Paso {step} de 3</Text>
        </View>

        {step === 1 && (
          <View style={styles.sectionWrap}>
            <Text style={styles.stepHeadline}>{t('registration.enterPhone')}</Text>

            <View style={styles.countryChip}>
              <Text style={styles.countryText}>🇲🇽 +52</Text>
              <Icon name="chevron-down" size={18} color="#6b7280" />
            </View>

            <TextInput
              style={styles.phoneInput}
              value={phoneInput}
              onChangeText={setPhoneInput}
              placeholder="33 1177 8093"
              placeholderTextColor="#c4c7cf"
              keyboardType="phone-pad"
              maxLength={14}
              accessibilityLabel="Número de teléfono"
              accessibilityHint="Ingresa tu número de 10 dígitos sin el prefijo del país"
            />

            <View style={styles.underline} />

            <TouchableOpacity
              style={styles.termsRow}
              onPress={() => setTermsAccepted((prev) => !prev)}
              accessibilityRole="checkbox"
              accessibilityLabel={t('registration.termsAccepted')}
              accessibilityState={{ checked: termsAccepted }}
            >
              <View style={[styles.checkbox, termsAccepted && styles.checkboxActive]} importantForAccessibility="no">
                {termsAccepted && <Icon name="check" size={16} color="#fff" importantForAccessibility="no" />}
              </View>
              <Text style={styles.termsText} importantForAccessibility="no">
                {t('registration.termsAccepted')}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.primaryButton, !isStep1Valid && styles.primaryButtonDisabled]}
              onPress={goToStep2}
              disabled={!isStep1Valid}
              accessibilityRole="button"
              accessibilityLabel={t('registration.next')}
              accessibilityHint="Continúa al paso 2 de registro"
              accessibilityState={{ disabled: !isStep1Valid }}
            >
              <Text style={[styles.primaryButtonText, !isStep1Valid && styles.primaryButtonTextDisabled]}>
                {t('registration.next')}
              </Text>
            </TouchableOpacity>

            <Text style={styles.secondaryLink}>{t('registration.recoverAccount')}</Text>
          </View>
        )}

        {step === 2 && (
          <View style={styles.sectionWrap}>
            <Text style={styles.sectionTitle}>{t('registration.completeInfo')}</Text>

            <View style={styles.listField}>
              <TextInput
                style={styles.listInput}
                value={lastName}
                onChangeText={setLastName}
                placeholder={t('registration.lastName')}
                placeholderTextColor="#b6bac3"
              />
            </View>
            <View style={styles.listField}>
              <TextInput
                style={styles.listInput}
                value={firstName}
                onChangeText={setFirstName}
                placeholder={t('registration.firstName')}
                placeholderTextColor="#b6bac3"
              />
            </View>
            <View style={styles.listField}>
              <TextInput
                style={styles.listInput}
                value={city}
                onChangeText={(value) => {
                  setCity(value);
                  setShowCityOptions(true);
                }}
                onFocus={() => setShowCityOptions(true)}
                placeholder={t('registration.selectCity')}
                placeholderTextColor="#b6bac3"
              />
              <TouchableOpacity
                style={styles.trailingIconButton}
                onPress={() => setShowCityOptions((prev) => !prev)}
              >
                <Icon name={showCityOptions ? 'chevron-up' : 'chevron-down'} size={22} color="#9ca3af" />
              </TouchableOpacity>
            </View>
            {showCityOptions && filteredCityOptions.length > 0 && (
              <View style={styles.cityOptionsWrap}>
                {filteredCityOptions.map((cityOption) => (
                  <TouchableOpacity
                    key={cityOption}
                    style={styles.cityOptionRow}
                    onPress={() => {
                      setCity(cityOption);
                      setShowCityOptions(false);
                    }}
                  >
                    <Text style={styles.cityOptionText}>{cityOption}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}
            <View style={styles.listField}>
              <TextInput
                style={styles.listInput}
                value={curp}
                onChangeText={(value) => setCurp(normalizeCurp(value))}
                placeholder={t('registration.curp')}
                placeholderTextColor="#b6bac3"
                autoCapitalize="characters"
                maxLength={18}
              />
            </View>

            <TouchableOpacity
              onPress={openCurpLookup}
              accessibilityRole="link"
              accessibilityLabel={t('registration.curpHelper')}
              accessibilityHint="Abre el portal oficial del gobierno para consultar tu CURP"
            >
              <Text style={styles.helperWarning}>{t('registration.curpHelper')}</Text>
            </TouchableOpacity>

            <View style={styles.serviceCard}>
              <Text style={styles.serviceLabel}>{t('registration.registrationMode')}</Text>
              <Text style={styles.serviceValue}>{t('registration.carTrips')}</Text>
            </View>

            <View style={styles.listField}>
              <TouchableOpacity
                style={styles.selectFieldButton}
                onPress={() => {
                  setShowVehicleYearOptions((prev) => !prev);
                  setShowVehicleBrandOptions(false);
                  setShowVehicleModelOptions(false);
                }}
                accessibilityRole="combobox"
                accessibilityLabel="Año del vehículo"
                accessibilityValue={{ text: vehicleYear || 'Sin seleccionar' }}
                accessibilityState={{ expanded: showVehicleYearOptions }}
              >
                <Text style={[styles.listInput, !vehicleYear && styles.placeholderText]}>
                  {vehicleYear || 'Año del vehículo'}
                </Text>
                <Icon name={showVehicleYearOptions ? 'chevron-up' : 'chevron-down'} size={22} color="#9ca3af" importantForAccessibility="no" />
              </TouchableOpacity>
            </View>
            {showVehicleYearOptions && (
              <ScrollView style={styles.cityOptionsWrap} nestedScrollEnabled>
                {vehicleYearOptions.map((yearOption) => (
                  <TouchableOpacity
                    key={yearOption}
                    style={styles.cityOptionRow}
                    onPress={() => {
                      setVehicleYear(yearOption);
                      setShowVehicleYearOptions(false);
                    }}
                  >
                    <Text style={styles.cityOptionText}>{yearOption}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            )}

            <View style={styles.listField}>
              <TouchableOpacity
                style={styles.selectFieldButton}
                onPress={() => {
                  setShowVehicleBrandOptions((prev) => !prev);
                  setShowVehicleYearOptions(false);
                  setShowVehicleModelOptions(false);
                }}
                accessibilityRole="combobox"
                accessibilityLabel="Marca del vehículo"
                accessibilityValue={{ text: vehicleBrand || 'Sin seleccionar' }}
                accessibilityState={{ expanded: showVehicleBrandOptions }}
              >
                <Text style={[styles.listInput, !vehicleBrand && styles.placeholderText]}>
                  {vehicleBrand || 'Marca del vehículo'}
                </Text>
                <Icon name={showVehicleBrandOptions ? 'chevron-up' : 'chevron-down'} size={22} color="#9ca3af" importantForAccessibility="no" />
              </TouchableOpacity>
            </View>
            {showVehicleBrandOptions && (
              <ScrollView style={styles.cityOptionsWrap} nestedScrollEnabled>
                {VEHICLE_BRANDS.map((brandOption) => (
                  <TouchableOpacity
                    key={brandOption}
                    style={styles.cityOptionRow}
                    onPress={() => {
                      setVehicleBrand(brandOption);
                      setVehicleModel('');
                      setShowVehicleBrandOptions(false);
                    }}
                  >
                    <Text style={styles.cityOptionText}>{brandOption}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            )}

            <View style={styles.listField}>
              <TouchableOpacity
                style={styles.selectFieldButton}
                onPress={() => {
                  if (!vehicleBrand) {
                    Alert.alert('Vehículo', 'Primero selecciona la marca del vehículo.');
                    return;
                  }
                  setShowVehicleModelOptions((prev) => !prev);
                  setShowVehicleYearOptions(false);
                  setShowVehicleBrandOptions(false);
                }}
                accessibilityRole="combobox"
                accessibilityLabel="Modelo del vehículo"
                accessibilityValue={{ text: vehicleModel || 'Sin seleccionar' }}
                accessibilityState={{ expanded: showVehicleModelOptions }}
                accessibilityHint={!vehicleBrand ? 'Primero selecciona la marca del vehículo' : undefined}
              >
                <Text style={[styles.listInput, !vehicleModel && styles.placeholderText]}>
                  {vehicleModel || t('registration.vehicleModel')}
                </Text>
                <Icon name={showVehicleModelOptions ? 'chevron-up' : 'chevron-down'} size={22} color="#9ca3af" importantForAccessibility="no" />
              </TouchableOpacity>
            </View>
            {showVehicleModelOptions && vehicleModelOptions.length > 0 && (
              <ScrollView style={styles.cityOptionsWrap} nestedScrollEnabled>
                {vehicleModelOptions.map((modelOption) => (
                  <TouchableOpacity
                    key={modelOption}
                    style={styles.cityOptionRow}
                    onPress={() => {
                      setVehicleModel(modelOption);
                      setShowVehicleModelOptions(false);
                    }}
                  >
                    <Text style={styles.cityOptionText}>{modelOption}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            )}
            <View style={styles.listField}>
              <TextInput
                style={styles.listInput}
                value={vehiclePlate}
                onChangeText={setVehiclePlate}
                placeholder={t('registration.vehiclePlate')}
                placeholderTextColor="#b6bac3"
                autoCapitalize="characters"
              />
            </View>

            <Text style={styles.tierTitle}>{t('registration.chooseTier')}</Text>
            {(Object.keys(TIER_CONFIG) as VehicleTier[]).map((tierKey) => {
              const tier = TIER_CONFIG[tierKey];
              const sparklePreset = TIER_SPARKLE_PRESET[tierKey];
              const selected = vehicleTier === tierKey;
              const isDeluxe = tierKey === 'DELUXE';
              const isDeluxeBlack = tierKey === 'DELUXE_BLACK';
              const isDeluxeSUV = tierKey === 'DELUXE_SUV';
              const showSparkle = sparkleTier === tierKey;

              const shineOpacity = sparkleAnim.interpolate({
                inputRange: [0, 0.15, 0.55, 1],
                outputRange: [0, 0.78, 0.5, 0],
              });
              const shineTranslateX = sparkleAnim.interpolate({
                inputRange: [0, 1],
                outputRange: [-180, 260 + sparklePreset.side],
              });

              return (
                <View
                  key={tierKey}
                  style={styles.tierOptionAnimatedWrap}
                >
                  <TouchableOpacity
                    style={[
                      styles.tierOption,
                      selected && styles.tierOptionSelected,
                      selected && styles.tierOptionSelectedGlow,
                      selected && isDeluxe && styles.tierOptionSelectedDeluxe,
                      selected && isDeluxeBlack && styles.tierOptionSelectedBlack,
                      selected && isDeluxeSUV && styles.tierOptionSelectedSUV,
                    ]}
                    onPress={() => triggerTierSelection(tierKey)}
                    activeOpacity={0.9}
                  >
                    <View>
                      <Text style={styles.tierOptionName}>{t(tier.labelKey)}</Text>
                      <Text style={styles.tierOptionDesc}>{t(tier.descriptionKey)}</Text>
                    </View>
                    <View style={styles.tierRightWrap}>
                      <Text style={styles.tierOptionGain}>x{tier.multiplier.toFixed(2)}</Text>
                      <View style={[styles.radio, selected && styles.radioActive]}>
                        {selected && <View style={styles.radioDot} />}
                      </View>
                    </View>

                    {showSparkle && (
                      <Animated.View
                        pointerEvents="none"
                        style={[
                          styles.shineSweep,
                          { backgroundColor: sparklePreset.shineColor },
                          {
                            opacity: shineOpacity,
                            transform: [{ translateX: shineTranslateX }, { rotate: '16deg' }],
                          },
                        ]}
                      />
                    )}
                  </TouchableOpacity>
                </View>
              );
            })}

            <TouchableOpacity
              style={[styles.primaryButton, !isStep2Valid && styles.primaryButtonDisabled]}
              onPress={goToStep3}
              disabled={!isStep2Valid}
              accessibilityRole="button"
              accessibilityLabel={t('registration.continue')}
              accessibilityHint="Continúa al paso 3 para subir tus documentos"
              accessibilityState={{ disabled: !isStep2Valid }}
            >
              <Text style={[styles.primaryButtonText, !isStep2Valid && styles.primaryButtonTextDisabled]}>
                {t('registration.continue')}
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {step === 3 && (
          <View style={styles.sectionWrap}>
            <Text style={styles.sectionTitle}>{t('registration.documentVerification')}</Text>
            <Text style={styles.sectionSubTitle}>{t('registration.uploadInfo')}</Text>

            <View style={styles.docCard}>
              <View style={styles.docRow}>
                <Text style={styles.docLabel}>{t('registration.profilePhoto')}</Text>
              </View>
              <TouchableOpacity
                style={styles.docPickerButton}
                onPress={() => pickDocumentImage('profile')}
                accessibilityRole="button"
                accessibilityLabel={profilePhotoUri ? 'Cambiar foto de perfil' : 'Seleccionar foto de perfil'}
                accessibilityHint="Abre la galería para elegir una foto de perfil"
                accessibilityState={{ checked: Boolean(profilePhotoUri) }}
              >
                <Icon name="image-plus" size={18} color="#0f172a" importantForAccessibility="no" />
                <Text style={styles.docPickerText}>{t('registration.selectImage')}</Text>
              </TouchableOpacity>
              {profilePhotoUri ? (
                <View style={styles.docPreviewWrap}>
                  <Image source={{ uri: profilePhotoUri }} style={styles.docPreviewImage} />
                  <Text style={styles.docFileName}>{getDocumentDisplayName(profilePhotoUri)}</Text>
                </View>
              ) : (
                <Text style={styles.docInputPlaceholder}>{t('registration.galleryOnlyHint')}</Text>
              )}
            </View>

            <View style={styles.docCard}>
              <View style={styles.docRow}>
                <Text style={styles.docLabel}>{t('registration.validLicense')}</Text>
              </View>
              <TouchableOpacity
                style={styles.docPickerButton}
                onPress={() => pickDocumentImage('license')}
                accessibilityRole="button"
                accessibilityLabel={licensePhotoUri ? 'Cambiar licencia de conducir' : 'Seleccionar licencia de conducir'}
                accessibilityHint="Abre la galería para elegir la foto de tu licencia"
                accessibilityState={{ checked: Boolean(licensePhotoUri) }}
              >
                <Icon name="image-plus" size={18} color="#0f172a" importantForAccessibility="no" />
                <Text style={styles.docPickerText}>{t('registration.selectImage')}</Text>
              </TouchableOpacity>
              {licensePhotoUri ? (
                <View style={styles.docPreviewWrap}>
                  <Image source={{ uri: licensePhotoUri }} style={styles.docPreviewImage} />
                  <Text style={styles.docFileName}>{getDocumentDisplayName(licensePhotoUri)}</Text>
                </View>
              ) : (
                <Text style={styles.docInputPlaceholder}>{t('registration.galleryOnlyHint')}</Text>
              )}
            </View>

            <View style={styles.docCard}>
              <View style={styles.docRow}>
                <Text style={styles.docLabel}>{t('registration.validCirculationCard')}</Text>
              </View>
              <TouchableOpacity
                style={styles.docPickerButton}
                onPress={() => pickDocumentImage('circulation')}
                accessibilityRole="button"
                accessibilityLabel={circulationCardPhotoUri ? 'Cambiar tarjeta de circulación' : 'Seleccionar tarjeta de circulación'}
                accessibilityHint="Abre la galería para elegir la foto de tu tarjeta de circulación"
                accessibilityState={{ checked: Boolean(circulationCardPhotoUri) }}
              >
                <Icon name="image-plus" size={18} color="#0f172a" importantForAccessibility="no" />
                <Text style={styles.docPickerText}>{t('registration.selectImage')}</Text>
              </TouchableOpacity>
              {circulationCardPhotoUri ? (
                <View style={styles.docPreviewWrap}>
                  <Image source={{ uri: circulationCardPhotoUri }} style={styles.docPreviewImage} />
                  <Text style={styles.docFileName}>{getDocumentDisplayName(circulationCardPhotoUri)}</Text>
                </View>
              ) : (
                <Text style={styles.docInputPlaceholder}>{t('registration.galleryOnlyHint')}</Text>
              )}
            </View>

            <View style={styles.summaryBox}>
              <Text style={styles.summaryTitle}>{t('registration.earningsSummary')}</Text>
              <Text style={styles.summaryLine}>{t('registration.selectedTier', { tier: t(currentTier.labelKey) })}</Text>
              <Text style={styles.summaryLine}>{t('registration.multiplier', { value: currentTier.multiplier.toFixed(2) })}</Text>
            </View>

            <TouchableOpacity
              style={[styles.primaryButton, !isStep3Valid && styles.primaryButtonDisabled]}
              onPress={submitRegistration}
              disabled={!isStep3Valid || isSubmitting}
              accessibilityRole="button"
              accessibilityLabel={isSubmitting ? 'Enviando registro...' : t('registration.finish')}
              accessibilityHint="Envía tu información y documentos para su revisión"
              accessibilityState={{ disabled: !isStep3Valid || isSubmitting, busy: isSubmitting }}
            >
              <Text style={[styles.primaryButtonText, !isStep3Valid && styles.primaryButtonTextDisabled]}>
                {t('registration.finish')}
              </Text>
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>

      {/* Custom Alert Modal */}
      <Modal visible={!!alertConfig} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            {!!alertConfig?.title && (
              <Text style={styles.modalTitle}>{alertConfig.title}</Text>
            )}
            <Text style={styles.modalMessage}>{alertConfig?.message}</Text>
            <TouchableOpacity
              style={styles.modalBtn}
              onPress={() => {
                const cb = alertConfig?.onConfirm;
                setAlertConfig(null);
                if (cb) cb();
              }}
            >
              <Text style={styles.modalBtnText}>Aceptar</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0b1220',
  },
  content: {
    flexGrow: 1,
    paddingHorizontal: 16,
    paddingTop: 18,
    paddingBottom: 28,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    paddingHorizontal: 6,
  },
  iconButton: {
    width: 36,
    height: 36,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  iconButtonPlaceholder: {
    width: 36,
    height: 36,
  },
  headerLogo: {
    width: 200,
    height: 66,
  },
  helpPill: {
    backgroundColor: 'rgba(255,255,255,0.14)',
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  helpTextPill: {
    color: '#f8fafc',
    fontWeight: '600',
    fontSize: 13,
  },
  progressWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    marginBottom: 14,
  },
  progressDot: {
    width: 20,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#334155',
    marginRight: 6,
  },
  progressDotActive: {
    backgroundColor: '#F5C518',
  },
  progressText: {
    marginLeft: 8,
    color: '#cbd5e1',
    fontSize: 12,
    fontWeight: '600',
  },
  sectionWrap: {
    backgroundColor: '#111111',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#2A2A2A',
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  stepHeadline: {
    fontSize: 32,
    lineHeight: 37,
    fontWeight: '800',
    color: '#FFFFFF',
    marginTop: 16,
    marginBottom: 20,
  },
  countryChip: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 22,
    paddingHorizontal: 16,
    paddingVertical: 8,
    marginBottom: 16,
    backgroundColor: '#ffffff',
  },
  countryText: {
    fontSize: 16,
    color: '#1A1A1A',
    fontWeight: '500',
  },
  phoneInput: {
    fontSize: 30,
    color: '#FFFFFF',
    textAlign: 'center',
    fontWeight: '700',
    letterSpacing: 1,
  },
  underline: {
    height: 2,
    backgroundColor: '#cbd5e1',
    marginTop: 8,
    marginBottom: 28,
  },
  termsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  checkbox: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: '#d1d5db',
    marginRight: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fff',
  },
  checkboxActive: {
    backgroundColor: '#F5C518',
    borderColor: '#F5C518',
  },
  termsText: {
    flex: 1,
    color: '#cbd5e1',
    fontSize: 14,
    lineHeight: 20,
  },
  primaryButton: {
    backgroundColor: '#F5C518',
    borderRadius: 14,
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
  },
  primaryButtonDisabled: {
    backgroundColor: '#2A2A2A',
  },
  primaryButtonText: {
    color: '#0A0A0A',
    fontSize: 19,
    fontWeight: '800',
  },
  primaryButtonTextDisabled: {
    color: '#6B6B6B',
  },
  secondaryLink: {
    marginTop: 18,
    textAlign: 'center',
    color: '#F5C518',
    fontSize: 14,
    fontWeight: '600',
  },
  sectionTitle: {
    fontSize: 24,
    lineHeight: 28,
    fontWeight: '800',
    color: '#FFFFFF',
    marginTop: 8,
    marginBottom: 14,
  },
  sectionSubTitle: {
    color: '#cbd5e1',
    fontSize: 14,
    marginBottom: 14,
  },
  listField: {
    minHeight: 60,
    borderWidth: 1,
    borderColor: '#2A2A2A',
    backgroundColor: '#1A1A1A',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    borderRadius: 12,
    marginBottom: 9,
  },
  listInput: {
    flex: 1,
    fontSize: 16,
    color: '#FFFFFF',
  },
  placeholderText: {
    color: '#b6bac3',
  },
  selectFieldButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  trailingIconButton: {
    paddingLeft: 8,
    paddingVertical: 6,
  },
  cityOptionsWrap: {
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    marginTop: -3,
    marginBottom: 10,
    backgroundColor: '#ffffff',
    overflow: 'hidden',
    maxHeight: 260,
  },
  cityOptionRow: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  cityOptionText: {
    color: '#0f172a',
    fontSize: 15,
  },
  helperWarning: {
    color: '#d97706',
    fontSize: 13,
    marginTop: 6,
    marginBottom: 16,
  },
  serviceCard: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e5e7eb',
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
    marginBottom: 14,
  },
  serviceLabel: {
    color: '#6b7280',
    fontSize: 13,
  },
  serviceValue: {
    color: '#0f172a',
    fontSize: 20,
    marginTop: 4,
    fontWeight: '700',
  },
  tierTitle: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '700',
    marginTop: 10,
    marginBottom: 10,
  },
  tierOptionAnimatedWrap: {
    marginBottom: 10,
  },
  tierOption: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    position: 'relative',
    overflow: 'hidden',
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e5e7eb',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 0,
  },
  tierOptionSelected: {
    borderColor: '#111827',
    borderWidth: 2,
  },
  tierOptionSelectedGlow: {
    shadowColor: '#111827',
    shadowOpacity: 0.2,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 5 },
    elevation: 7,
  },
  tierOptionSelectedDeluxe: {
    borderColor: '#F5C518',
    backgroundColor: 'rgba(245,197,24,0.12)',
  },
  tierOptionSelectedBlack: {
    borderColor: '#F5C518',
    backgroundColor: 'rgba(245,197,24,0.08)',
  },
  tierOptionSelectedSUV: {
    borderColor: '#FFD94A',
    backgroundColor: 'rgba(255,217,74,0.10)',
  },
  tierOptionName: {
    fontSize: 18,
    fontWeight: '700',
    color: '#0f172a',
  },
  tierOptionDesc: {
    fontSize: 13,
    color: '#64748b',
    marginTop: 2,
  },
  tierRightWrap: {
    alignItems: 'flex-end',
    gap: 8,
  },
  tierOptionGain: {
    fontSize: 15,
    color: '#0f172a',
    fontWeight: '700',
  },
  radio: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: '#9ca3af',
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioActive: {
    borderColor: '#F5C518',
  },
  radioDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#F5C518',
  },
  shineSweep: {
    position: 'absolute',
    left: -120,
    top: -50,
    width: 118,
    height: 240,
    borderRadius: 40,
    backgroundColor: '#ffffff',
  },
  docCard: {
    backgroundColor: '#fff',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 12,
  },
  docRow: {
    marginBottom: 6,
  },
  docPickerButton: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginTop: 2,
    marginBottom: 8,
  },
  docPickerText: {
    color: '#0f172a',
    fontSize: 12,
    fontWeight: '600',
  },
  docLabel: {
    color: '#0f172a',
    fontSize: 16,
    fontWeight: '700',
    flexShrink: 1,
  },
  docInputPlaceholder: {
    fontSize: 14,
    color: '#94a3b8',
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
    paddingTop: 10,
    paddingBottom: 2,
  },
  docPreviewWrap: {
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
    paddingTop: 10,
    gap: 8,
  },
  docPreviewImage: {
    width: '100%',
    height: 140,
    borderRadius: 10,
    backgroundColor: '#e2e8f0',
  },
  docFileName: {
    color: '#64748b',
    fontSize: 12,
  },
  summaryBox: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    padding: 14,
    marginTop: 8,
    marginBottom: 10,
  },
  summaryTitle: {
    fontSize: 16,
    color: '#0f172a',
    fontWeight: '700',
    marginBottom: 6,
  },
  summaryLine: {
    color: '#4b5563',
    fontSize: 14,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.85)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalCard: {
    width: '100%',
    backgroundColor: '#161616',
    borderRadius: 24,
    padding: 24,
    borderWidth: 1,
    borderColor: 'rgba(245, 197, 24, 0.15)',
    alignItems: 'center',
    shadowColor: '#F5C518',
    shadowOpacity: 0.1,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  modalTitle: {
    color: '#FFFFFF',
    fontSize: 22,
    fontWeight: '700',
    marginBottom: 12,
    textAlign: 'center',
  },
  modalMessage: {
    color: '#A0A0A0',
    fontSize: 15,
    textAlign: 'center',
    marginBottom: 26,
    lineHeight: 22,
  },
  modalBtn: {
    backgroundColor: '#F5C518',
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 32,
    width: '100%',
    alignItems: 'center',
  },
  modalBtnText: {
    color: '#000000',
    fontSize: 16,
    fontWeight: '800',
  },
});
