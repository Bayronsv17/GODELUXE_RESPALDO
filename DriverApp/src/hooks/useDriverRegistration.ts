import { AppAlert as Alert } from '../store/useAppDialogStore';
import { driverErrorPresentation } from '../utils/driverErrorMessages';
import { emptyFinancialProfile, isFinancialProfileComplete, readFinancialProfile } from '../types/financialProfile';
import { useEffect, useRef, useState } from 'react';
import { validateRegistrationField, RegistrationFieldName } from '../utils/registrationValidation';
import { Keyboard, Linking } from 'react-native';
import { launchCamera, launchImageLibrary } from 'react-native-image-picker';
import { useTranslation } from 'react-i18next';
import { closeSession } from '../services/authService';
import { releaseDriverSession } from '../services/driverSessionService';
import { upsertDriverPrivateProfile } from '../services/driverApiService';
import { uploadProviderDocumentsIfNeeded } from '../services/documentUploadService';
import { submitProviderOnboarding } from '../services/providerOnboardingService';
import { useAuthStore } from '../store/useAuthStore';
import { useDriverStore } from '../store/useDriverStore';
import type { DriverAccount, VehicleTier } from '../types';
import { normalizeServiceType, SERVICE_TIER_CONFIG } from '../constants/driverConstants';
import { getSecureData, purgeLegacyInsecureData, removeSecureData, saveSecureData } from '../utils/secureStorage';

const CURP_LOOKUP_URL = 'https://www.gob.mx/curp/';
const REGISTRATION_DRAFT_KEY = '@registration_draft';
export type DocumentField = 'ine' | 'ineBack' | 'license' | 'profile' | 'circulation';
export type DocumentImageSource = 'camera' | 'gallery';

const getVerifiedMexicanPhone = (...candidates: Array<string | undefined>) => {
  for (const candidate of candidates) {
    const digits = candidate?.replace(/\D/g, '') ?? '';
    const localNumber = digits.startsWith('52') ? digits.slice(2) : digits;
    if (/^\d{10}$/.test(localNumber)) return `+52${localNumber}`;
  }
  return '';
};

export const useDriverRegistration = () => {
  const { t } = useTranslation();
  const { driverAccount, setDriverAccount } = useDriverStore();
  const { authUser, setAuthUser } = useAuthStore();
  const verifiedPhone = getVerifiedMexicanPhone(authUser?.phone);
  const verifiedCellphone = verifiedPhone.replace(/^\+52/, '');
  const registrationDraftKey = authUser ? `${REGISTRATION_DRAFT_KEY}:${authUser.userId}` : null;

  const [step, setStep] = useState(1);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitProgressLabel, setSubmitProgressLabel] = useState('');
  const [isExiting, setIsExiting] = useState(false);
  const [isSelectingDocument, setIsSelectingDocument] = useState(false);
  const imagePickerActive = useRef(false);
  const [footerHeight, setFooterHeight] = useState(0);
  const [cellphone, setCellphone] = useState(verifiedCellphone);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [acceptedStripeTerms, setAcceptedStripeTerms] = useState(false);
  const [lastName, setLastName] = useState('');
  const [firstName, setFirstName] = useState('');
  const [city, setCity] = useState('');
  const [curp, setCurp] = useState('');
  const [financialProfile, setFinancialProfile] = useState(emptyFinancialProfile);
  const [vehicleBrand, setVehicleBrand] = useState('');
  const [vehicleModel, setVehicleModel] = useState('');
  const [vehicleYear, setVehicleYear] = useState('');
  const [vehiclePlate, setVehiclePlate] = useState('');
  const [licenseNumberText, setLicenseNumberText] = useState('');
  const [autoColor, setAutoColor] = useState('');
  const [selectedTier, setSelectedTier] = useState<VehicleTier>('Go Taxi');
  const [isYearPickerOpen, setIsYearPickerOpen] = useState(false);
  const [inePhotoUri, setInePhotoUri] = useState('');
  const [ineBackPhotoUri, setIneBackPhotoUri] = useState('');
  const [licensePhotoUri, setLicensePhotoUri] = useState('');
  const [profilePhotoUri, setProfilePhotoUri] = useState('');
  const [circulationCardPhotoUri, setCirculationCardPhotoUri] = useState('');

  const canonicalSelectedTier = normalizeServiceType(selectedTier) ?? 'Go Taxi';
  const uploadedDocsCount = [
    inePhotoUri,
    ineBackPhotoUri,
    licensePhotoUri,
    profilePhotoUri,
    circulationCardPhotoUri,
  ].filter(uri => uri.trim().length > 0).length;
  const fieldValues = { cellphone, firstName, lastName, city, curp, vehicleBrand, vehicleModel, vehicleYear, vehiclePlate, licenseNumberText, autoColor };
  const fieldErrors = Object.fromEntries(
    Object.entries(fieldValues).map(([field, value]) => [field, validateRegistrationField(field as RegistrationFieldName, value)]),
  ) as Record<RegistrationFieldName, ReturnType<typeof validateRegistrationField>>;
  const personalFields: RegistrationFieldName[] = ['lastName', 'firstName', 'city', 'curp'];
  const vehicleFields: RegistrationFieldName[] = ['vehicleYear', 'vehicleBrand', 'vehicleModel', 'vehiclePlate', 'licenseNumberText', 'autoColor'];
  const isStep1Valid = !fieldErrors.cellphone && acceptedTerms;
  const isStep2Valid = personalFields.every(field => !fieldErrors[field]) && isFinancialProfileComplete(financialProfile, curp, city) && acceptedStripeTerms;
  const isStep3Valid = vehicleFields.every(field => !fieldErrors[field]);
  const isStep4Valid = Boolean(selectedTier);
  const isStep5Valid = uploadedDocsCount === 5;
  const labels: Record<RegistrationFieldName, string> = {
    cellphone: 'registration.enterPhone', firstName: 'registration.firstNamePlural', lastName: 'registration.lastNamePlural',
    city: 'registration.city', curp: 'registration.curp', vehicleYear: 'registration.vehicleYear', vehicleBrand: 'registration.vehicleBrand',
    vehicleModel: 'registration.vehicleModel', vehiclePlate: 'registration.vehiclePlate', licenseNumberText: 'registration.driverLicenseNumber', autoColor: 'registration.carColor',
  };
  const fieldsToCorrect = (step === 2 ? personalFields : step === 3 ? vehicleFields : [])
    .filter(field => fieldErrors[field]).map(field => t(labels[field])).join(', ');

  useEffect(() => {
    if (verifiedCellphone) setCellphone(verifiedCellphone);
  }, [verifiedCellphone]);

  useEffect(() => {
    const loadSavedData = async () => {
      try {
        await purgeLegacyInsecureData(REGISTRATION_DRAFT_KEY);
        const saved = registrationDraftKey ? await getSecureData(registrationDraftKey) : null;
        const localData = saved ? JSON.parse(saved) : null;

        if (driverAccount?.status === 'REJECTED') {
          if (registrationDraftKey) await removeSecureData(registrationDraftKey);
          setCellphone(verifiedCellphone || driverAccount.phone?.replace('+52', '') || '');
          setLastName(driverAccount.lastName || '');
          setFirstName(driverAccount.firstName || '');
          setCity(driverAccount.city || '');
          setCurp(driverAccount.curp || '');
          setFinancialProfile(readFinancialProfile(driverAccount.financialProfile));
          setVehicleBrand(driverAccount.vehicleBrand || '');
          setVehicleModel(driverAccount.vehicleModel || '');
          setVehicleYear(driverAccount.vehicleYear || '');
          setAutoColor(driverAccount.autoColor || '');
          setLicenseNumberText(driverAccount.licenseNumberText || '');
          setVehiclePlate(driverAccount.vehiclePlate || '');
          setInePhotoUri('');
          setIneBackPhotoUri('');
          setLicensePhotoUri('');
          setProfilePhotoUri('');
          setCirculationCardPhotoUri('');
          setSelectedTier(normalizeServiceType(driverAccount.vehicleTier) ?? 'Go Taxi');
          return;
        }

        if (localData) {
          setCellphone(verifiedCellphone || localData.cellphone || '');
          setLastName(localData.lastName || '');
          setFirstName(localData.firstName || '');
          setCity(localData.city || '');
          setCurp(localData.curp || '');
          setFinancialProfile(readFinancialProfile(localData.financialProfile));
          setVehicleBrand(localData.vehicleBrand || '');
          setVehicleModel(localData.vehicleModel || '');
          setVehicleYear(localData.vehicleYear || '');
          setVehiclePlate(localData.vehiclePlate || '');
          setLicenseNumberText(localData.licenseNumberText || '');
          setAutoColor(localData.autoColor || '');
          if (localData.inePhotoUri) setInePhotoUri(localData.inePhotoUri);
          if (localData.ineBackPhotoUri) setIneBackPhotoUri(localData.ineBackPhotoUri);
          if (localData.licensePhotoUri) setLicensePhotoUri(localData.licensePhotoUri);
          if (localData.profilePhotoUri) setProfilePhotoUri(localData.profilePhotoUri);
          if (localData.circulationCardPhotoUri) setCirculationCardPhotoUri(localData.circulationCardPhotoUri);
          if (localData.selectedTier) setSelectedTier(normalizeServiceType(localData.selectedTier) ?? 'Go Taxi');
          if (localData.step) setStep(localData.step);
          setAcceptedStripeTerms(localData.stripeTermsVersion === 'connect-mx-2026-09-15');
        }
      } catch {
        // Invalid or unavailable local drafts never block a fresh registration.
      }
    };
    loadSavedData().catch(() => undefined);
  }, [driverAccount, registrationDraftKey, verifiedCellphone]);

  useEffect(() => {
    const draft = {
      cellphone, lastName, firstName, city, curp, financialProfile,
      stripeTermsVersion: acceptedStripeTerms ? 'connect-mx-2026-09-15' : null,
      vehicleBrand, vehicleModel, vehicleYear, vehiclePlate,
      licenseNumberText, autoColor, inePhotoUri, ineBackPhotoUri,
      licensePhotoUri, profilePhotoUri, circulationCardPhotoUri,
      selectedTier: canonicalSelectedTier,
      step,
    };
    if (registrationDraftKey) saveSecureData(registrationDraftKey, JSON.stringify(draft)).catch(() => undefined);
  }, [
    autoColor, canonicalSelectedTier, cellphone, circulationCardPhotoUri, city, curp, financialProfile, acceptedStripeTerms,
    firstName, inePhotoUri, ineBackPhotoUri, lastName, licenseNumberText, licensePhotoUri, profilePhotoUri,
    registrationDraftKey, step, vehicleBrand, vehicleModel, vehiclePlate, vehicleYear,
  ]);

  const handleNext = () => {
    if ([isStep1Valid, isStep2Valid, isStep3Valid, isStep4Valid][step - 1]) setStep(step + 1);
  };
  const handleBack = () => setStep(current => Math.max(1, current - 1));

  const openCurpLookup = async () => {
    try {
      if (!await Linking.canOpenURL(CURP_LOOKUP_URL)) throw new Error('Unsupported URL');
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
      if (registrationDraftKey) await removeSecureData(registrationDraftKey);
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

  const selectDocumentImage = async (field: DocumentField, source: DocumentImageSource) => {
    if (imagePickerActive.current || isSubmitting || isExiting) return;
    imagePickerActive.current = true;
    setIsSelectingDocument(true);
    Keyboard.dismiss();
    try {
      const result = source === 'camera'
        ? await launchCamera({ mediaType: 'photo', cameraType: field === 'profile' ? 'front' : 'back', quality: 0.9, saveToPhotos: false })
        : await launchImageLibrary({ mediaType: 'photo', selectionLimit: 1 });
      if (result.didCancel) return;
      if (result.errorCode === 'permission') {
        Alert.alert('Permiso necesario', source === 'camera'
          ? 'Permite el acceso a la cámara en los ajustes de tu teléfono para tomar la foto.'
          : 'Permite el acceso a tus fotos en los ajustes de tu teléfono para elegir una imagen.', [
          { text: 'Cancelar', style: 'cancel' },
          { text: 'Abrir ajustes', onPress: () => { Linking.openSettings().catch(() => {
            Alert.alert('Abre los ajustes del teléfono', 'Busca GO DELUXE en los ajustes de tu teléfono y revisa sus permisos.');
          }); } },
        ]);
        return;
      }
      if (result.errorCode === 'camera_unavailable') {
        Alert.alert('Cámara no disponible', 'No pudimos abrir la cámara de este teléfono. Puedes usar la opción Galería para elegir una foto.');
        return;
      }
      const uri = result.assets?.[0]?.uri;
      if (result.errorCode || !uri) throw new Error(result.errorMessage || 'No se pudo obtener la foto. Inténtalo de nuevo.');
      if (field === 'ine') setInePhotoUri(uri);
      else if (field === 'ineBack') setIneBackPhotoUri(uri);
      else if (field === 'license') setLicensePhotoUri(uri);
      else if (field === 'profile') setProfilePhotoUri(uri);
      else setCirculationCardPhotoUri(uri);
    } catch {
      Alert.alert('No se pudo agregar la foto', source === 'camera'
        ? 'No pudimos tomar la foto. Inténtalo de nuevo o elige una imagen de la galería.'
        : 'No pudimos abrir la imagen. Inténtalo de nuevo y elige otra foto de la galería.');
    } finally {
      imagePickerActive.current = false;
      setIsSelectingDocument(false);
    }
  };

  const submitRegistration = async () => {
    if (!authUser || !isStep5Valid || isSubmitting || imagePickerActive.current) return;
    if (fieldErrors.cellphone) { setStep(1); return; }
    if (!isStep2Valid) { setStep(2); return; }
    if (!isStep3Valid) { setStep(3); return; }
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
        financialProfile,
        serviceType: 'AUTO',
        vehicleBrand: vehicleBrand.trim(),
        vehicleModel: vehicleModel.trim(),
        vehicleYear: vehicleYear.trim(),
        vehiclePlate: vehiclePlate.trim(),
        vehicleTier: canonicalSelectedTier,
        licenseNumberText: licenseNumberText.trim(),
        autoColor: autoColor.trim(),
        earningsMultiplier: SERVICE_TIER_CONFIG[canonicalSelectedTier].multiplier,
        documents: { profilePhotoUri, licensePhotoUri, inePhotoUri, ineBackPhotoUri, circulationCardPhotoUri },
        createdAt: new Date().toISOString(),
        status: 'PENDING_APPROVAL',
      };

      const accountWithS3Links = await uploadProviderDocumentsIfNeeded(authUser, account, {
        onProgress: ({ completed, total }) => {
          if (total > 0 && completed > 0) {
            setSubmitProgressLabel(t('registration.uploadingDocumentsProgress', { completed, total }));
          }
        },
      });
      setSubmitProgressLabel(t('registration.savingRegistration', 'Saving registration...'));
      await upsertDriverPrivateProfile({
        stripeTermsVersion: 'connect-mx-2026-09-15',
        profile: {
          userId: authUser.userId,
          phone: accountWithS3Links.phone,
          firstName: accountWithS3Links.firstName,
          lastName: accountWithS3Links.lastName,
          city: accountWithS3Links.city,
          curp: accountWithS3Links.curp,
          financialProfile: accountWithS3Links.financialProfile,
          vehicleBrand: accountWithS3Links.vehicleBrand || '',
          vehicleModel: accountWithS3Links.vehicleModel,
          vehicleYear: accountWithS3Links.vehicleYear || '',
          vehiclePlate: accountWithS3Links.vehiclePlate,
          vehicleTier: accountWithS3Links.vehicleTier,
          licenseNumberText: accountWithS3Links.licenseNumberText || '',
          autoColor: accountWithS3Links.autoColor || '',
          documents: accountWithS3Links.documents,
          createdAt: accountWithS3Links.createdAt,
        },
        idempotencyKey: `driver-profile:${authUser.userId}:${accountWithS3Links.createdAt}`,
      });
      await submitProviderOnboarding(authUser, accountWithS3Links);
      setSubmitProgressLabel(t('registration.finishingRegistration', 'Finishing...'));
      if (registrationDraftKey) await removeSecureData(registrationDraftKey);
      const finalPayload = { ...accountWithS3Links, status: 'PENDING_APPROVAL' } as DriverAccount;
      setDriverAccount(finalPayload);
      await saveSecureData(`@godeluxe_driver_account:${authUser.userId}`, JSON.stringify(finalPayload));
    } catch (error: any) {
      const presentation = driverErrorPresentation(error, 'registration');
      Alert.alert(presentation.title, presentation.message);
    } finally {
      setIsSubmitting(false);
      setSubmitProgressLabel('');
    }
  };

  return {
    driverAccount, verifiedPhone, step, isSubmitting, submitProgressLabel, isExiting, footerHeight,
    setFooterHeight, cellphone, setCellphone, acceptedTerms, setAcceptedTerms, lastName, setLastName,
    firstName, setFirstName, city, setCity, curp, setCurp, financialProfile, setFinancialProfile, acceptedStripeTerms, setAcceptedStripeTerms, vehicleBrand, setVehicleBrand,
    vehicleModel, setVehicleModel, vehicleYear, setVehicleYear, vehiclePlate, setVehiclePlate,
    licenseNumberText, setLicenseNumberText, autoColor, setAutoColor, selectedTier, setSelectedTier, fieldsToCorrect, fieldErrors,
    canonicalSelectedTier, isYearPickerOpen, setIsYearPickerOpen, inePhotoUri, ineBackPhotoUri, licensePhotoUri,
    profilePhotoUri, circulationCardPhotoUri, uploadedDocsCount, isSelectingDocument, isStep1Valid, isStep2Valid,
    isStep3Valid, isStep4Valid, isStep5Valid, handleNext, handleBack, openCurpLookup, handleExit,
    selectDocumentImage, submitRegistration,
  };
};
