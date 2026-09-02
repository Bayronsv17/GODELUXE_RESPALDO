import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  TextInput,
  Alert,
  Image,
  Keyboard,
  Linking,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Icon from 'react-native-vector-icons/Ionicons';
import { launchImageLibrary } from 'react-native-image-picker';
import { useTranslation } from 'react-i18next';
import EdgeToEdgeScreen from '../components/EdgeToEdgeScreen';
import { useDriverStore } from '../store/useDriverStore';
import { useAuthStore } from '../store/useAuthStore';
import { DriverAccount, VehicleTier } from '../types';
import { closeSession } from '../services/authService';
import { releaseDriverSession } from '../services/driverSessionService';
import { submitProviderOnboarding } from '../services/providerOnboardingService';
import { uploadProviderDocumentsIfNeeded } from '../services/documentUploadService';
import { CANONICAL_DRIVER_SERVICES, normalizeServiceType, SERVICE_TIER_CONFIG } from '../constants/driverConstants';
import { saveSecureData } from '../utils/secureStorage';

const PHONE_LENGTH = 10;
const CURP_LOOKUP_URL = 'https://www.gob.mx/curp/';
const VEHICLE_YEARS = Array.from({ length: 2027 - 1980 + 1 }, (_, index) => String(2027 - index));
const SERVICE_DESCRIPTION_KEYS: Record<VehicleTier, string> = {
  'Go Taxi': 'registration.serviceDescriptions.goTaxi',
  'Go Select': 'registration.serviceDescriptions.goSelect',
  'Go Deluxe': 'registration.serviceDescriptions.goDeluxe',
  'Go Crew': 'registration.serviceDescriptions.goCrew',
  'Go Green': 'registration.serviceDescriptions.goGreen',
};

type PhoneNumberInputProps = {
  value: string;
  onChangeText: (value: string) => void;
  editable?: boolean;
};

type VehicleYearPickerProps = {
  value: string;
  placeholder: string;
  isOpen: boolean;
  onToggle: () => void;
  onSelect: (value: string) => void;
};

const getVerifiedMexicanPhone = (...candidates: Array<string | undefined>) => {
  for (const candidate of candidates) {
    const digits = candidate?.replace(/\D/g, '') ?? '';
    const localNumber = digits.startsWith('52') ? digits.slice(2) : digits;
    if (/^\d{10}$/.test(localNumber)) return `+52${localNumber}`;
  }
  return '';
};

const formatMexicanPhone = (phone: string) =>
  phone.replace(/^\+52/, '').replace(/(\d{3})(\d{3})(\d{4})/, '$1 $2 $3');

function PhoneNumberInput({ value, onChangeText, editable = true }: PhoneNumberInputProps) {
  const inputRef = React.useRef<TextInput>(null);

  const handleChangeText = (text: string) => {
    onChangeText(text.replace(/\D/g, '').slice(0, PHONE_LENGTH));
  };

  return (
    <TouchableOpacity
      activeOpacity={0.85}
      style={styles.phoneDigitsWrap}
      onPress={() => editable && inputRef.current?.focus()}
    >
      <View style={styles.phoneDigitsRow}>
        {Array.from({ length: PHONE_LENGTH }, (_, index) => {
          const digit = value[index];
          const isActive = index === Math.min(value.length, PHONE_LENGTH - 1);

          return (
            <React.Fragment key={index}>
              <View style={[styles.phoneDigitSlot, isActive && styles.phoneDigitSlotActive]}>
                <Text style={[styles.phoneDigitText, !digit && styles.phoneDigitPlaceholder]}>
                  {digit || '0'}
                </Text>
              </View>
              {(index === 2 || index === 5) && <View style={styles.phoneDigitGap} />}
            </React.Fragment>
          );
        })}
      </View>
      <TextInput
        ref={inputRef}
        style={styles.phoneHiddenInput}
        value={value}
        onChangeText={handleChangeText}
        keyboardType="number-pad"
        textContentType="telephoneNumber"
        autoComplete="tel"
        maxLength={PHONE_LENGTH}
        autoFocus={editable}
        editable={editable}
        caretHidden
      />
    </TouchableOpacity>
  );
}

function VehicleYearPicker({ value, placeholder, isOpen, onToggle, onSelect }: VehicleYearPickerProps) {
  return (
    <View>
      <TouchableOpacity
        activeOpacity={0.75}
        style={[styles.yearSelect, isOpen && styles.yearSelectOpen]}
        onPress={onToggle}
      >
        <Text style={[styles.yearSelectText, !value && styles.yearSelectPlaceholder]}>
          {value || placeholder}
        </Text>
        <Icon name={isOpen ? 'chevron-up' : 'chevron-down'} size={20} color="#8E8E93" />
      </TouchableOpacity>

      {isOpen && (
        <ScrollView
          style={styles.yearDropdown}
          nestedScrollEnabled
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator
        >
          {VEHICLE_YEARS.map((year) => {
            const isSelected = year === value;

            return (
              <TouchableOpacity
                key={year}
                activeOpacity={0.75}
                style={[styles.yearOption, isSelected && styles.yearOptionSelected]}
                onPress={() => onSelect(year)}
              >
                <Text style={[styles.yearOptionText, isSelected && styles.yearOptionTextSelected]}>
                  {year}
                </Text>
                {isSelected && <Icon name="checkmark" size={18} color="#1C1C1E" />}
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
}


export default function DriverRegistrationScreen() {
  const { t } = useTranslation();
  
  const { driverAccount, setDriverAccount } = useDriverStore();
  const { authUser, setAuthUser } = useAuthStore();
  // Email sign-in does not verify a phone number. Only prefill Cognito's
  // explicit phone claim; never infer a phone from digits in a username/email.
  const verifiedPhone = getVerifiedMexicanPhone(authUser?.phone);
  const verifiedCellphone = verifiedPhone.replace(/^\+52/, '');

  const [step, setStep] = useState(1);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitProgressLabel, setSubmitProgressLabel] = useState('');
  const [isExiting, setIsExiting] = useState(false);
  const [footerHeight, setFooterHeight] = useState(0);

  // Validaciones con RegEx
  const regexName = /^[a-zA-ZáéíóúÁÉÍÓÚñÑ ]+$/;
  const regexPhone = /^\d{10}$/;
  const regexCurp = /^[A-Z]{4}\d{6}[HM][A-Z]{5}[A-Z0-9]\d$/;
  const regexYear = /^(19|20)\d{2}$/;
  const regexPlate = /^[A-Z0-9-]{6,10}$/;

  // Step 1: Phone
  const [cellphone, setCellphone] = useState(verifiedCellphone);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const isStep1Valid = regexPhone.test(cellphone) && acceptedTerms;

  React.useEffect(() => {
    if (verifiedCellphone) setCellphone(verifiedCellphone);
  }, [verifiedCellphone]);

  // Step 2: Datos de la persona
  const [lastName, setLastName] = useState('');
  const [firstName, setFirstName] = useState('');
  const [city, setCity] = useState('');
  const [curp, setCurp] = useState('');

  const isStep2Valid =
    regexName.test(lastName.trim()) &&
    regexName.test(firstName.trim()) &&
    city.trim().length > 2 &&
    regexCurp.test(curp.trim().toUpperCase());

  // Step 3: Datos del vehículo
  const [vehicleBrand, setVehicleBrand] = useState('');
  const [vehicleModel, setVehicleModel] = useState('');
  const [vehicleYear, setVehicleYear] = useState('');
  const [vehiclePlate, setVehiclePlate] = useState('');
  const [licenseNumberText, setLicenseNumberText] = useState('');
  const [autoColor, setAutoColor] = useState('');
  const [selectedTier, setSelectedTier] = useState<VehicleTier>('Go Taxi');
  const [isYearPickerOpen, setIsYearPickerOpen] = useState(false);
  const canonicalSelectedTier = normalizeServiceType(selectedTier) ?? 'Go Taxi';

  const isStep3Valid =
    vehicleBrand.trim().length >= 2 &&
    vehicleModel.trim().length >= 2 &&
    regexYear.test(vehicleYear) &&
    regexPlate.test(vehiclePlate.trim().toUpperCase()) &&
    licenseNumberText.trim().length >= 5 &&
    regexName.test(autoColor.trim()); // Validar color aquí

  const [inePhotoUri, setInePhotoUri] = useState('');
  const [licensePhotoUri, setLicensePhotoUri] = useState('');
  const [profilePhotoUri, setProfilePhotoUri] = useState('');
  const [circulationCardPhotoUri, setCirculationCardPhotoUri] = useState('');

  const uploadedDocsCount = [
    inePhotoUri,
    licensePhotoUri,
    profilePhotoUri,
    circulationCardPhotoUri,
  ].filter(x => x.trim().length > 0).length;
  
  const isStep4Valid = !!selectedTier;
  
  const isStep5Valid = uploadedDocsCount === 4;

  // Navigation
  const handleNext = () => setStep(step + 1);
  const handleBack = () => { if (step > 1) setStep(step - 1); };
  const openCurpLookup = async () => {
    try {
      const supported = await Linking.canOpenURL(CURP_LOOKUP_URL);
      if (!supported) {
        throw new Error('Unsupported URL');
      }
      await Linking.openURL(CURP_LOOKUP_URL);
    } catch {
      Alert.alert(
        t('registration.linkOpenErrorTitle', 'Could not open the link'),
        t('registration.linkOpenErrorMessage', { url: CURP_LOOKUP_URL }),
      );
    }
  };
  const handleExit = async () => {
    if (isSubmitting || isExiting) return;
    setIsExiting(true);
    Keyboard.dismiss();
    try {
      await AsyncStorage.removeItem('@registration_draft');
      await releaseDriverSession().catch(() => undefined);
      await closeSession();
    } catch {
      // A stale Cognito session should not keep the user trapped in onboarding.
    } finally {
      setDriverAccount(null);
      setAuthUser(null);
      setIsExiting(false);
    }
  };

  // Autoguardado y Carga de datos
  React.useEffect(() => {
    const loadSavedData = async () => {
      try {
        const saved = await AsyncStorage.getItem('@registration_draft');
        let localData = saved ? JSON.parse(saved) : null;
        
        void 0;

        // Después de un rechazo se conservan los datos del perfil, pero nunca
        // las rutas de documentos anteriores: deben seleccionarse cuatro fotos nuevas.
        if (driverAccount?.status === 'REJECTED') {
          await AsyncStorage.removeItem('@registration_draft');
          setCellphone(verifiedCellphone || driverAccount.phone?.replace('+52', '') || '');
          setLastName(driverAccount.lastName || '');
          setFirstName(driverAccount.firstName || '');
          setCity(driverAccount.city || '');
          setCurp(driverAccount.curp || '');
          
          setVehicleBrand(driverAccount.vehicleBrand || '');
          setVehicleModel(driverAccount.vehicleModel || '');
          setVehicleYear(driverAccount.vehicleYear || '');
          setAutoColor(driverAccount.autoColor || '');
          setLicenseNumberText(driverAccount.licenseNumberText || '');
          
          setVehiclePlate(driverAccount.vehiclePlate || '');
          
          setInePhotoUri('');
          setLicensePhotoUri('');
          setProfilePhotoUri('');
          setCirculationCardPhotoUri('');
          
          setSelectedTier(normalizeServiceType(driverAccount.vehicleTier) ?? 'Go Taxi');
          
          return;
        }

        // Si no estamos rechazados, usamos el borrador normal (flujo de registro inicial)
        if (localData) {
          setCellphone(verifiedCellphone || localData.cellphone || '');
          setLastName(localData.lastName || '');
          setFirstName(localData.firstName || '');
          setCity(localData.city || '');
          setCurp(localData.curp || '');
          setVehicleBrand(localData.vehicleBrand || '');
          setVehicleModel(localData.vehicleModel || '');
          setVehicleYear(localData.vehicleYear || '');
          setVehiclePlate(localData.vehiclePlate || '');
          setLicenseNumberText(localData.licenseNumberText || '');
          setAutoColor(localData.autoColor || '');
          
          if (localData.inePhotoUri) setInePhotoUri(localData.inePhotoUri);
          if (localData.licensePhotoUri) setLicensePhotoUri(localData.licensePhotoUri);
          if (localData.profilePhotoUri) setProfilePhotoUri(localData.profilePhotoUri);
          if (localData.circulationCardPhotoUri) setCirculationCardPhotoUri(localData.circulationCardPhotoUri);
          if (localData.selectedTier) {
            setSelectedTier(normalizeServiceType(localData.selectedTier) ?? 'Go Taxi');
          }
          
          if (localData.step) setStep(localData.step);
        }
      } catch {}
    };
    loadSavedData();
  }, [driverAccount, verifiedCellphone]);

  React.useEffect(() => {
    const saveData = async () => {
      const draft = {
        cellphone, lastName, firstName, city, curp,
        vehicleBrand, vehicleModel, vehicleYear, vehiclePlate,
        licenseNumberText, autoColor, inePhotoUri,
        licensePhotoUri, profilePhotoUri, circulationCardPhotoUri,
        selectedTier: canonicalSelectedTier,
        step
      };
      await AsyncStorage.setItem('@registration_draft', JSON.stringify(draft));
    };
    saveData();
  }, [
    cellphone, lastName, firstName, city, curp,
    vehicleBrand, vehicleModel, vehicleYear, vehiclePlate,
    licenseNumberText, autoColor, inePhotoUri,
    licensePhotoUri, profilePhotoUri, circulationCardPhotoUri,
    canonicalSelectedTier,
    step
  ]);

  const pickDocumentImage = async (field: 'ine' | 'license' | 'profile' | 'circulation') => {
    const result = await launchImageLibrary({ mediaType: 'photo', selectionLimit: 1 });
    if (result.didCancel || !result.assets || result.assets.length === 0) return;
    const uri = result.assets[0].uri || '';
    if (!uri) return;

    if (field === 'ine') {
      setInePhotoUri(uri);
    } else if (field === 'license') {
      setLicensePhotoUri(uri);
    } else if (field === 'profile') {
      setProfilePhotoUri(uri);
    } else if (field === 'circulation') {
      setCirculationCardPhotoUri(uri);
    }
  };

  const submitRegistration = async () => {
    if (!authUser || !isStep5Valid) return;
    setIsSubmitting(true);
    setSubmitProgressLabel(t('registration.preparingDocuments', 'Preparing documents...'));
    try {
      const account: DriverAccount = {
        userId: authUser.userId,
        phone: authUser.phone || `+52${cellphone}`,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        city: city.trim(),
        curp: curp.trim(),
        serviceType: 'AUTO',
        vehicleBrand: vehicleBrand.trim(),
        vehicleModel: vehicleModel.trim(),
        vehicleYear: vehicleYear.trim(),
        vehiclePlate: vehiclePlate.trim(),
        vehicleTier: canonicalSelectedTier,
        licenseNumberText: licenseNumberText.trim(),
        autoColor: autoColor.trim(),
        earningsMultiplier: SERVICE_TIER_CONFIG[canonicalSelectedTier].multiplier,
        documents: {
          profilePhotoUri,
          licensePhotoUri,
          inePhotoUri,
          circulationCardPhotoUri,
        },
        createdAt: new Date().toISOString(),
        status: 'PENDING_APPROVAL',
      };

      // 1. Subir archivos a S3 si es necesario
      const accountWithS3Links = await uploadProviderDocumentsIfNeeded(authUser, account, {
        onProgress: ({ completed, total }) => {
          if (total > 0 && completed > 0) {
            setSubmitProgressLabel(t('registration.uploadingDocumentsProgress', {
              completed,
              total,
            }));
          }
        },
      });

      // 2. Registrar/Actualizar en AppSync
      setSubmitProgressLabel(t('registration.savingRegistration', 'Saving registration...'));
      await submitProviderOnboarding(authUser, accountWithS3Links);

      // Limpiar borrador tras éxito
      setSubmitProgressLabel(t('registration.finishingRegistration', 'Finishing...'));
      await AsyncStorage.removeItem('@registration_draft');
      
      const finalPayload = { ...accountWithS3Links, status: 'PENDING_APPROVAL' } as DriverAccount;
      setDriverAccount(finalPayload);
      
      await saveSecureData(`@godeluxe_driver_account:${authUser.userId}`, JSON.stringify(finalPayload));
      
    } catch (e: any) {
      void 0;
      const gqlError = e.errors?.[0]?.message || e.message || t('registration.connectionError', 'Connection error');
      Alert.alert(t('registration.registrationErrorTitle', 'Registration error'), gqlError);
    } finally {
      setIsSubmitting(false);
      setSubmitProgressLabel('');
    }
  };

  const TopHeader = () => (
    <View style={styles.headerRow}>
      <View style={styles.headerLeft}>
        {step > 1 ? (
          <TouchableOpacity onPress={handleBack} style={styles.iconBtn}>
            <Icon name="chevron-back" size={26} color="#1C1C1E" />
          </TouchableOpacity>
        ) : (
          <View style={{width: 40}} />
        )}
        <TouchableOpacity onPress={handleExit} style={styles.iconBtn} disabled={isExiting}>
          <Icon name="close" size={26} color="#1C1C1E" />
        </TouchableOpacity>
        <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72}>Registro de conductor</Text>
      </View>
    </View>
  );

  return (
    <EdgeToEdgeScreen style={styles.root} keyboardAvoiding={false} testID="registration-safe-screen">
      <TopHeader />
      
      {/* ── Barra de Progreso VIP ────────────────── */}
      <View style={styles.progressContainer}>
        <View style={styles.progressTrack}>
          <View style={[styles.progressBar, { width: `${(step / 5) * 100}%` }]} />
        </View>
        <Text style={styles.progressText}>{t('registration.stepCounter', { step })}</Text>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          testID="registration-scroll"
          contentContainerStyle={[styles.scrollContent, { paddingBottom: footerHeight + 24 }]}
          keyboardShouldPersistTaps="handled"
        >
          
          {driverAccount?.status === 'REJECTED' && (
            <View style={styles.rejectionBanner}>
              <Icon name="alert-circle" size={24} color="#FF3B30" />
              <View style={{ flex: 1 }}>
                <Text style={styles.rejectionTitle}>{t('registration.documentsRejected', 'Documents rejected')}</Text>
                <Text style={styles.rejectionText}>
                  {driverAccount.rejectionReason || t('registration.rejectionFallback', 'Please review your documents and try again.')}
                </Text>
              </View>
            </View>
          )}

          {step === 1 && (
            <View style={styles.stepBlock}>
              <Text style={styles.mainTitle}>{verifiedPhone ? 'Tu número está verificado' : 'Ingresa tu número celular'}</Text>

              {verifiedPhone ? (
                <View style={styles.verifiedPhoneRow}>
                  <View style={styles.verifiedPhoneIcon}>
                    <Icon name="checkmark" size={18} color="#FFFFFF" />
                  </View>
                  <View>
                    <Text style={styles.verifiedPhoneNumber}>+52 {formatMexicanPhone(verifiedPhone)}</Text>
                    <Text style={styles.verifiedPhoneCaption}>Número verificado por SMS</Text>
                  </View>
                </View>
              ) : (
                <View style={styles.phoneInputRow}>
                <View style={styles.countryCodeBox}>
                  <Text style={styles.countryCodeText}>🇲🇽 +52</Text>
                  <Icon name="chevron-down" size={16} color="#1C1C1E" />
                </View>
                  <PhoneNumberInput value={cellphone} onChangeText={setCellphone} />
                </View>
              )}
              
              <TouchableOpacity style={styles.termsRow} onPress={() => setAcceptedTerms(!acceptedTerms)}>
                <View style={[styles.checkbox, acceptedTerms && styles.checkboxActive]}>
                  {acceptedTerms && <Icon name="checkmark" size={14} color="#FFF" />}
                </View>
                <Text style={styles.termsText}>
                  He leído y acepto los Términos y condiciones
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {step === 2 && (
            <View style={styles.stepBlock}>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>{t('registration.lastNamePlural', 'Last name(s)')}</Text>
                <TextInput style={styles.cleanInput} value={lastName} onChangeText={setLastName} />
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>{t('registration.firstNamePlural', 'First name(s)')}</Text>
                <TextInput style={styles.cleanInput} value={firstName} onChangeText={setFirstName} />
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>{t('registration.city', 'City')}</Text>
                <TextInput style={styles.cleanInput} value={city} onChangeText={setCity} />
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>CURP</Text>
                <TextInput 
                  style={styles.cleanInput} 
                  value={curp} 
                  onChangeText={(txt) => setCurp(txt.toUpperCase())} 
                  autoCapitalize="characters" 
                  maxLength={18}
                  placeholder="ABCD123456HXXXXX00"
                  placeholderTextColor="#C7C7CC"
                />
                <TouchableOpacity activeOpacity={0.7} onPress={openCurpLookup}>
                  <Text style={styles.linkText}>{t('registration.curpHelper', 'To find your CURP click the following link')}</Text>
                </TouchableOpacity>
              </View>

            </View>
          )}

          {step === 3 && (
            <View style={styles.stepBlock}>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>{t('registration.vehicleYear', 'Vehicle year')}</Text>
                <VehicleYearPicker
                  value={vehicleYear}
                  placeholder={t('registration.yearPlaceholder', 'Select the year')}
                  isOpen={isYearPickerOpen}
                  onToggle={() => setIsYearPickerOpen((current) => !current)}
                  onSelect={(year) => {
                    setVehicleYear(year);
                    setIsYearPickerOpen(false);
                  }}
                />
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>{t('registration.vehicleBrand', 'Vehicle brand')}</Text>
                <TextInput style={styles.cleanInput} value={vehicleBrand} onChangeText={setVehicleBrand} />
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>{t('registration.vehicleModel', 'Vehicle model')}</Text>
                <TextInput style={styles.cleanInput} value={vehicleModel} onChangeText={setVehicleModel} />
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>{t('registration.vehiclePlate', 'License plate')}</Text>
                <TextInput 
                  style={styles.cleanInput} 
                  value={vehiclePlate} 
                  onChangeText={(txt) => setVehiclePlate(txt.toUpperCase())} 
                  autoCapitalize="characters" 
                />
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>{t('registration.driverLicenseNumber', 'Driver license number')}</Text>
                <TextInput style={styles.cleanInput} value={licenseNumberText} onChangeText={setLicenseNumberText} autoCapitalize="characters" />
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>{t('registration.carColor', 'Car color')}</Text>
                <TextInput style={styles.cleanInput} value={autoColor} onChangeText={setAutoColor} placeholder={t('registration.carColorExample', 'Ex: Black')} placeholderTextColor="#C7C7CC" />
              </View>

            </View>
          )}

          {step === 4 && (
            <View style={styles.stepBlock}>
              <Text style={styles.mainTitle}>{t('registration.serviceTitle', 'Ways to drive and more')}</Text>
              <Text style={styles.stepDesc}>{t('registration.serviceDescription', 'Select the type of service you will offer with your vehicle.')}</Text>

              <View style={styles.tierList}>
                {CANONICAL_DRIVER_SERVICES.map((key) => {
                  const item = SERVICE_TIER_CONFIG[key];
                  const isActive = canonicalSelectedTier === key;
                  return (
                    <TouchableOpacity
                      key={key}
                      style={[
                        styles.tierCard, 
                        isActive && styles.tierCardActive,
                        isActive && { borderColor: item.color }
                      ]}
                      onPress={() => setSelectedTier(key)}
                      activeOpacity={0.8}
                    >
                      <Image source={item.image} style={styles.tierCarImage} resizeMode="contain" />
                      
                      <View style={styles.tierInfo}>
                        <View style={styles.tierHeaderRow}>
                          <Text style={[styles.tierLabel, isActive && { color: item.color }]}>{item.label}</Text>
                          {item.multiplier > 1 && (
                             <View style={[styles.multiplierBadge, { backgroundColor: isActive ? item.color : '#E8F5E9' }]}>
                               <Text style={[styles.multiplierText, isActive && { color: '#FFF' }]}>{t('registration.earningsIncrease', { value: Math.round((item.multiplier - 1) * 100) })}</Text>
                             </View>
                          )}
                        </View>
                        <Text style={styles.tierDesc}>{t(SERVICE_DESCRIPTION_KEYS[key], item.desc)}</Text>
                      </View>

                      <View style={[styles.radio, isActive && { borderColor: item.color }]}>
                        {isActive && <View style={[styles.radioInner, { backgroundColor: item.color }]} />}
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          )}

          {step === 5 && (
            <View style={styles.stepBlock}>
              <View style={styles.docHeaderTitleRow}>
                 <Text style={styles.docMainTitle} numberOfLines={2}>{t('registration.requiredDocuments', 'Required documents')}</Text>
                 <View style={{ flex: 1, minWidth: 10 }} />
                 <Text style={styles.docCounterText} numberOfLines={1}>
                    <Text style={{ fontWeight: '800', color: '#1C1C1E' }}>{uploadedDocsCount}</Text> / 4 {t('registration.files', 'files')}
                 </Text>
              </View>

              <TouchableOpacity style={styles.docItemRow} onPress={() => pickDocumentImage('ine')}>
                <View style={styles.docItemIconBox}><Icon name="document-text" size={20} color="#8E8E93" /></View>
                <View style={styles.docItemInfo}>
                  <Text style={styles.docItemTitle} numberOfLines={2}>{t('registration.officialId', 'Official ID (INE/IFE)')}</Text>
                  {!inePhotoUri ? <Text style={styles.docItemPending}>{t('registration.uploadFirst', 'We suggest uploading this first.')}</Text> : <Text style={styles.docItemSuccess}>{t('registration.documentUploaded', 'Document uploaded')}</Text>}
                </View>
                <Icon name="chevron-forward" size={18} color="#C7C7CC" />
              </TouchableOpacity>

              <TouchableOpacity style={styles.docItemRow} onPress={() => pickDocumentImage('license')}>
                <View style={styles.docItemIconBox}><Icon name="document-text" size={20} color="#8E8E93" /></View>
                <View style={styles.docItemInfo}>
                  <Text style={styles.docItemTitle} numberOfLines={2}>{t('registration.license', 'Driver license')}</Text>
                  {!licensePhotoUri ? <Text style={styles.docItemNeutral}>{t('registration.tapUpload', 'Tap here to upload a document')}</Text> : <Text style={styles.docItemSuccess}>{t('registration.documentUploaded', 'Document uploaded')}</Text>}
                </View>
                <Icon name="chevron-forward" size={18} color="#C7C7CC" />
              </TouchableOpacity>

              <TouchableOpacity style={styles.docItemRow} onPress={() => pickDocumentImage('profile')}>
                <View style={styles.docItemIconBox}><Icon name="document-text" size={20} color="#8E8E93" /></View>
                <View style={styles.docItemInfo}>
                  <Text style={styles.docItemTitle} numberOfLines={2}>{t('registration.profilePhotoTitle', 'Profile photo')}</Text>
                  {!profilePhotoUri ? <Text style={styles.docItemNeutral}>{t('registration.tapUpload', 'Tap here to upload a document')}</Text> : <Text style={styles.docItemSuccess}>{t('registration.documentUploaded', 'Document uploaded')}</Text>}
                </View>
                <Icon name="chevron-forward" size={18} color="#C7C7CC" />
              </TouchableOpacity>

              <TouchableOpacity style={styles.docItemRow} onPress={() => pickDocumentImage('circulation')}>
                <View style={styles.docItemIconBox}><Icon name="document-text" size={20} color="#8E8E93" /></View>
                <View style={styles.docItemInfo}>
                  <Text style={styles.docItemTitle} numberOfLines={2}>{t('registration.circulationCard', 'Valid vehicle registration card')}</Text>
                  {!circulationCardPhotoUri ? <Text style={styles.docItemNeutral}>{t('registration.tapUpload', 'Tap here to upload a document')}</Text> : <Text style={styles.docItemSuccess}>{t('registration.documentUploaded', 'Document uploaded')}</Text>}
                </View>
                <Icon name="chevron-forward" size={18} color="#C7C7CC" />
              </TouchableOpacity>
              
              <Text style={styles.disclaimerText}>
                {t('registration.documentsDisclaimer', 'Note\nThe documents you upload will be saved. Your data will be handled according to the Privacy Notice terms.')}
              </Text>
            </View>
          )}

        </ScrollView>
      </KeyboardAvoidingView>

      <View
        testID="registration-footer"
        style={styles.bottomFixedWrap}
        onLayout={(event) => setFooterHeight(event.nativeEvent.layout.height)}
      >
        {step === 1 && (
          <TouchableOpacity style={[styles.mainBtn, !isStep1Valid && styles.disabledBtn]} disabled={!isStep1Valid} onPress={handleNext}>
            <Text style={[styles.mainBtnText, !isStep1Valid && styles.disabledBtnText]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82}>{t('registration.nextStep', 'Next step')}</Text>
          </TouchableOpacity>
        )}
        
        {step === 2 && (
          <TouchableOpacity style={[styles.mainBtn, !isStep2Valid && styles.disabledBtn]} disabled={!isStep2Valid} onPress={handleNext}>
            <Text style={[styles.mainBtnText, !isStep2Valid && styles.disabledBtnText]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82}>{t('registration.nextStep', 'Next step')}</Text>
          </TouchableOpacity>
        )}

        {step === 3 && (
          <TouchableOpacity style={[styles.mainBtn, !isStep3Valid && styles.disabledBtn]} disabled={!isStep3Valid} onPress={handleNext}>
            <Text style={[styles.mainBtnText, !isStep3Valid && styles.disabledBtnText]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82}>{t('registration.nextStep', 'Next step')}</Text>
          </TouchableOpacity>
        )}

        {step === 4 && (
          <TouchableOpacity style={[styles.mainBtn, !isStep4Valid && styles.disabledBtn]} disabled={!isStep4Valid} onPress={handleNext}>
            <Text style={[styles.mainBtnText, !isStep4Valid && styles.disabledBtnText]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82}>{t('registration.nextStep', 'Next step')}</Text>
          </TouchableOpacity>
        )}

        {step === 5 && (
          <TouchableOpacity 
            style={[styles.mainBtn, (!isStep5Valid || isSubmitting) && styles.disabledBtn]} 
            disabled={!isStep5Valid || isSubmitting} 
            onPress={submitRegistration}
          >
            <Text
              style={[styles.mainBtnText, (!isStep5Valid || isSubmitting) && styles.disabledBtnText]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.82}
            >
              {isSubmitting ? (submitProgressLabel || t('registration.preparingDocuments', 'Preparing documents...')) : t('registration.finishRegistration', 'Finish registration')}
            </Text>
          </TouchableOpacity>
        )}
      </View>

    </EdgeToEdgeScreen>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#FFFFFF' },
  headerRow: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6'
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  iconBtn: {
    padding: 8,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#1C1C1E',
    marginLeft: 8,
    flex: 1,
    minWidth: 0,
  },
  scrollContent: {
    flexGrow: 1,
    paddingTop: 16,
    paddingBottom: 24,
  },
  stepBlock: {
    paddingHorizontal: 24,
  },
  
  rejectionBanner: {
    flexDirection: 'row',
    backgroundColor: '#FFF5F5',
    padding: 16,
    marginHorizontal: 24,
    marginBottom: 24,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#FFE5E5',
    gap: 12,
    alignItems: 'center',
  },
  rejectionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FF3B30',
    marginBottom: 2,
  },
  rejectionText: {
    fontSize: 13,
    color: '#636366',
    lineHeight: 18,
  },

  mainTitle: { fontSize: 26, fontWeight: '700', color: '#1C1C1E', marginBottom: 32 },
  phoneInputRow: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: '#E5E5EA', paddingBottom: 12, marginBottom: 24, minWidth: 0 },
  verifiedPhoneRow: { flexDirection: 'row', alignItems: 'center', gap: 12, borderBottomWidth: 1, borderBottomColor: '#E5E5EA', paddingBottom: 18, marginBottom: 24 },
  verifiedPhoneIcon: { width: 30, height: 30, borderRadius: 15, backgroundColor: '#15803D', alignItems: 'center', justifyContent: 'center' },
  verifiedPhoneNumber: { color: '#1C1C1E', fontSize: 18, fontWeight: '700' },
  verifiedPhoneCaption: { color: '#6E6E73', fontSize: 13, marginTop: 3 },
  countryCodeBox: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#F3F4F6', paddingHorizontal: 10, paddingVertical: 9, borderRadius: 20, marginRight: 10, gap: 4, flexShrink: 0 },
  countryCodeText: { color: '#1C1C1E', fontSize: 14, fontWeight: '600' },
  phoneDigitsWrap: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
  },
  phoneDigitsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  phoneDigitSlot: {
    width: 13,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderBottomWidth: 1,
    borderBottomColor: 'transparent',
  },
  phoneDigitSlotActive: {
    borderBottomColor: '#1C1C1E',
  },
  phoneDigitText: {
    color: '#1C1C1E',
    fontSize: 19,
    fontWeight: '700',
    textAlign: 'center',
  },
  phoneDigitPlaceholder: {
    color: '#C7C7CC',
  },
  phoneDigitGap: {
    width: 4,
  },
  phoneHiddenInput: {
    position: 'absolute',
    width: 1,
    height: 1,
    opacity: 0,
  },
  termsRow: { flexDirection: 'row', alignItems: 'center', marginTop: 12 },
  checkbox: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: '#C7C7CC', marginRight: 12, alignItems: 'center', justifyContent: 'center' },
  checkboxActive: { backgroundColor: '#1C1C1E', borderColor: '#1C1C1E' },
  termsText: { flex: 1, color: '#636366', fontSize: 13 },

  inputGroup: {
    marginBottom: 24,
  },
  inputLabel: {
    color: '#6b7280',
    fontSize: 14,
    marginBottom: 8,
  },
  cleanInput: {
    fontSize: 18,
    color: '#1C1C1E',
    paddingVertical: 4,
    paddingHorizontal: 0,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E5EA',
  },
  yearSelect: {
    minHeight: 34,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: '#E5E5EA',
    paddingBottom: 8,
  },
  yearSelectOpen: {
    borderBottomColor: '#1C1C1E',
  },
  yearSelectText: {
    color: '#1C1C1E',
    fontSize: 18,
    fontWeight: '600',
  },
  yearSelectPlaceholder: {
    color: '#8E8E93',
    fontWeight: '400',
  },
  yearDropdown: {
    maxHeight: 216,
    marginTop: 8,
    borderWidth: 1,
    borderColor: '#E5E5EA',
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
  },
  yearOption: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  yearOptionSelected: {
    backgroundColor: '#F5F5F5',
  },
  yearOptionText: {
    color: '#1C1C1E',
    fontSize: 17,
  },
  yearOptionTextSelected: {
    fontWeight: '700',
  },
  linkText: {
    color: '#FF6A00',
    fontSize: 13,
    marginTop: 8,
  },

  stepDesc: {
    fontSize: 14,
    color: '#636366',
    marginBottom: 24,
    lineHeight: 20,
  },
  tierList: {
    gap: 12,
    marginBottom: 32,
  },
  tierCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 20,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: '#F3F4F6',
    backgroundColor: '#FFFFFF',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.04,
    shadowRadius: 12,
    elevation: 3,
  },
  tierCardActive: {
    backgroundColor: '#FFFFFF',
    shadowOpacity: 0.1,
    shadowRadius: 15,
    elevation: 6,
  },
  progressContainer: {
    paddingHorizontal: 24,
    paddingTop: 8,
    paddingBottom: 16,
  },
  progressTrack: {
    height: 6,
    backgroundColor: '#F3F4F6',
    borderRadius: 3,
    overflow: 'hidden',
    marginBottom: 8,
  },
  progressBar: {
    height: '100%',
    backgroundColor: '#1C1C1E',
    borderRadius: 3,
  },
  progressText: {
    fontSize: 12,
    color: '#8E8E93',
    fontWeight: '600',
    textAlign: 'right',
  },
  tierCarImage: {
    width: 75,
    height: 52,
    marginRight: 16,
  },
  tierInfo: {
    flex: 1,
    minWidth: 0,
    marginRight: 12,
  },
  tierHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
    gap: 8,
    flexWrap: 'wrap',
  },
  tierLabel: {
    fontSize: 17,
    fontWeight: '700',
    color: '#1C1C1E',
  },
  multiplierBadge: {
    backgroundColor: '#E8F5E9',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  multiplierText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#2E7D32',
    textTransform: 'uppercase',
  },
  tierDesc: {
    fontSize: 13,
    color: '#636366',
    lineHeight: 18,
  },
  radio: { 
    width: 22, 
    height: 22, 
    borderRadius: 11, 
    borderWidth: 2, 
    borderColor: '#C7C7CC', 
    alignItems: 'center', 
    justifyContent: 'center' 
  },
  radioActive: { borderColor: '#1C1C1E' },
  radioInner: { width: 12, height: 12, borderRadius: 6, backgroundColor: '#1C1C1E' },

  docHeaderTitleRow: { flexDirection: 'row', alignItems: 'center', width: '100%', marginBottom: 20 },
  docMainTitle: { fontSize: 20, fontWeight: '700', color: '#1C1C1E', flex: 1, minWidth: 0 },
  docCounterText: { fontSize: 16, fontWeight: '600', color: '#6b7280', flexShrink: 0 },
  
  docItemRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: '#F3F4F6' },
  docItemIconBox: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#F3F4F6', alignItems: 'center', justifyContent: 'center', marginRight: 16 },
  docItemInfo: { flex: 1, minWidth: 0 },
  docItemTitle: { color: '#1C1C1E', fontSize: 16, fontWeight: '700', marginBottom: 2 },
  docItemNeutral: { color: '#8E8E93', fontSize: 14 },
  docItemPending: { color: '#FF6A00', fontSize: 14 },
  docItemSuccess: { color: '#34C759', fontSize: 14 },
  inlineColorInput: { padding: 0, margin: 0, fontSize: 14, color: '#1C1C1E', marginTop: 2 },
  
  disclaimerText: { color: '#8E8E93', fontSize: 13, marginTop: 24, lineHeight: 18 },

  bottomFixedWrap: {
    paddingHorizontal: 24,
    paddingTop: 16,
    paddingBottom: 16,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#f3f4f6',
  },
  mainBtn: {
    backgroundColor: '#1C1C1E',
    borderRadius: 12,
    height: 56,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    elevation: 3,
  },
  disabledBtn: {
    backgroundColor: '#F3F4F6',
    shadowOpacity: 0,
    elevation: 0,
  },
  mainBtnText: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
    flexShrink: 1,
    textAlign: 'center',
  },
  disabledBtnText: {
    color: '#D1D5DB',
  },
});
