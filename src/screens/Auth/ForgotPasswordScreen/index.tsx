import React, { useState, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  KeyboardAvoidingView,
  ScrollView,
} from 'react-native';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { authRequestPasswordReset, authConfirmPasswordReset, resolvePhoneToEmail } from '../../../services/authService';
import { EMAIL_REGEX, E164_PHONE_REGEX, normalizeEmailAddress } from '../../../utils/authIdentifier';
import { DEFAULT_COUNTRY, type CountryPrefix } from '../../../utils/countryPrefixes';
import CountryPicker from '../../../components/CountryPicker';
import { useKeyboardHeight } from '../../../hooks/useKeyboardHeight';
import styles from './styles';

// ─── Schemas ─────────────────────────────────────────────────────────────────

const createRequestSchema = (selectedCountry: CountryPrefix) =>
  z.object({
    identifier: z
      .string()
      .trim()
      .min(1, 'Ingresa tu correo o número telefónico')
      .refine(
        (val) => {
          if (val.includes('@')) return EMAIL_REGEX.test(val.trim().toLowerCase());
          const digits = val.replace(/\D/g, '');
          if (!digits) return false;
          return E164_PHONE_REGEX.test(`+${selectedCountry.prefix}${digits}`);
        },
        'Ingresa un correo o número telefónico válido',
      ),
  });

const confirmSchema = z.object({
  code: z.string().min(6, 'El código debe tener 6 dígitos').max(6),
  newPassword: z.string().min(8, 'La contraseña debe tener al menos 8 caracteres'),
  confirmPassword: z.string().min(8, 'Confirma tu contraseña'),
}).refine((d) => d.newPassword === d.confirmPassword, {
  message: 'Las contraseñas no coinciden',
  path: ['confirmPassword'],
});

type RequestFormData = z.infer<ReturnType<typeof createRequestSchema>>;
type ConfirmFormData = z.infer<typeof confirmSchema>;

// ─── Props ───────────────────────────────────────────────────────────────────

interface ForgotPasswordScreenProps {
  onSuccess: () => void;
  onBack: () => void;
}

// ─── Paso 1: Solicitar código de recuperación ─────────────────────────────────

const RequestStep: React.FC<{
  onCodeSent: (identifier: string) => void;
  onBack: () => void;
}> = ({ onCodeSent, onBack }) => {
  const keyboardHeight = useKeyboardHeight();
  const [selectedCountry, setSelectedCountry] = useState<CountryPrefix>(DEFAULT_COUNTRY);
  const [showCountryPicker, setShowCountryPicker] = useState(false);

  const requestSchema = useMemo(() => createRequestSchema(selectedCountry), [selectedCountry]);

  const {
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
    setError,
  } = useForm<RequestFormData>({
    resolver: zodResolver(requestSchema),
    defaultValues: { identifier: '' },
  });

  const onSubmit = useCallback(
    async (data: RequestFormData) => {
      const rawIdentifier = data.identifier;

      if (rawIdentifier.includes('@')) {
        const email = normalizeEmailAddress(rawIdentifier);
        if (!email) {
          setError('identifier', { message: 'Correo electrónico inválido' });
          return;
        }

        const { error } = await authRequestPasswordReset(email);
        if (error) {
          setError('root', { message: error });
          return;
        }
        onCodeSent(email);
        return;
      }

      // Phone: resolver teléfono → email, luego password reset
      const phoneNumber = `+${selectedCountry.prefix}${rawIdentifier.replace(/\D/g, '')}`;

      const { data: resolveData, error: resolveError } = await resolvePhoneToEmail(phoneNumber);

      if (resolveError || !resolveData?.email) {
        setError('identifier', {
          message: resolveError || 'No se encontró una cuenta con este número',
        });
        return;
      }

      const { error } = await authRequestPasswordReset(resolveData.email);
      if (error) {
        setError('root', { message: error });
        return;
      }
      onCodeSent(resolveData.email);
    },
    [onCodeSent, setError, selectedCountry],
  );

  return (
    <KeyboardAvoidingView
      style={styles.fullScreen}
      behavior="padding"
      keyboardVerticalOffset={0}
    >
      <ScrollView contentContainerStyle={[styles.container, { paddingBottom: keyboardHeight }]} keyboardShouldPersistTaps="handled">
        <TouchableOpacity style={styles.backButton} onPress={onBack}>
          <Text style={styles.backText}>‹</Text>
        </TouchableOpacity>

        <View style={styles.logoContainer}>
          <Text style={styles.logoText}>goDeluxe</Text>
        </View>

        <Text style={styles.title}>Recuperar contraseña</Text>
        <Text style={styles.subtitle}>
          Ingresa tu correo o número telefónico y te enviaremos un código al método de recuperación asociado a tu cuenta.
        </Text>

        <View style={styles.inputWrapper}>
          <Text style={styles.label}>Correo o teléfono</Text>
          <Controller
            control={control}
            name="identifier"
            render={({ field: { onChange, onBlur, value } }) => (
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
                  style={[styles.phoneInput, errors.identifier && styles.inputError]}
                  placeholder="3312345678 o correo@ejemplo.com"
                  placeholderTextColor="#C7C7CC"
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  onBlur={onBlur}
                  onChangeText={onChange}
                  value={value}
                />
              </View>
            )}
          />
          {errors.identifier && <Text style={styles.errorText}>{errors.identifier.message}</Text>}
        </View>

        {errors.root && (
          <Text style={[styles.errorText, styles.errorCenter]}>{errors.root.message}</Text>
        )}

        <TouchableOpacity
          style={[styles.button, isSubmitting && styles.buttonDisabled]}
          onPress={handleSubmit(onSubmit)}
          disabled={isSubmitting}
          activeOpacity={0.8}
        >
          {isSubmitting ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.buttonText}>Enviar código</Text>
          )}
        </TouchableOpacity>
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

// ─── Paso 2: Confirmar código + nueva contraseña ──────────────────────────────

const ConfirmStep: React.FC<{
  identifier: string;
  onSuccess: () => void;
  onBack: () => void;
}> = ({ identifier, onSuccess, onBack }) => {
  const keyboardHeight = useKeyboardHeight();
  const {
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
    setError,
  } = useForm<ConfirmFormData>({
    resolver: zodResolver(confirmSchema),
    defaultValues: { code: '', newPassword: '', confirmPassword: '' },
  });

  const onSubmit = useCallback(
    async (data: ConfirmFormData) => {
      const { error } = await authConfirmPasswordReset(identifier, data.code, data.newPassword);
      if (error) {
        setError('root', { message: error });
        return;
      }
      onSuccess();
    },
    [identifier, onSuccess, setError],
  );

  return (
    <KeyboardAvoidingView
      style={styles.fullScreen}
      behavior="padding"
      keyboardVerticalOffset={0}
    >
      <ScrollView contentContainerStyle={[styles.container, { paddingBottom: keyboardHeight }]} keyboardShouldPersistTaps="handled">
        <TouchableOpacity style={styles.backButton} onPress={onBack}>
          <Text style={styles.backText}>‹</Text>
        </TouchableOpacity>

        <View style={styles.logoContainer}>
          <Text style={styles.logoText}>goDeluxe</Text>
        </View>

        <Text style={styles.title}>Nueva contraseña</Text>
        <Text style={styles.subtitle}>
          Ingresa el código que enviamos al método de recuperación asociado a tu cuenta.
        </Text>

        <View style={styles.inputWrapper}>
          <Text style={styles.label}>Código de verificación</Text>
          <Controller
            control={control}
            name="code"
            render={({ field: { onChange, onBlur, value } }) => (
              <TextInput
                style={[styles.input, errors.code && styles.inputError]}
                placeholder="123456"
                placeholderTextColor="#C7C7CC"
                keyboardType="number-pad"
                maxLength={6}
                onBlur={onBlur}
                onChangeText={onChange}
                value={value}
              />
            )}
          />
          {errors.code && <Text style={styles.errorText}>{errors.code.message}</Text>}
        </View>

        <View style={styles.inputWrapper}>
          <Text style={styles.label}>Nueva contraseña</Text>
          <Controller
            control={control}
            name="newPassword"
            render={({ field: { onChange, onBlur, value } }) => (
              <TextInput
                style={[styles.input, errors.newPassword && styles.inputError]}
                placeholder="Al menos 8 caracteres"
                placeholderTextColor="#C7C7CC"
                secureTextEntry
                onBlur={onBlur}
                onChangeText={onChange}
                value={value}
              />
            )}
          />
          {errors.newPassword && <Text style={styles.errorText}>{errors.newPassword.message}</Text>}
        </View>

        <View style={styles.inputWrapper}>
          <Text style={styles.label}>Confirmar contraseña</Text>
          <Controller
            control={control}
            name="confirmPassword"
            render={({ field: { onChange, onBlur, value } }) => (
              <TextInput
                style={[styles.input, errors.confirmPassword && styles.inputError]}
                placeholder="Repite la contraseña"
                placeholderTextColor="#C7C7CC"
                secureTextEntry
                onBlur={onBlur}
                onChangeText={onChange}
                value={value}
              />
            )}
          />
          {errors.confirmPassword && (
            <Text style={styles.errorText}>{errors.confirmPassword.message}</Text>
          )}
        </View>

        {errors.root && (
          <Text style={[styles.errorText, styles.errorCenter]}>{errors.root.message}</Text>
        )}

        <TouchableOpacity
          style={[styles.button, isSubmitting && styles.buttonDisabled]}
          onPress={handleSubmit(onSubmit)}
          disabled={isSubmitting}
          activeOpacity={0.8}
        >
          {isSubmitting ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.buttonText}>Restablecer contraseña</Text>
          )}
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

// ─── ForgotPasswordScreen (orquesta ambos pasos) ─────────────────────────────

const ForgotPasswordScreen: React.FC<ForgotPasswordScreenProps> = ({ onSuccess, onBack }) => {
  const [pendingIdentifier, setPendingIdentifier] = useState('');
  const [step, setStep] = useState<'request' | 'confirm'>('request');

  const handleCodeSent = useCallback((identifier: string) => {
    setPendingIdentifier(identifier);
    setStep('confirm');
  }, []);

  if (step === 'confirm') {
    return (
      <ConfirmStep
        identifier={pendingIdentifier}
        onSuccess={onSuccess}
        onBack={() => setStep('request')}
      />
    );
  }

  return <RequestStep onCodeSent={handleCodeSent} onBack={onBack} />;
};

export default ForgotPasswordScreen;
