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
  Animated,
  Image,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/Ionicons';
import { launchImageLibrary } from 'react-native-image-picker';
import { useDriverStore } from '../store/useDriverStore';
import { useAuthStore } from '../store/useAuthStore';
import { DriverAccount, VehicleTier } from '../types';
import { submitProviderOnboarding } from '../services/providerOnboardingService';
import { uploadProviderDocumentsIfNeeded } from '../services/documentUploadService';
import { TIER_MOCK_DATA } from '../constants/driverConstants';
import { saveSecureData } from '../utils/secureStorage';


export default function DriverRegistrationScreen() {
  const insets = useSafeAreaInsets();
  
  const { driverAccount, setDriverAccount } = useDriverStore();
  const { authUser, setAuthUser } = useAuthStore();

  const [step, setStep] = useState(1);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Validaciones con RegEx
  const regexName = /^[a-zA-ZáéíóúÁÉÍÓÚñÑ ]+$/;
  const regexPhone = /^\d{10}$/;
  const regexCurp = /^[A-Z]{4}\d{6}[HM][A-Z]{5}[A-Z0-9]\d$/;
  const regexYear = /^(19|20)\d{2}$/;
  const regexPlate = /^[A-Z0-9-]{6,10}$/;

  // Step 1: Phone
  const [cellphone, setCellphone] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const isStep1Valid = regexPhone.test(cellphone) && acceptedTerms;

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
  const [selectedTier, setSelectedTier] = useState<VehicleTier>('LITE');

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

  const [ineBase64, setIneBase64] = useState('');
  const [licenseBase64, setLicenseBase64] = useState('');
  const [profileBase64, setProfileBase64] = useState('');
  const [circulationBase64, setCirculationBase64] = useState('');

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
  const handleExit = () => setAuthUser(null);

  // Autoguardado y Carga de datos
  React.useEffect(() => {
    const loadSavedData = async () => {
      try {
        const saved = await AsyncStorage.getItem('@registration_draft');
        let localData = saved ? JSON.parse(saved) : null;
        
        console.log('[Registration] Cargando datos. Status:', driverAccount?.status);

        // REGLA DE ORO (Estilo Uber/Didi): 
        // Si estamos RECHAZADOS, la verdad absoluta es lo que diga AWS (driverAccount).
        if (driverAccount?.status === 'REJECTED') {
          console.log('[Registration] Modo CORRECCIÓN: Usando datos de AWS.');
          setCellphone(driverAccount.phone?.replace('+52', '') || '');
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
          
          // RE-CARGA DE DOCUMENTOS: Si ya existen en AWS, los ponemos en el estado
          if (driverAccount.documents?.profilePhotoUri) setProfilePhotoUri(driverAccount.documents.profilePhotoUri);
          if (driverAccount.documents?.licensePhotoUri) setLicensePhotoUri(driverAccount.documents.licensePhotoUri);
          if (driverAccount.documents?.inePhotoUri) setInePhotoUri(driverAccount.documents.inePhotoUri);
          if (driverAccount.documents?.circulationCardPhotoUri) setCirculationCardPhotoUri(driverAccount.documents.circulationCardPhotoUri);
          
          if (driverAccount.vehicleTier) setSelectedTier(driverAccount.vehicleTier);
          
          if (localData?.autoColor) setAutoColor(localData.autoColor);
          if (localData?.licenseNumberText) setLicenseNumberText(localData.licenseNumberText);
          
          return; // Salimos, ya llenamos con AWS
        }

        // Si no estamos rechazados, usamos el borrador normal (flujo de registro inicial)
        if (localData) {
          setCellphone(localData.cellphone || '');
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
          if (localData.selectedTier) setSelectedTier(localData.selectedTier);
          
          if (localData.step) setStep(localData.step);
        }
      } catch (e) {
        console.error('[Registration] Error loading data:', e);
      }
    };
    loadSavedData();
  }, [driverAccount]);

  React.useEffect(() => {
    const saveData = async () => {
      const draft = {
        cellphone, lastName, firstName, city, curp,
        vehicleBrand, vehicleModel, vehicleYear, vehiclePlate,
        licenseNumberText, autoColor, inePhotoUri,
        licensePhotoUri, profilePhotoUri, circulationCardPhotoUri,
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
    selectedTier,
    step
  ]);

  const pickDocumentImage = async (field: 'ine' | 'license' | 'profile' | 'circulation') => {
    const result = await launchImageLibrary({ mediaType: 'photo', selectionLimit: 1, includeBase64: true });
    if (result.didCancel || !result.assets || result.assets.length === 0) return;
    const uri = result.assets[0].uri || '';
    const base64 = result.assets[0].base64 || '';
    if (!uri) return;

    if (field === 'ine') {
      setInePhotoUri(uri);
      setIneBase64(base64);
    } else if (field === 'license') {
      setLicensePhotoUri(uri);
      setLicenseBase64(base64);
    } else if (field === 'profile') {
      setProfilePhotoUri(uri);
      setProfileBase64(base64);
    } else if (field === 'circulation') {
      setCirculationCardPhotoUri(uri);
      setCirculationBase64(base64);
    }
  };

  const submitRegistration = async () => {
    if (!authUser || !isStep5Valid) return;
    setIsSubmitting(true);
    try {
      const account: DriverAccount = {
        userId: authUser.userId,
        phone: `+52${cellphone}`,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        city: city.trim(),
        curp: curp.trim(),
        serviceType: 'AUTO',
        vehicleBrand: vehicleBrand.trim(),
        vehicleModel: vehicleModel.trim(),
        vehicleYear: vehicleYear.trim(),
        vehiclePlate: vehiclePlate.trim(),
        vehicleTier: selectedTier,
        licenseNumberText: licenseNumberText.trim(),
        autoColor: autoColor.trim(),
        earningsMultiplier: TIER_MOCK_DATA[selectedTier].multiplier,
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
        profilePhotoUri: profileBase64,
        licensePhotoUri: licenseBase64,
        inePhotoUri: ineBase64,
        circulationCardPhotoUri: circulationBase64,
      });

      // 2. Registrar/Actualizar en AppSync
      await submitProviderOnboarding(authUser, accountWithS3Links);

      // Limpiar borrador tras éxito
      await AsyncStorage.removeItem('@registration_draft');
      
      const finalPayload = { ...accountWithS3Links, status: 'PENDING_APPROVAL' } as DriverAccount;
      setDriverAccount(finalPayload);
      
      await saveSecureData(`@godeluxe_driver_account:${authUser.userId}`, JSON.stringify(finalPayload));
      
    } catch (e: any) {
      console.error('[Registration] Error:', e);
      const gqlError = e.errors?.[0]?.message || e.message || 'Error de conexión';
      Alert.alert('Error de Registro', gqlError);
    } finally {
      setIsSubmitting(false);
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
        <TouchableOpacity onPress={handleExit} style={styles.iconBtn}>
          <Icon name="close" size={26} color="#1C1C1E" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Registrarse</Text>
      </View>
    </View>
  );

  return (
    <View style={[styles.root, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <TopHeader />
      
      {/* ── Barra de Progreso VIP ────────────────── */}
      <View style={styles.progressContainer}>
        <View style={styles.progressTrack}>
          <Animated.View style={[styles.progressBar, { width: `${(step / 5) * 100}%` }]} />
        </View>
        <Text style={styles.progressText}>Paso {step} de 5</Text>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          
          {driverAccount?.status === 'REJECTED' && (
            <View style={styles.rejectionBanner}>
              <Icon name="alert-circle" size={24} color="#FF3B30" />
              <View style={{ flex: 1 }}>
                <Text style={styles.rejectionTitle}>Documentos rechazados</Text>
                <Text style={styles.rejectionText}>
                  {driverAccount.rejectionReason || 'Por favor revisa tus documentos y vuelve a intentarlo.'}
                </Text>
              </View>
            </View>
          )}

          {step === 1 && (
            <View style={styles.stepBlock}>
              <Text style={styles.mainTitle}>Ingresa tu celular</Text>

              <View style={styles.phoneInputRow}>
                <View style={styles.countryCodeBox}>
                  <Text style={styles.countryCodeText}>🇲🇽 +52</Text>
                  <Icon name="chevron-down" size={16} color="#1C1C1E" />
                </View>
                <TextInput
                  style={styles.largePhoneInput}
                  placeholder="000 000 0000"
                  placeholderTextColor="#C7C7CC"
                  keyboardType="phone-pad"
                  maxLength={10}
                  value={cellphone}
                  onChangeText={setCellphone}
                  autoFocus
                />
              </View>
              
              <TouchableOpacity style={styles.termsRow} onPress={() => setAcceptedTerms(!acceptedTerms)}>
                <View style={[styles.checkbox, acceptedTerms && styles.checkboxActive]}>
                  {acceptedTerms && <Icon name="checkmark" size={14} color="#FFF" />}
                </View>
                <Text style={styles.termsText}>
                  He leído y acepto los Términos y Condiciones
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {step === 2 && (
            <View style={styles.stepBlock}>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Apellido(s)</Text>
                <TextInput style={styles.cleanInput} value={lastName} onChangeText={setLastName} />
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Nombre(s)</Text>
                <TextInput style={styles.cleanInput} value={firstName} onChangeText={setFirstName} />
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Ciudad</Text>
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
                <Text style={styles.linkText}>Para encontrar tu CURP da click en la siguiente liga</Text>
              </View>

            </View>
          )}

          {step === 3 && (
            <View style={styles.stepBlock}>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Año del vehículo</Text>
                <TextInput style={styles.cleanInput} keyboardType="number-pad" maxLength={4} value={vehicleYear} onChangeText={setVehicleYear} />
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Marca del vehículo</Text>
                <TextInput style={styles.cleanInput} value={vehicleBrand} onChangeText={setVehicleBrand} />
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Modelo del vehículo</Text>
                <TextInput style={styles.cleanInput} value={vehicleModel} onChangeText={setVehicleModel} />
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Placas</Text>
                <TextInput 
                  style={styles.cleanInput} 
                  value={vehiclePlate} 
                  onChangeText={(txt) => setVehiclePlate(txt.toUpperCase())} 
                  autoCapitalize="characters" 
                />
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Número de Licencia de Conducir</Text>
                <TextInput style={styles.cleanInput} value={licenseNumberText} onChangeText={setLicenseNumberText} autoCapitalize="characters" />
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Color del auto</Text>
                <TextInput style={styles.cleanInput} value={autoColor} onChangeText={setAutoColor} placeholder="Ej: Negro" placeholderTextColor="#C7C7CC" />
              </View>

            </View>
          )}

          {step === 4 && (
            <View style={styles.stepBlock}>
              <Text style={styles.mainTitle}>Formas de viajar y más</Text>
              <Text style={styles.stepDesc}>Selecciona el tipo de servicio que ofrecerás con tu vehículo.</Text>

              <View style={styles.tierList}>
                {(['LITE', 'MOTO', 'BLACK', 'XL', 'GREEN'] as VehicleTier[]).map((key) => {
                  const item = TIER_MOCK_DATA[key];
                  const isActive = selectedTier === key;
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
                               <Text style={[styles.multiplierText, isActive && { color: '#FFF' }]}>+{Math.round((item.multiplier - 1) * 100)}% ganancia</Text>
                             </View>
                          )}
                        </View>
                        <Text style={styles.tierDesc}>{item.desc}</Text>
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
                 <Text style={styles.docMainTitle}>Documentos requeridos</Text>
                 <View style={{ flex: 1, minWidth: 10 }} />
                 <Text style={styles.docCounterText}>
                    <Text style={{ fontWeight: '800', color: '#1C1C1E' }}>{uploadedDocsCount}</Text> / 4 archivos
                 </Text>
              </View>

              <TouchableOpacity style={styles.docItemRow} onPress={() => pickDocumentImage('ine')}>
                <View style={styles.docItemIconBox}><Icon name="document-text" size={20} color="#8E8E93" /></View>
                <View style={styles.docItemInfo}>
                  <Text style={styles.docItemTitle}>Identificación oficial (INE/IFE)</Text>
                  {!inePhotoUri ? <Text style={styles.docItemPending}>Te sugerimos subir esto primero.</Text> : <Text style={styles.docItemSuccess}>✓ Documento subido</Text>}
                </View>
                <Icon name="chevron-forward" size={18} color="#C7C7CC" />
              </TouchableOpacity>

              <TouchableOpacity style={styles.docItemRow} onPress={() => pickDocumentImage('license')}>
                <View style={styles.docItemIconBox}><Icon name="document-text" size={20} color="#8E8E93" /></View>
                <View style={styles.docItemInfo}>
                  <Text style={styles.docItemTitle}>Licencia de conducir</Text>
                  {!licensePhotoUri ? <Text style={styles.docItemNeutral}>Toca aquí para subir un documento</Text> : <Text style={styles.docItemSuccess}>✓ Documento subido</Text>}
                </View>
                <Icon name="chevron-forward" size={18} color="#C7C7CC" />
              </TouchableOpacity>

              <TouchableOpacity style={styles.docItemRow} onPress={() => pickDocumentImage('profile')}>
                <View style={styles.docItemIconBox}><Icon name="document-text" size={20} color="#8E8E93" /></View>
                <View style={styles.docItemInfo}>
                  <Text style={styles.docItemTitle}>Foto de Perfil</Text>
                  {!profilePhotoUri ? <Text style={styles.docItemNeutral}>Toca aquí para subir un documento</Text> : <Text style={styles.docItemSuccess}>✓ Documento subido</Text>}
                </View>
                <Icon name="chevron-forward" size={18} color="#C7C7CC" />
              </TouchableOpacity>

              <TouchableOpacity style={styles.docItemRow} onPress={() => pickDocumentImage('circulation')}>
                <View style={styles.docItemIconBox}><Icon name="document-text" size={20} color="#8E8E93" /></View>
                <View style={styles.docItemInfo}>
                  <Text style={styles.docItemTitle}>Tarjeta de Circulación Vigente</Text>
                  {!circulationCardPhotoUri ? <Text style={styles.docItemNeutral}>Toca aquí para subir un documento</Text> : <Text style={styles.docItemSuccess}>✓ Documento subido</Text>}
                </View>
                <Icon name="chevron-forward" size={18} color="#C7C7CC" />
              </TouchableOpacity>
              
              <Text style={styles.disclaimerText}>
                Nota{'\n'}Los documentos que cargues se guardarán. Tus datos se manejarán según los términos del Aviso de Privacidad.
              </Text>
            </View>
          )}

        </ScrollView>
      </KeyboardAvoidingView>

      <View style={styles.bottomFixedWrap}>
        {step === 1 && (
          <TouchableOpacity style={[styles.mainBtn, !isStep1Valid && styles.disabledBtn]} disabled={!isStep1Valid} onPress={handleNext}>
            <Text style={[styles.mainBtnText, !isStep1Valid && styles.disabledBtnText]}>Siguiente Paso</Text>
          </TouchableOpacity>
        )}
        
        {step === 2 && (
          <TouchableOpacity style={[styles.mainBtn, !isStep2Valid && styles.disabledBtn]} disabled={!isStep2Valid} onPress={handleNext}>
            <Text style={[styles.mainBtnText, !isStep2Valid && styles.disabledBtnText]}>Siguiente Paso</Text>
          </TouchableOpacity>
        )}

        {step === 3 && (
          <TouchableOpacity style={[styles.mainBtn, !isStep3Valid && styles.disabledBtn]} disabled={!isStep3Valid} onPress={handleNext}>
            <Text style={[styles.mainBtnText, !isStep3Valid && styles.disabledBtnText]}>Siguiente Paso</Text>
          </TouchableOpacity>
        )}

        {step === 4 && (
          <TouchableOpacity style={[styles.mainBtn, !isStep4Valid && styles.disabledBtn]} disabled={!isStep4Valid} onPress={handleNext}>
            <Text style={[styles.mainBtnText, !isStep4Valid && styles.disabledBtnText]}>Siguiente Paso</Text>
          </TouchableOpacity>
        )}

        {step === 5 && (
          <TouchableOpacity 
            style={[styles.mainBtn, (!isStep5Valid || isSubmitting) && styles.disabledBtn]} 
            disabled={!isStep5Valid || isSubmitting} 
            onPress={submitRegistration}
          >
            <Text style={[styles.mainBtnText, (!isStep5Valid || isSubmitting) && styles.disabledBtnText]}>
              {isSubmitting ? 'Subiendo documentos...' : 'Finalizar Registro'}
            </Text>
          </TouchableOpacity>
        )}
      </View>

    </View>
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
  },
  iconBtn: {
    padding: 8,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#1C1C1E',
    marginLeft: 8,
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
  phoneInputRow: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: '#E5E5EA', paddingBottom: 12, marginBottom: 24 },
  countryCodeBox: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#F3F4F6', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 20, marginRight: 16, gap: 6 },
  countryCodeText: { color: '#1C1C1E', fontSize: 16, fontWeight: '600' },
  largePhoneInput: { flex: 1, fontSize: 24, color: '#1C1C1E', fontWeight: '700', padding: 0, margin: 0 },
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
  docMainTitle: { fontSize: 20, fontWeight: '700', color: '#1C1C1E', flexWrap: 'nowrap' },
  docCounterText: { fontSize: 16, fontWeight: '600', color: '#6b7280', flexWrap: 'nowrap' },
  
  docItemRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: '#F3F4F6' },
  docItemIconBox: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#F3F4F6', alignItems: 'center', justifyContent: 'center', marginRight: 16 },
  docItemInfo: { flex: 1 },
  docItemTitle: { color: '#1C1C1E', fontSize: 16, fontWeight: '700', marginBottom: 2 },
  docItemNeutral: { color: '#8E8E93', fontSize: 14 },
  docItemPending: { color: '#FF6A00', fontSize: 14 },
  docItemSuccess: { color: '#34C759', fontSize: 14 },
  inlineColorInput: { padding: 0, margin: 0, fontSize: 14, color: '#1C1C1E', marginTop: 2 },
  
  disclaimerText: { color: '#8E8E93', fontSize: 13, marginTop: 24, lineHeight: 18 },

  bottomFixedWrap: {
    paddingHorizontal: 24,
    paddingTop: 16,
    paddingBottom: Platform.OS === 'ios' ? 0 : 20,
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
  },
  disabledBtnText: {
    color: '#D1D5DB',
  },
});
