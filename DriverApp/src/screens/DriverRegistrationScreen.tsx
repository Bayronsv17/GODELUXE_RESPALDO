import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Image,
  TextInput,
  Linking,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { useTranslation } from 'react-i18next';
import { RegistrationField } from '../components/RegistrationField';
import { FinancialProfileFields } from '../components/FinancialProfileFields';
import { VEHICLE_YEARS } from '../utils/registrationValidation';
import EdgeToEdgeScreen from '../components/EdgeToEdgeScreen';
import type { VehicleTier } from '../types';
import { CANONICAL_DRIVER_SERVICES, SERVICE_TIER_CONFIG } from '../constants/driverConstants';
import { useDriverRegistration } from '../hooks/useDriverRegistration';

const SERVICE_DESCRIPTION_KEYS: Record<VehicleTier, string> = {
  'Go Taxi': 'registration.serviceDescriptions.goTaxi',
  'Go Select': 'registration.serviceDescriptions.goSelect',
  'Go Deluxe': 'registration.serviceDescriptions.goDeluxe',
  'Go Crew': 'registration.serviceDescriptions.goCrew',
  'Go Green': 'registration.serviceDescriptions.goGreen',
};

type VehicleYearPickerProps = {
  value: string;
  placeholder: string;
  isOpen: boolean;
  onToggle: () => void;
  onSelect: (value: string) => void;
};

const formatMexicanPhone = (phone: string) =>
  phone.replace(/^\+52/, '').replace(/(\d{3})(\d{3})(\d{4})/, '$1 $2 $3');

const PHONE_LENGTH = 10;

type PhoneNumberInputProps = {
  value: string;
  onChangeText: (value: string) => void;
};

function PhoneNumberInput({ value, onChangeText }: PhoneNumberInputProps) {
  const { t } = useTranslation();
  const inputRef = React.useRef<TextInput>(null);
  const [isFocused, setIsFocused] = React.useState(false);

  const handleChangeText = (text: string) => {
    onChangeText(text.replace(/\D/g, '').slice(0, PHONE_LENGTH));
  };

  return (
    <TouchableOpacity
      activeOpacity={0.9}
      style={styles.phoneDigitsWrap}
      onPress={() => inputRef.current?.focus()}
    >
      <View style={styles.phoneDigitsRow}>
        {Array.from({ length: PHONE_LENGTH }, (_, index) => {
          const digit = value[index];
          const isCurrent = index === Math.min(value.length, PHONE_LENGTH - 1) && isFocused;
          const isFilled = Boolean(digit);

          return (
            <React.Fragment key={index}>
              <View
                style={[
                  styles.phoneDigitSlot,
                  isFilled && styles.phoneDigitSlotFilled,
                  isCurrent && styles.phoneDigitSlotActive,
                ]}
              >
                <Text
                  style={[
                    styles.phoneDigitText,
                    !digit && styles.phoneDigitPlaceholder,
                  ]}
                >
                  {digit || '·'}
                </Text>
              </View>
              {(index === 2 || index === 5) && (
                <View style={styles.phoneDigitSeparator}>
                  <Text style={styles.phoneDigitSeparatorText}>-</Text>
                </View>
              )}
            </React.Fragment>
          );
        })}
      </View>
      <TextInput
        ref={inputRef}
        value={value}
        onChangeText={handleChangeText}
        keyboardType="number-pad"
        maxLength={PHONE_LENGTH}
        style={styles.phoneHiddenInput}
        textContentType="telephoneNumber"
        autoComplete="tel"
        accessibilityLabel={t('registration.enterPhone', 'Phone number')}
        testID="registration-cellphone"
        onFocus={() => setIsFocused(true)}
        onBlur={() => setIsFocused(false)}
        autoFocus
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
  const {
    driverAccount, verifiedPhone, step, isSubmitting, submitProgressLabel, isExiting,
    footerHeight, setFooterHeight, cellphone, setCellphone, acceptedTerms, setAcceptedTerms,
    lastName, setLastName, firstName, setFirstName, city, setCity, curp, setCurp, financialProfile, setFinancialProfile, acceptedStripeTerms, setAcceptedStripeTerms,
    vehicleBrand, setVehicleBrand, vehicleModel, setVehicleModel, vehicleYear, setVehicleYear,
    vehiclePlate, setVehiclePlate, licenseNumberText, setLicenseNumberText, autoColor, setAutoColor, fieldsToCorrect, fieldErrors,
    setSelectedTier, canonicalSelectedTier, isYearPickerOpen, setIsYearPickerOpen,
    inePhotoUri, licensePhotoUri, profilePhotoUri, circulationCardPhotoUri, uploadedDocsCount,
    isStep1Valid, isStep2Valid, isStep3Valid, isStep4Valid, isStep5Valid,
    handleNext, handleBack, openCurpLookup, handleExit, pickDocumentImage, submitRegistration,
  } = useDriverRegistration();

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
                  {t('registration.phoneTermsShort')}
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {step === 2 && (
            <View style={styles.stepBlock}>
              <RegistrationField field="lastName" label={t('registration.lastNamePlural', 'Last name(s)')} value={lastName} onChangeText={setLastName} autoCapitalize="words" />
              <RegistrationField field="firstName" label={t('registration.firstNamePlural', 'First name(s)')} value={firstName} onChangeText={setFirstName} autoCapitalize="words" />
              <RegistrationField field="curp" label="CURP" value={curp} onChangeText={text => setCurp(text.toUpperCase())} autoCapitalize="characters" placeholder="ABCD123456HXXXXX00">
                <TouchableOpacity activeOpacity={0.7} onPress={openCurpLookup}>
                  <Text style={styles.linkText}>{t('registration.curpHelper')}</Text>
                </TouchableOpacity>
              </RegistrationField>
              <FinancialProfileFields value={financialProfile} onChange={setFinancialProfile} city={city} onCityChange={setCity} />
              <TouchableOpacity testID="registration-stripe-consent" accessibilityRole="checkbox" accessibilityState={{ checked: acceptedStripeTerms }} style={styles.termsRow} onPress={() => setAcceptedStripeTerms(!acceptedStripeTerms)}>
                <View style={[styles.checkbox, acceptedStripeTerms && styles.checkboxActive]}>{acceptedStripeTerms && <Icon name="checkmark" size={14} color="#FFF" />}</View>
                <Text style={styles.termsText}>Autorizo enviar mis datos a Stripe para verificar mi identidad y recibir depósitos. Acepto el acuerdo de cuenta conectada.</Text>
              </TouchableOpacity>
              <TouchableOpacity accessibilityRole="link" onPress={() => { Linking.openURL('https://stripe.com/mx/connect-account/legal'); }}><Text style={styles.linkText}>Leer las condiciones de Stripe</Text></TouchableOpacity>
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
                  onToggle={() => setIsYearPickerOpen(current => !current)}
                  onSelect={year => { setVehicleYear(year); setIsYearPickerOpen(false); }}
                />
                {Boolean(vehicleYear && fieldErrors.vehicleYear) && (
                  <Text accessibilityLiveRegion="polite" style={styles.inputError}>
                    {t(fieldErrors.vehicleYear!.key)}
                  </Text>
                )}
              </View>
              <RegistrationField field="vehicleBrand" label={t('registration.vehicleBrand', 'Vehicle brand')} value={vehicleBrand} onChangeText={setVehicleBrand} />
              <RegistrationField field="vehicleModel" label={t('registration.vehicleModel', 'Vehicle model')} value={vehicleModel} onChangeText={setVehicleModel} />
              <RegistrationField field="vehiclePlate" label={t('registration.vehiclePlate', 'License plate')} value={vehiclePlate} onChangeText={text => setVehiclePlate(text.toUpperCase())} autoCapitalize="characters" />
              <RegistrationField field="licenseNumberText" label={t('registration.driverLicenseNumber', 'Driver license number')} value={licenseNumberText} onChangeText={setLicenseNumberText} autoCapitalize="characters" placeholder={t('registration.driverLicenseFormat')} />
              <RegistrationField field="autoColor" label={t('registration.carColor', 'Car color')} value={autoColor} onChangeText={setAutoColor} placeholder={t('registration.carColorExample', 'Ex: Black')} />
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
  phoneInputRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 24, minWidth: 0 },
  verifiedPhoneRow: { flexDirection: 'row', alignItems: 'center', gap: 12, borderBottomWidth: 1, borderBottomColor: '#E5E5EA', paddingBottom: 18, marginBottom: 24 },
  verifiedPhoneIcon: { width: 30, height: 30, borderRadius: 15, backgroundColor: '#15803D', alignItems: 'center', justifyContent: 'center' },
  verifiedPhoneNumber: { color: '#1C1C1E', fontSize: 18, fontWeight: '700' },
  verifiedPhoneCaption: { color: '#6E6E73', fontSize: 13, marginTop: 3 },
  countryCodeBox: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#F3F4F6', paddingHorizontal: 10, height: 44, borderRadius: 12, marginRight: 8, gap: 4, flexShrink: 0, borderWidth: 1, borderColor: '#E5E5EA' },
  countryCodeText: { color: '#1C1C1E', fontSize: 14, fontWeight: '700' },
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
    flex: 1,
    maxWidth: 22,
    height: 44,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: '#E5E5EA',
    backgroundColor: '#F8F9FA',
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: 1,
  },
  phoneDigitSlotFilled: {
    borderColor: '#1C1C1E',
    backgroundColor: '#FFFFFF',
  },
  phoneDigitSlotActive: {
    borderColor: '#FF6A00',
    backgroundColor: '#FFFFFF',
  },
  phoneDigitText: {
    color: '#1C1C1E',
    fontSize: 17,
    fontWeight: '700',
    textAlign: 'center',
  },
  phoneDigitPlaceholder: {
    color: '#C7C7CC',
    fontSize: 18,
    fontWeight: '400',
  },
  phoneDigitSeparator: {
    width: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  phoneDigitSeparatorText: {
    color: '#8E8E93',
    fontSize: 13,
    fontWeight: '600',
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
  inputHint: { color: '#636366', fontSize: 13, lineHeight: 18, marginTop: 8 },
  inputError: { color: '#B42318', fontSize: 13, lineHeight: 18, marginTop: 6 },
  inputInvalid: { borderBottomColor: '#B42318' },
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
