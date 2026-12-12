import React, { useCallback, useState } from 'react';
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
import { authSignIn } from '../../../services/authService';
import { useAuthStore } from '../../../store/useAuthStore';
import { EMAIL_REGEX, normalizeEmailAddress } from '../../../utils/authIdentifier';
import { useKeyboardHeight } from '../../../hooks/useKeyboardHeight';
import styles from './styles';

// ─── Esquema de validación — solo email (phone removido) ────────────────────

const loginSchema = z.object({
  identifier: z
    .string()
    .trim()
    .min(1, 'Ingresa tu correo electrónico')
    .refine((val) => EMAIL_REGEX.test(val.trim().toLowerCase()), 'Ingresa un correo válido'),
  password: z.string().min(8, 'La contraseña debe tener al menos 8 caracteres'),
});

type LoginFormData = z.infer<typeof loginSchema>;

// ─── Props ──────────────────────────────────────────────────────────────────

interface LoginScreenProps {
  onGoToRegister: () => void;
  onGoToForgot?: () => void;
}

// ─── Component ──────────────────────────────────────────────────────────────

const LoginScreen: React.FC<LoginScreenProps> = ({ onGoToRegister, onGoToForgot }) => {
  const keyboardHeight = useKeyboardHeight();
  const setUser = useAuthStore((s) => s.setUser);
  const [showPassword, setShowPassword] = useState(false);

  const {
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
    setError,
  } = useForm<LoginFormData>({
    resolver: zodResolver(loginSchema),
    defaultValues: { identifier: '', password: '' },
  });

  const handleEmailSignIn = useCallback(
    async (email: string, password: string) => {
      const { data, error } = await authSignIn({
        identifier: email,
        password,
      });

      if (error || !data) {
        setError('root', { message: error ?? 'Error al iniciar sesión' });
        return;
      }

      if (!data.isSignedIn) {
        const signInStep = data.nextStep?.signInStep;
        const messageByStep: Record<string, string> = {
          CONFIRM_SIGN_UP: 'Tu cuenta no está confirmada. Confirma tu registro para continuar.',
          RESET_PASSWORD: 'Debes restablecer tu contraseña antes de iniciar sesión.',
          CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED:
            'Debes actualizar tu contraseña antes de continuar.',
        };

        setError('root', {
          message:
            (signInStep && messageByStep[signInStep]) ||
            `No se pudo completar el inicio de sesión (${signInStep ?? 'paso desconocido'}).`,
        });
        return;
      }

      setUser(data.user);
    },
    [setUser, setError],
  );

  const onSubmit = useCallback(
    async (formData: LoginFormData) => {
      const email = normalizeEmailAddress(formData.identifier);
      if (!email) {
        setError('identifier', { message: 'Correo electrónico inválido' });
        return;
      }
      await handleEmailSignIn(email, formData.password);
    },
    [setError, handleEmailSignIn],
  );

  return (
    <KeyboardAvoidingView
      style={styles.fullScreen}
      behavior="padding"
      keyboardVerticalOffset={0}
    >
      <ScrollView
        contentContainerStyle={[styles.container, { paddingBottom: keyboardHeight }]}
        keyboardShouldPersistTaps="handled"
      >
        {/* Logo */}
        <View style={styles.logoContainer}>
          <Text style={styles.logoText}>goDeluxe</Text>
          <Text style={styles.logoSubtitle}>Tu viaje, tu estilo</Text>
        </View>

        <Text style={styles.title}>Iniciar sesión</Text>
        <Text style={styles.subtitle}>Bienvenido de vuelta</Text>

        {/* Email */}
        <View style={styles.inputWrapper}>
          <Text style={styles.label}>Correo electrónico</Text>
          <Controller
            control={control}
            name="identifier"
            render={({ field: { onChange, onBlur, value } }) => (
              <TextInput
                style={[styles.input, errors.identifier && styles.inputError]}
                placeholder="correo@ejemplo.com"
                placeholderTextColor="#C7C7CC"
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                onBlur={onBlur}
                onChangeText={onChange}
                value={value}
              />
            )}
          />
          {errors.identifier && (
            <Text style={styles.errorText}>{errors.identifier.message}</Text>
          )}
        </View>

        {/* Password */}
        <View style={styles.inputWrapper}>
          <Text style={styles.label}>Contraseña</Text>
          <Controller
            control={control}
            name="password"
            render={({ field: { onChange, onBlur, value } }) => (
              <View style={styles.passwordInputWrap}>
                <TextInput
                  style={[styles.input, styles.passwordInput, errors.password && styles.inputError]}
                  placeholder="Tu contraseña"
                  placeholderTextColor="#C7C7CC"
                  secureTextEntry={!showPassword}
                  onBlur={onBlur}
                  onChangeText={onChange}
                  value={value}
                />
                <TouchableOpacity
                  style={styles.eyeButton}
                  onPress={() => setShowPassword((prev) => !prev)}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                >
                  <MaterialIcons
                    name={showPassword ? 'visibility-off' : 'visibility'}
                    size={20}
                    color="#636366"
                  />
                </TouchableOpacity>
              </View>
            )}
          />
          {errors.password && (
            <Text style={styles.errorText}>{errors.password.message}</Text>
          )}
        </View>

        {/* Error global */}
        {errors.root && (
          <Text style={[styles.errorText, styles.errorCenter]}>
            {errors.root.message}
          </Text>
        )}

        {/* Submit */}
        <TouchableOpacity
          style={[styles.button, isSubmitting && styles.buttonDisabled]}
          onPress={handleSubmit(onSubmit)}
          disabled={isSubmitting}
          activeOpacity={0.8}
        >
          {isSubmitting ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.buttonText}>Entrar</Text>
          )}
        </TouchableOpacity>

        {/* Link recuperar contraseña */}
        {onGoToForgot && (
          <TouchableOpacity
            style={styles.forgotLinkContainer}
            onPress={onGoToForgot}
            activeOpacity={0.7}
          >
            <Text style={styles.footerLink}>¿Olvidaste tu contraseña?</Text>
          </TouchableOpacity>
        )}

        {/* Footer */}
        <View style={styles.footer}>
          <Text style={styles.footerText}>¿No tienes cuenta? </Text>
          <TouchableOpacity onPress={onGoToRegister}>
            <Text style={styles.footerLink}>Regístrate</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

export default LoginScreen;
