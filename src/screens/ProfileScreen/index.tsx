import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import Header from '../../components/Header';
import CountryPicker from '../../components/CountryPicker';
import { useAuthStore } from '../../store/useAuthStore';
import {
  authUpdateName,
  authRequestPhoneUpdate,
  authConfirmPhoneUpdate,
} from '../../services/authService';
import { useKeyboardHeight } from '../../hooks/useKeyboardHeight';
import COUNTRIES, {
  type CountryPrefix,
  DEFAULT_COUNTRY,
  buildE164,
  findCountryByPrefix,
} from '../../utils/countryPrefixes';
import styles from './styles';

const nameSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, 'El nombre debe tener al menos 2 caracteres')
    .max(60, 'Máximo 60 caracteres')
    .regex(/^[A-Za-zÀ-ÿ' -]+$/, 'Usa solo letras y espacios'),
});

type NameFormData = z.infer<typeof nameSchema>;

const stripE164Prefix = (phone: string | null): string => {
  if (!phone) return '';
  const cleaned = phone.replace(/\D/g, '');
  for (const country of COUNTRIES) {
    if (cleaned.startsWith(country.prefix)) {
      return cleaned.slice(country.prefix.length);
    }
  }
  return cleaned;
};

type PhoneStep = 'idle' | 'code_sent' | 'confirming';

interface ProfileScreenProps {
  onBack: () => void;
}

const ProfileScreen: React.FC<ProfileScreenProps> = ({ onBack }) => {
  const keyboardHeight = useKeyboardHeight();
  const user = useAuthStore((s) => s.user);
  const refreshUser = useAuthStore((s) => s.refreshUser);

  const {
    control,
    handleSubmit,
    formState: { errors: nameErrors, isDirty: isNameDirty, isValid: isNameValid },
    setError: setNameError,
  } = useForm<NameFormData>({
    resolver: zodResolver(nameSchema),
    defaultValues: { fullName: user?.username ?? '' },
    mode: 'onChange',
  });

  const [isSavingName, setIsSavingName] = useState(false);

  const handleSaveName = useCallback(
    async (formData: NameFormData) => {
      setIsSavingName(true);
      const { error } = await authUpdateName({ name: formData.fullName });
      setIsSavingName(false);
      if (error) {
        setNameError('root', { message: error });
        return;
      }
      await refreshUser();
      Alert.alert('Nombre actualizado', 'Tu nombre se ha guardado correctamente.');
    },
    [refreshUser, setNameError],
  );

  const initialDigits = stripE164Prefix(user?.phoneNumber ?? '');
  const initialCountry = user?.phoneNumber
    ? findCountryByPrefix(user.phoneNumber.replace(/\D/g, '').slice(0, 3)) ?? DEFAULT_COUNTRY
    : DEFAULT_COUNTRY;

  const [selectedCountry, setSelectedCountry] = useState<CountryPrefix>(initialCountry);
  const [phoneDigits, setPhoneDigits] = useState(initialDigits);
  const [showCountryPicker, setShowCountryPicker] = useState(false);
  const [phoneStep, setPhoneStep] = useState<PhoneStep>('idle');
  const [pendingPhoneNumber, setPendingPhoneNumber] = useState<string>('');
  const [phoneConfirmCode, setPhoneConfirmCode] = useState('');
  const [isRequestingPhone, setIsRequestingPhone] = useState(false);
  const [isConfirmingPhone, setIsConfirmingPhone] = useState(false);
  const [phoneError, setPhoneError] = useState<string | null>(null);

  useEffect(() => {
    const digits = stripE164Prefix(user?.phoneNumber ?? '');
    setPhoneDigits(digits);
    const country = user?.phoneNumber
      ? findCountryByPrefix(user.phoneNumber.replace(/\D/g, '').slice(0, 3)) ?? DEFAULT_COUNTRY
      : DEFAULT_COUNTRY;
    setSelectedCountry(country);
    if (phoneStep === 'idle') {
      setPhoneError(null);
    }
  }, [user?.phoneNumber, phoneStep]);

  const currentE164 = buildE164(selectedCountry, phoneDigits);
  const originalE164 = user?.phoneNumber ?? '';
  const isPhoneDirty = currentE164 !== null && currentE164 !== originalE164;

  const handleRequestPhoneUpdate = useCallback(async () => {
    setPhoneError(null);

    const cleaned = phoneDigits.replace(/\D/g, '');
    if (cleaned.length < 4) {
      setPhoneError('Ingresa un número telefónico válido');
      return;
    }

    const e164 = buildE164(selectedCountry, phoneDigits);
    if (!e164) {
      setPhoneError('Número inválido. Revisa el país y los dígitos.');
      return;
    }

    setIsRequestingPhone(true);
    const { data, error } = await authRequestPhoneUpdate({ phoneNumber: e164 });
    setIsRequestingPhone(false);

    if (error) {
      setPhoneError(error);
      return;
    }

    setPendingPhoneNumber(e164);
    setPhoneStep('code_sent');
    setPhoneConfirmCode('');
    Alert.alert(
      'Código enviado',
      `Hemos enviado un código de 6 dígitos por SMS al número registrado.`,
    );
  }, [phoneDigits, selectedCountry]);

  const handleConfirmPhoneUpdate = useCallback(async () => {
    const code = phoneConfirmCode.trim();
    if (code.length < 6) {
      setPhoneError('Ingresa el código de 6 dígitos completo');
      return;
    }

    setPhoneError(null);
    setIsConfirmingPhone(true);
    const { error } = await authConfirmPhoneUpdate({
      phoneNumber: pendingPhoneNumber,
      confirmationCode: code,
    });
    setIsConfirmingPhone(false);

    if (error) {
      setPhoneError(error);
      return;
    }

    setPhoneStep('idle');
    setPendingPhoneNumber('');
    setPhoneConfirmCode('');
    await refreshUser();
    Alert.alert('Teléfono actualizado', 'Tu número telefónico se ha actualizado correctamente.');
  }, [phoneConfirmCode, pendingPhoneNumber, refreshUser]);

  const handleResendCode = useCallback(async () => {
    setPhoneError(null);
    setIsRequestingPhone(true);
    const { data, error } = await authRequestPhoneUpdate({ phoneNumber: pendingPhoneNumber });
    setIsRequestingPhone(false);

    if (error) {
      setPhoneError(error);
      return;
    }

    Alert.alert(
      'Código reenviado',
      'Hemos reenviado un código de 6 dígitos por SMS.',
    );
  }, [pendingPhoneNumber]);

  const handleCancelPhoneChange = useCallback(() => {
    setPhoneStep('idle');
    setPendingPhoneNumber('');
    setPhoneConfirmCode('');
    setPhoneError(null);
    setPhoneDigits(stripE164Prefix(user?.phoneNumber ?? ''));
    setSelectedCountry(
      user?.phoneNumber
        ? findCountryByPrefix(user.phoneNumber.replace(/\D/g, '').slice(0, 3)) ?? DEFAULT_COUNTRY
        : DEFAULT_COUNTRY,
    );
  }, [user?.phoneNumber]);

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior="padding"
      keyboardVerticalOffset={0}
    >
      <Header title="Perfil" onBack={onBack} style={styles.header} />

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: keyboardHeight + 30 }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.heroCard}>
          <Text style={styles.heroEyebrow}>Datos personales</Text>
          <Text style={styles.heroTitle}>Edita tu nombre y teléfono</Text>
          <Text style={styles.heroSubtitle}>
            {phoneStep === 'idle'
              ? 'Elige tu país, captura solo los dígitos de tu número. Verificaremos el cambio por SMS.'
              : 'Revisa tu bandeja de mensajes para el código de verificación.'}
          </Text>
        </View>

        {/* ─── Sección: Nombre ──────────────────────────────────────────────── */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Nombre completo</Text>
          <Text style={styles.sectionSubtitle}>
            Así te verán los conductores al aceptar tu viaje.
          </Text>

          <View style={styles.inputWrapper}>
            <Text style={styles.label}>Nombre</Text>
            <Controller
              control={control}
              name="fullName"
              render={({ field: { onChange, onBlur, value } }) => (
                <TextInput
                  style={[styles.input, nameErrors.fullName && styles.inputError]}
                  placeholder="Juan Perez"
                  placeholderTextColor="#C7C7CC"
                  autoCapitalize="words"
                  autoCorrect={false}
                  onBlur={onBlur}
                  onChangeText={onChange}
                  value={value}
                />
              )}
            />
            {nameErrors.fullName && (
              <Text style={styles.errorText}>{nameErrors.fullName.message}</Text>
            )}
          </View>

          {nameErrors.root && (
            <Text style={[styles.errorText, styles.errorCenter]}>
              {nameErrors.root.message}
            </Text>
          )}

          <TouchableOpacity
            style={[
              styles.primaryButton,
              (!isNameDirty || !isNameValid || isSavingName) && styles.primaryButtonDisabled,
            ]}
            onPress={handleSubmit(handleSaveName)}
            disabled={!isNameDirty || !isNameValid || isSavingName}
            activeOpacity={0.8}
          >
            {isSavingName ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.primaryButtonText}>Guardar nombre</Text>
            )}
          </TouchableOpacity>
        </View>

        {/* ─── Sección: Teléfono ────────────────────────────────────────────── */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Teléfono</Text>
          <Text style={styles.sectionSubtitle}>
            {phoneStep === 'idle'
              ? 'Selecciona tu país y captura solo los dígitos de tu número.'
              : `Ingresa el código que enviamos por SMS.`}
          </Text>

          {phoneStep === 'idle' ? (
            <>
              <View style={styles.inputWrapper}>
                <Text style={styles.label}>Número telefónico</Text>
                <View style={styles.phoneRow}>
                  <TouchableOpacity
                    style={styles.prefixBadge}
                    onPress={() => setShowCountryPicker(true)}
                    activeOpacity={0.7}
                  >
                    <Text style={styles.prefixBadgeText}>+{selectedCountry.prefix}</Text>
                    <MaterialIcons name="keyboard-arrow-down" size={14} color="#66666E" />
                  </TouchableOpacity>
                  <TextInput
                    style={[styles.phoneInput, phoneError && styles.inputError]}
                    placeholder="3312345678"
                    placeholderTextColor="#C7C7CC"
                    keyboardType="number-pad"
                    textContentType="telephoneNumber"
                    maxLength={selectedCountry.maxDigits}
                    autoCapitalize="none"
                    autoCorrect={false}
                    onChangeText={(t) => {
                      setPhoneDigits(t.replace(/\D/g, ''));
                      setPhoneError(null);
                    }}
                    value={phoneDigits}
                  />
                </View>
                {phoneError && (
                  <Text style={styles.errorText}>{phoneError}</Text>
                )}
              </View>

              <TouchableOpacity
                style={[
                  styles.primaryButton,
                  (!isPhoneDirty || isRequestingPhone) && styles.primaryButtonDisabled,
                ]}
                onPress={handleRequestPhoneUpdate}
                disabled={!isPhoneDirty || isRequestingPhone}
                activeOpacity={0.8}
              >
                {isRequestingPhone ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.primaryButtonText}>Actualizar teléfono</Text>
                )}
              </TouchableOpacity>
            </>
          ) : (
            <>
              <View style={styles.infoBanner}>
                <MaterialIcons name="info-outline" size={18} color="#254882" />
                <Text style={styles.infoBannerText}>
                  Se envió un código SMS al número nuevo. Puede tardar unos minutos.
                </Text>
              </View>

              <View style={styles.inputWrapper}>
                <Text style={styles.label}>Código de verificación</Text>
                <TextInput
                  style={[styles.codeInput, phoneError && styles.inputError]}
                  placeholder="000000"
                  placeholderTextColor="#C7C7CC"
                  keyboardType="number-pad"
                  maxLength={6}
                  autoFocus
                  autoCapitalize="none"
                  autoCorrect={false}
                  onChangeText={(t) => {
                    setPhoneConfirmCode(t);
                    setPhoneError(null);
                  }}
                  value={phoneConfirmCode}
                />
                {phoneError && (
                  <Text style={styles.errorText}>{phoneError}</Text>
                )}
              </View>

              <View style={styles.codeRow}>
                <TouchableOpacity
                  style={[
                    styles.confirmButton,
                    (phoneConfirmCode.length < 6 || isConfirmingPhone) && styles.confirmButtonDisabled,
                  ]}
                  onPress={handleConfirmPhoneUpdate}
                  disabled={phoneConfirmCode.length < 6 || isConfirmingPhone}
                  activeOpacity={0.8}
                >
                  {isConfirmingPhone ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text style={styles.confirmButtonText}>Confirmar</Text>
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.secondaryButton}
                  onPress={handleCancelPhoneChange}
                  activeOpacity={0.8}
                >
                  <Text style={styles.secondaryButtonText}>Cancelar</Text>
                </TouchableOpacity>
              </View>

              <TouchableOpacity
                style={styles.resendButton}
                onPress={handleResendCode}
                disabled={isRequestingPhone}
                activeOpacity={0.7}
              >
                {isRequestingPhone ? (
                  <ActivityIndicator size="small" color="#165DCC" />
                ) : (
                  <Text style={styles.resendButtonText}>Reenviar código</Text>
                )}
              </TouchableOpacity>
            </>
          )}
        </View>

        {/* ─── Sección: Email (solo lectura) ────────────────────────────────── */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Correo electrónico</Text>
          <Text style={styles.sectionSubtitle}>
            Usas este correo para iniciar sesión. No se puede modificar desde la app.
          </Text>
          <View style={styles.inputWrapper}>
            <Text style={styles.label}>Email</Text>
            <Text style={styles.displayOnlyInput}>
              {user?.email ?? 'No disponible'}
            </Text>
          </View>
        </View>
      </ScrollView>

      <CountryPicker
        visible={showCountryPicker}
        selected={selectedCountry}
        onSelect={setSelectedCountry}
        onClose={() => setShowCountryPicker(false)}
      />
    </KeyboardAvoidingView>
  );
};

export default ProfileScreen;
