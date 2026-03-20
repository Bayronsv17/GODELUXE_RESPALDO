/**
 * AuthSessionScreen — Login / Registro / Recuperar contraseña
 * Paleta: negro profundo + amarillo oro (GODELUX)
 */
import React, { useState, useRef } from 'react';
import {
    View,
    Text,
    TextInput,
    TouchableOpacity,
    StyleSheet,
    ActivityIndicator,
    KeyboardAvoidingView,
    Platform,
    ScrollView,
    Animated,
    Image,
    Modal,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import {
    signInWithEmail,
    registerWithEmail,
    sendPasswordRecoveryCode,
    confirmPasswordRecovery,
    confirmRegistration,
    resendVerificationCode,
} from '../services/authService';
import { AuthSessionUser } from '../types';

type AuthView = 'login' | 'register' | 'register_confirm' | 'forgot' | 'forgot_confirm';

import { useAuthStore } from '../store/useAuthStore';

export default function AuthSessionScreen() {
    const { setAuthUser } = useAuthStore();
    const [view, setView] = useState<AuthView>('login');

    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [recoveryCode, setRecoveryCode] = useState('');
    const [newPassword, setNewPassword] = useState('');
    const [showPass, setShowPass] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [alertConfig, setAlertConfig] = useState<{ title?: string; message: string; confirmText?: string; onConfirm?: () => void } | null>(null);

    const shakeAnim = useRef(new Animated.Value(0)).current;

    const shake = () => {
        Animated.sequence([
            Animated.timing(shakeAnim, { toValue: 8, duration: 60, useNativeDriver: true }),
            Animated.timing(shakeAnim, { toValue: -8, duration: 60, useNativeDriver: true }),
            Animated.timing(shakeAnim, { toValue: 6, duration: 60, useNativeDriver: true }),
            Animated.timing(shakeAnim, { toValue: -4, duration: 60, useNativeDriver: true }),
            Animated.timing(shakeAnim, { toValue: 0, duration: 50, useNativeDriver: true }),
        ]).start();
    };

    const showError = (msg: string) => {
        setError(msg);
        shake();
    };

    const clearForm = () => {
        setError('');
        setPassword('');
        setConfirmPassword('');
        setRecoveryCode('');
        setNewPassword('');
    };

    const gotoView = (v: AuthView) => {
        clearForm();
        setView(v);
    };

    // ─── LOGIN ─────────────────────────────────────────────────────────────────
    const handleLogin = async () => {
        const trimEmail = email.trim();
        if (!trimEmail) return showError('Ingresa tu correo electrónico.');
        if (!password) return showError('Ingresa tu contraseña.');
        setLoading(true);
        setError('');
        try {
            const user = await signInWithEmail(trimEmail, password);
            setAuthUser(user);
        } catch (e: any) {
            if (e.name === 'UserNotConfirmedException' || e.message?.includes('not confirmed')) {
                try {
                    await resendVerificationCode(trimEmail);
                    setView('register_confirm');
                    setAlertConfig({
                        title: 'Cuenta pendiente',
                        message: 'Parece que tu cuenta no ha sido verificada. Te enviamos un nuevo código a tu correo.',
                        confirmText: 'Entendido'
                    });
                } catch {
                    showError('Error al reenviar el código. Revisa tus datos.');
                }
            } else {
                showError(e.message ?? 'Error al iniciar sesión. Verifica tus datos.');
            }
        } finally {
            setLoading(false);
        }
    };

    // ─── REGISTER ──────────────────────────────────────────────────────────────
    const handleRegister = async () => {
        const trimEmail = email.trim();
        if (!trimEmail) return showError('Ingresa un correo electrónico válido.');
        if (!trimEmail.includes('@')) return showError('El correo no es válido.');
        if (password.length < 8) return showError('La contraseña debe tener al menos 8 caracteres.');
        if (password !== confirmPassword) return showError('Las contraseñas no coinciden.');
        setLoading(true);
        setError('');
        try {
            const signUpResponse = await registerWithEmail(trimEmail, password);
            if (signUpResponse.nextStep?.signUpStep === 'CONFIRM_SIGN_UP' || !signUpResponse.isSignUpComplete) {
                setView('register_confirm');
            } else {
                const user = await signInWithEmail(trimEmail, password);
                setAuthUser(user);
            }
        } catch (e: any) {
            showError(e.message ?? 'Error al crear la cuenta. Intenta de nuevo.');
        } finally {
            setLoading(false);
        }
    };

    // ─── CONFIRM REGISTRATION ──────────────────────────────────────────────────
    const handleConfirmRegistration = async () => {
        const trimEmail = email.trim();
        if (!recoveryCode.trim()) return showError('Ingresa el código que enviamos a tu correo.');
        setLoading(true);
        setError('');
        try {
            await confirmRegistration(trimEmail, recoveryCode);
            const user = await signInWithEmail(trimEmail, password);
            setAuthUser(user);
            setAlertConfig({
                title: 'Cuenta verificada',
                message: 'Tu cuenta ha sido confirmada con éxito. Ya puedes empezar.',
                confirmText: 'Aceptar'
            });
        } catch (e: any) {
            showError(e.message ?? 'Código inválido o expirado. Verifica otra vez.');
        } finally {
            setLoading(false);
        }
    };

    // ─── FORGOT PASSWORD ───────────────────────────────────────────────────────
    const handleSendCode = async () => {
        const trimEmail = email.trim();
        if (!trimEmail) return showError('Ingresa tu correo electrónico.');
        setLoading(true);
        setError('');
        try {
            await sendPasswordRecoveryCode(trimEmail);
            setView('forgot_confirm');
        } catch (e: any) {
            showError(e.message ?? 'No se encontró una cuenta con ese correo.');
        } finally {
            setLoading(false);
        }
    };

    const handleConfirmReset = async () => {
        if (!recoveryCode.trim()) return showError('Ingresa el código de recuperación.');
        if (newPassword.length < 8) return showError('La nueva contraseña debe tener al menos 8 caracteres.');
        setLoading(true);
        setError('');
        try {
            await confirmPasswordRecovery(email.trim(), recoveryCode, newPassword);
            setAlertConfig({
                title: '¡Listo!',
                message: 'Contraseña actualizada. Ahora inicia sesión.',
                onConfirm: () => gotoView('login'),
            });
        } catch (e: any) {
            showError(e.message ?? 'Código inválido. Inténtalo de nuevo.');
        } finally {
            setLoading(false);
        }
    };

    // ─── UI ────────────────────────────────────────────────────────────────────
    const isLogin = view === 'login';
    const isRegister = view === 'register';
    const isRegisterConfirm = view === 'register_confirm';
    const isForgot = view === 'forgot';
    const isForgotConfirm = view === 'forgot_confirm';

    const title = isLogin ? 'Bienvenido'
        : isRegister ? 'Crear cuenta'
            : isRegisterConfirm ? 'Verifica tu cuenta'
            : isForgot ? 'Recuperar contraseña'
                : '¡Revisa tu correo!';

    const subtitle = isLogin ? 'Inicia sesión para continuar como conductor GODELUX'
        : isRegister ? 'Regístrate para comenzar a conducir con nosotros'
            : isRegisterConfirm ? `Ingresa el código enviado a ${email.trim()}`
            : isForgot ? 'Te enviaremos un código de verificación'
                : `Ingresa el código enviado a ${email.trim()}`;

    const onPrimary = isLogin ? handleLogin
        : isRegister ? handleRegister
            : isRegisterConfirm ? handleConfirmRegistration
            : isForgot ? handleSendCode
                : handleConfirmReset;

    const primaryLabel = isLogin ? 'Iniciar sesión'
        : isRegister ? 'Crear cuenta'
            : isRegisterConfirm ? 'Verificar y continuar'
            : isForgot ? 'Enviar código'
                : 'Cambiar contraseña';

    return (
        <KeyboardAvoidingView
            style={styles.root}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
            <ScrollView
                contentContainerStyle={styles.scroll}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
            >
                {/* Logo/Brand */}
                <View style={styles.brand}>
                    <Image
                        source={require('../assets/images/logo.png')}
                        style={styles.logoImage}
                        resizeMode="contain"
                    />
                </View>

                {/* Card */}
                <Animated.View style={[styles.card, { transform: [{ translateX: shakeAnim }] }]}>
                    <Text style={styles.cardTitle}>{title}</Text>
                    <Text style={styles.cardSubtitle}>{subtitle}</Text>

                    {/* Email */}
                    {!(isForgotConfirm || isRegisterConfirm) && (
                        <View style={styles.fieldWrap}>
                            <Icon name="email-outline" size={18} color="#6B6B6B" style={styles.fieldIcon} />
                            <TextInput
                                style={styles.input}
                                placeholder="Correo electrónico"
                                placeholderTextColor="#6B6B6B"
                                value={email}
                                onChangeText={setEmail}
                                keyboardType="email-address"
                                autoCapitalize="none"
                                autoCorrect={false}
                                editable={!loading}
                            />
                        </View>
                    )}

                    {/* Contraseña (login + register) */}
                    {(isLogin || isRegister) && (
                        <View style={styles.fieldWrap}>
                            <Icon name="lock-outline" size={18} color="#6B6B6B" style={styles.fieldIcon} />
                            <TextInput
                                style={styles.input}
                                placeholder="Contraseña"
                                placeholderTextColor="#6B6B6B"
                                value={password}
                                onChangeText={setPassword}
                                secureTextEntry={!showPass}
                                editable={!loading}
                            />
                            <TouchableOpacity onPress={() => setShowPass(!showPass)} style={styles.eyeButton}>
                                <Icon name={showPass ? 'eye-off-outline' : 'eye-outline'} size={18} color="#6B6B6B" />
                            </TouchableOpacity>
                        </View>
                    )}

                    {/* Confirmar contraseña (register) */}
                    {isRegister && (
                        <View style={styles.fieldWrap}>
                            <Icon name="lock-check-outline" size={18} color="#6B6B6B" style={styles.fieldIcon} />
                            <TextInput
                                style={styles.input}
                                placeholder="Confirmar contraseña"
                                placeholderTextColor="#6B6B6B"
                                value={confirmPassword}
                                onChangeText={setConfirmPassword}
                                secureTextEntry={!showPass}
                                editable={!loading}
                            />
                        </View>
                    )}

                    {/* Código de verificación (register_confirm) */}
                    {isRegisterConfirm && (
                        <View style={styles.fieldWrap}>
                            <Icon name="numeric" size={18} color="#6B6B6B" style={styles.fieldIcon} />
                            <TextInput
                                style={styles.input}
                                placeholder="Código de verificación"
                                placeholderTextColor="#6B6B6B"
                                value={recoveryCode}
                                onChangeText={setRecoveryCode}
                                keyboardType="number-pad"
                                editable={!loading}
                            />
                        </View>
                    )}

                    {/* Código de recuperación (forgot_confirm) */}
                    {isForgotConfirm && (
                        <>
                            <View style={styles.fieldWrap}>
                                <Icon name="numeric" size={18} color="#6B6B6B" style={styles.fieldIcon} />
                                <TextInput
                                    style={styles.input}
                                    placeholder="Código de verificación"
                                    placeholderTextColor="#6B6B6B"
                                    value={recoveryCode}
                                    onChangeText={setRecoveryCode}
                                    keyboardType="number-pad"
                                    editable={!loading}
                                />
                            </View>
                            <View style={styles.fieldWrap}>
                                <Icon name="lock-reset" size={18} color="#6B6B6B" style={styles.fieldIcon} />
                                <TextInput
                                    style={styles.input}
                                    placeholder="Nueva contraseña"
                                    placeholderTextColor="#6B6B6B"
                                    value={newPassword}
                                    onChangeText={setNewPassword}
                                    secureTextEntry={!showPass}
                                    editable={!loading}
                                />
                                <TouchableOpacity onPress={() => setShowPass(!showPass)} style={styles.eyeButton}>
                                    <Icon name={showPass ? 'eye-off-outline' : 'eye-outline'} size={18} color="#6B6B6B" />
                                </TouchableOpacity>
                            </View>
                        </>
                    )}

                    {/* Error */}
                    {!!error && (
                        <View style={styles.errorWrap}>
                            <Icon name="alert-circle-outline" size={14} color="#ef4444" />
                            <Text style={styles.errorText}>{error}</Text>
                        </View>
                    )}

                    {/* ¿Olvidaste tu contraseña? (solo en login) */}
                    {isLogin && (
                        <TouchableOpacity onPress={() => gotoView('forgot')} style={styles.forgotLink}>
                            <Text style={styles.forgotText}>¿Olvidaste tu contraseña?</Text>
                        </TouchableOpacity>
                    )}

                    {/* Botón primario */}
                    <TouchableOpacity
                        style={[styles.primaryBtn, loading && styles.primaryBtnDisabled]}
                        onPress={onPrimary}
                        disabled={loading}
                        activeOpacity={0.85}
                    >
                        {loading ? (
                            <ActivityIndicator color="#0A0A0A" size="small" />
                        ) : (
                            <Text style={styles.primaryBtnText}>{primaryLabel}</Text>
                        )}
                    </TouchableOpacity>

                    {/* Volver (en forgot / forgot_confirm / register / register_confirm) */}
                    {(isForgot || isForgotConfirm || isRegister || isRegisterConfirm) && (
                        <TouchableOpacity onPress={() => gotoView('login')} style={styles.backLink}>
                            <Icon name="arrow-left" size={14} color="#6B6B6B" />
                            <Text style={styles.backLinkText}>Volver al inicio de sesión</Text>
                        </TouchableOpacity>
                    )}
                </Animated.View>

                {/* Cambiar entre login y registro */}
                {(isLogin || isRegister) && (
                    <View style={styles.switchRow}>
                        <Text style={styles.switchText}>
                            {isLogin ? '¿No tienes cuenta?' : '¿Ya tienes cuenta?'}
                        </Text>
                        <TouchableOpacity onPress={() => gotoView(isLogin ? 'register' : 'login')}>
                            <Text style={styles.switchLink}>
                                {isLogin ? ' Regístrate' : ' Inicia sesión'}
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
    root: {
        flex: 1,
        backgroundColor: '#000000',
    },
    scroll: {
        flexGrow: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 20,
        paddingTop: 60,
        paddingBottom: 32,
    },
    brand: {
        alignItems: 'center',
        marginBottom: 32,
    },
    logoImage: {
        width: 240,
        height: 80,
    },
    card: {
        width: '100%',
        paddingHorizontal: 12,
        paddingTop: 10,
    },
    cardTitle: {
        color: '#FFFFFF',
        fontSize: 32,
        fontWeight: '300',
        marginBottom: 8,
        letterSpacing: 0.5,
    },
    cardSubtitle: {
        color: '#8A8A8A',
        fontSize: 14,
        marginBottom: 32,
        lineHeight: 22,
        fontWeight: '400',
    },
    fieldWrap: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: 'transparent',
        borderBottomWidth: 1,
        borderBottomColor: '#333333',
        paddingHorizontal: 4,
        paddingBottom: 8,
        marginBottom: 28,
        minHeight: 50,
    },
    fieldIcon: {
        marginRight: 10,
    },
    input: {
        flex: 1,
        color: '#FFFFFF',
        fontSize: 16,
        paddingVertical: 8,
        letterSpacing: 0.5,
    },
    eyeButton: {
        paddingLeft: 10,
        paddingVertical: 6,
    },
    errorWrap: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        backgroundColor: 'rgba(239,68,68,0.10)',
        borderRadius: 8,
        padding: 10,
        marginBottom: 12,
    },
    errorText: {
        flex: 1,
        color: '#ef4444',
        fontSize: 13,
        fontWeight: '500',
    },
    forgotLink: {
        alignSelf: 'flex-end',
        marginBottom: 24,
        marginTop: 4,
    },
    forgotText: {
        color: '#A0A0A0',
        fontSize: 13,
        fontWeight: '500',
        letterSpacing: 0.2,
    },
    primaryBtn: {
        backgroundColor: '#F5C518',
        borderRadius: 6,
        minHeight: 56,
        alignItems: 'center',
        justifyContent: 'center',
        marginTop: 8,
        shadowColor: '#F5C518',
        shadowOpacity: 0.15,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 4 },
        elevation: 4,
    },
    primaryBtnDisabled: {
        opacity: 0.6,
    },
    primaryBtnText: {
        color: '#000000',
        fontSize: 16,
        fontWeight: '700',
        letterSpacing: 0.5,
    },
    backLink: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        marginTop: 16,
        gap: 5,
    },
    backLinkText: {
        color: '#6B6B6B',
        fontSize: 13,
        fontWeight: '600',
    },
    switchRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        marginTop: 28,
    },
    switchText: {
        color: '#6B6B6B',
        fontSize: 14,
    },
    switchLink: {
        color: '#F5C518',
        fontSize: 14,
        fontWeight: '700',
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
