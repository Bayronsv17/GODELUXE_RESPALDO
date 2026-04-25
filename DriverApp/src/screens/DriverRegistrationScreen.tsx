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
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/Ionicons';
import { launchImageLibrary } from 'react-native-image-picker';
import { useDriverStore } from '../store/useDriverStore';
import { useAuthStore } from '../store/useAuthStore';
import { DriverAccount, VehicleTier } from '../types';
import { registerDriverToRDS } from '../services/goDeluxeApiService';
import { uploadProviderDocumentsIfNeeded } from '../services/documentUploadService';

const TIER_MOCK_DATA: Record<VehicleTier, { label: string; desc: string; }> = {
  DELUXE: { label: 'Go Deluxe', desc: 'Viajes premium' },
  DELUXE_BLACK: { label: 'Go Black', desc: 'Autos de lujo' },
  DELUXE_SUV: { label: 'Go SUV', desc: 'Vehículos espaciosos' }
};

export default function DriverRegistrationScreen() {
  const insets = useSafeAreaInsets();
  
  const { setDriverAccount } = useDriverStore();
  const { authUser, setAuthUser } = useAuthStore();

  const [step, setStep] = useState(1);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Step 1: Phone
  const [cellphone, setCellphone] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const isStep1Valid = cellphone.length >= 10 && acceptedTerms;

  // Step 2: Datos de la persona
  const [lastName, setLastName] = useState('');
  const [firstName, setFirstName] = useState('');
  const [city, setCity] = useState('');
  const [curp, setCurp] = useState('');

  const isStep2Valid =
    Boolean(lastName.trim()) &&
    Boolean(firstName.trim()) &&
    Boolean(city.trim()) &&
    Boolean(curp.trim());

  // Step 3: Datos del vehículo
  const [vehicleBrand, setVehicleBrand] = useState('');
  const [vehicleModel, setVehicleModel] = useState('');
  const [vehicleYear, setVehicleYear] = useState('');
  const [vehiclePlate, setVehiclePlate] = useState('');
  const [licenseNumberText, setLicenseNumberText] = useState('');
  const selectedTierKey: VehicleTier = 'DELUXE';

  const isStep3Valid =
    Boolean(vehicleBrand.trim()) &&
    Boolean(vehicleModel.trim()) &&
    Boolean(vehicleYear.trim()) &&
    Boolean(vehiclePlate.trim()) &&
    Boolean(licenseNumberText.trim());

  // Step 4: Documents
  const [inePhotoUri, setInePhotoUri] = useState('');
  const [autoColor, setAutoColor] = useState('');
  const [licensePhotoUri, setLicensePhotoUri] = useState('');
  const [profilePhotoUri, setProfilePhotoUri] = useState('');
  const [circulationCardPhotoUri, setCirculationCardPhotoUri] = useState('');

  const uploadedDocsCount = [
    inePhotoUri,
    autoColor,
    licensePhotoUri,
    profilePhotoUri,
    circulationCardPhotoUri,
  ].filter(x => x.trim().length > 0).length;
  
  const isStep4Valid = uploadedDocsCount === 5;

  // Navigation
  const handleNext = () => setStep(step + 1);
  const handleBack = () => { if (step > 1) setStep(step - 1); };
  const handleExit = () => setAuthUser(null);

  const pickDocumentImage = async (field: 'ine' | 'license' | 'profile' | 'circulation') => {
    const result = await launchImageLibrary({ mediaType: 'photo', selectionLimit: 1 });
    if (result.didCancel || !result.assets || result.assets.length === 0) return;
    const uri = result.assets[0].uri || '';
    if (!uri) return;

    if (field === 'ine') setInePhotoUri(uri);
    else if (field === 'license') setLicensePhotoUri(uri);
    else if (field === 'profile') setProfilePhotoUri(uri);
    else if (field === 'circulation') setCirculationCardPhotoUri(uri);
  };

  const submitRegistration = async () => {
    if (!authUser || !isStep4Valid) return;
    setIsSubmitting(true);
    try {
      const mockPayload: DriverAccount = {
        userId: authUser.userId,
        phone: `+52${cellphone}`,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        city: city.trim(),
        curp: curp.trim(),
        serviceType: 'AUTO',
        vehicleModel: `${vehicleBrand.trim()} ${vehicleModel.trim()} ${vehicleYear.trim()}`,
        vehiclePlate: vehiclePlate.trim(),
        vehicleTier: selectedTierKey,
        earningsMultiplier: 1.0,
        documents: {
          profilePhotoUri,
          licensePhotoUri,
          circulationCardPhotoUri,
        },
        createdAt: new Date().toISOString(),
        status: 'PENDING_APPROVAL',
      };
      
      const restPayload = {
        driverId: authUser.userId,
        fullName: `${firstName} ${lastName}`.trim(),
        email: authUser.email || '',
        phoneNumber: cellphone,           // 10 dígitos sin prefijo +52 (según spec del backend)
        carModel: mockPayload.vehicleModel,
        carColor: autoColor.trim() || 'N/A',
        plates: vehiclePlate.trim(),
        licenseNumber: licenseNumberText.trim(),
        photoUrl: profilePhotoUri
      };

      const result = await registerDriverToRDS(restPayload);

      if (result.success) {
        // Conductor registrado → queda en revisión hasta que admin apruebe
        const finalPayload = { ...mockPayload, status: 'PENDING_APPROVAL' } as DriverAccount;
        setDriverAccount(finalPayload);
        // Guardar sesión para que persista tras reiniciar la app
        import('@react-native-async-storage/async-storage').then(({ default: AsyncStorage }) => {
          AsyncStorage.setItem(`@godeluxe_driver_account:${authUser.userId}`, JSON.stringify(finalPayload)).catch(() => {});
        });
      } else {
        Alert.alert('Error', result.error || 'Error de conexión con el banco central operativo.');
      }
    } catch (e: any) {
      console.warn('Registro REST API Error:', e);
      Alert.alert('Error', e.message || 'Error en el proceso de registro.');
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

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          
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
                <TextInput style={styles.cleanInput} value={curp} onChangeText={setCurp} autoCapitalize="characters" />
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
                <TextInput style={styles.cleanInput} value={vehiclePlate} onChangeText={setVehiclePlate} autoCapitalize="characters" />
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Número de Licencia de Conducir</Text>
                <TextInput style={styles.cleanInput} value={licenseNumberText} onChangeText={setLicenseNumberText} autoCapitalize="characters" />
              </View>

            </View>
          )}

          {step === 4 && (
            <View style={styles.stepBlock}>
              <View style={styles.docHeaderTitleRow}>
                 <Text style={styles.docMainTitle}>Documentos requeridos</Text>
                 <View style={{ flex: 1, minWidth: 10 }} />
                 <Text style={styles.docCounterText}>
                    <Text style={{ fontWeight: '800', color: '#1C1C1E' }}>{uploadedDocsCount}</Text> / 5 archivos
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

              <View style={styles.docItemRow}>
                <View style={styles.docItemIconBox}><Icon name="document-text" size={20} color="#8E8E93" /></View>
                <View style={styles.docItemInfo}>
                  <Text style={styles.docItemTitle}>Color del auto</Text>
                  <TextInput style={styles.inlineColorInput} placeholder="Escribe el color" placeholderTextColor="#C7C7CC" value={autoColor} onChangeText={setAutoColor} />
                </View>
                {!autoColor && <Text style={styles.docItemPending}>Agregar {'>'}</Text>}
              </View>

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
            <Text style={[styles.mainBtnText, !isStep3Valid && styles.disabledBtnText]}>Finalizar</Text>
          </TouchableOpacity>
        )}

        {step === 4 && (
          <TouchableOpacity style={[styles.mainBtn, (!isStep4Valid || isSubmitting) && styles.disabledBtn]} disabled={!isStep4Valid || isSubmitting} onPress={submitRegistration}>
            <Text style={[styles.mainBtnText, (!isStep4Valid || isSubmitting) && styles.disabledBtnText]}>Siguiente Paso</Text>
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

  tierCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E5EA',
  },
  tierCardActive: {
    backgroundColor: '#FAFAFA',
  },
  tierTitle: {
    fontSize: 18,
    color: '#1C1C1E',
  },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: '#C7C7CC', alignItems: 'center', justifyContent: 'center' },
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
