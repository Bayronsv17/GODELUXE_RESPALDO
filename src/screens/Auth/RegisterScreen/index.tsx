import React, { useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  KeyboardAvoidingView,
  ScrollView,
} from 'react-native';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { authSignUp } from '../../../services/authService';
import { useKeyboardHeight } from '../../../hooks/useKeyboardHeight';
import styles from './styles';

// ─── Esquema de validación — solo correo ────────────────────────────────────

const registerSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, 'El nombre debe tener al menos 2 caracteres')
      .max(60, 'Máximo 60 caracteres')
      .regex(/^[A-Za-zÀ-ÿ' -]+$/, 'Usa solo letras y espacios'),
    email: z
      .string()
      .trim()
      .min(1, 'El correo es requerido')
      .email('Email inválido'),
    password: z
      .string()
      .min(8, 'Mínimo 8 caracteres')
      .refine((val) => /[A-Z]/.test(val), 'Debe incluir al menos una mayúscula')
      .refine((val) => /[0-9]/.test(val), 'Debe incluir al menos un número'),
    confirmPassword: z.string().min(1, 'Confirma tu contraseña'),
  })
  .superRefine((data, ctx) => {
    if (data.password !== data.confirmPassword) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Las contraseñas no coinciden',
        path: ['confirmPassword'],
      });
    }
  });

type RegisterFormData = z.infer<typeof registerSchema>;

// ─── Props ──────────────────────────────────────────────────────────────────

interface RegisterScreenProps {
  onGoToLogin: () => void;
  onGoToConfirm: (identifier: string) => void;
}

// ─── Component ──────────────────────────────────────────────────────────────

const RegisterScreen: React.FC<RegisterScreenProps> = ({
  onGoToLogin,
  onGoToConfirm,
}) => {
  const keyboardHeight = useKeyboardHeight();

  const {
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
    setError,
  } = useForm<RegisterFormData>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      fullName: '',
      email: '',
      password: '',
      confirmPassword: '',
    },
  });

  const onSubmit = useCallback(
    async (formData: RegisterFormData) => {
      const email = formData.email?.trim().toLowerCase();
      if (!email) {
        setError('email', { message: 'Email inválido' });
        return;
      }

      const { error } = await authSignUp({
        fullName: formData.fullName,
        email,
        password: formData.password,
      });

      if (error) {
        setError('root', { message: error });
        return;
      }

      onGoToConfirm(email);
    },
    [setError, onGoToConfirm],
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
        <TouchableOpacity style={styles.backButton} onPress={onGoToLogin}>
          <Text style={styles.backText}>← Volver</Text>
        </TouchableOpacity>

        <Text style={styles.title}>Crear cuenta</Text>
        <Text style={styles.subtitle}>Es rápido y fácil</Text>

        {/* Full name */}
        <View style={styles.inputWrapper}>
          <Text style={styles.label}>Nombre completo</Text>
          <Controller
            control={control}
            name="fullName"
            render={({ field: { onChange, onBlur, value } }) => (
              <TextInput
                style={[styles.input, errors.fullName && styles.inputError]}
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
          {errors.fullName && (
            <Text style={styles.errorText}>{errors.fullName.message}</Text>
          )}
        </View>

        {/* Email */}
        <View style={styles.inputWrapper}>
          <Text style={styles.label}>Correo electrónico</Text>
          <Controller
            control={control}
            name="email"
            render={({ field: { onChange, onBlur, value } }) => (
              <TextInput
                style={[styles.input, errors.email && styles.inputError]}
                placeholder="tu@email.com"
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
          {errors.email && (
            <Text style={styles.errorText}>{errors.email.message}</Text>
          )}
        </View>

        {/* Password */}
        <View style={styles.inputWrapper}>
          <Text style={styles.label}>Contraseña</Text>
          <Controller
            control={control}
            name="password"
            render={({ field: { onChange, onBlur, value } }) => (
              <TextInput
                style={[styles.input, errors.password && styles.inputError]}
                placeholder="Mínimo 8 caracteres, 1 mayúscula y 1 número"
                placeholderTextColor="#C7C7CC"
                secureTextEntry
                onBlur={onBlur}
                onChangeText={onChange}
                value={value}
              />
            )}
          />
          {errors.password && (
            <Text style={styles.errorText}>{errors.password.message}</Text>
          )}
        </View>

        {/* Confirm Password */}
        <View style={styles.inputWrapper}>
          <Text style={styles.label}>Confirmar contraseña</Text>
          <Controller
            control={control}
            name="confirmPassword"
            render={({ field: { onChange, onBlur, value } }) => (
              <TextInput
                style={[
                  styles.input,
                  errors.confirmPassword && styles.inputError,
                ]}
                placeholder="Repite tu contraseña"
                placeholderTextColor="#C7C7CC"
                secureTextEntry
                onBlur={onBlur}
                onChangeText={onChange}
                value={value}
              />
            )}
          />
          {errors.confirmPassword && (
            <Text style={styles.errorText}>
              {errors.confirmPassword.message}
            </Text>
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
            <Text style={styles.buttonText}>Crear cuenta</Text>
          )}
        </TouchableOpacity>

        {/* Footer */}
        <View style={styles.footer}>
          <Text style={styles.footerText}>¿Ya tienes cuenta? </Text>
          <TouchableOpacity onPress={onGoToLogin}>
            <Text style={styles.footerLink}>Inicia sesión</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

export default RegisterScreen;
