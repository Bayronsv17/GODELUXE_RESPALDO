/**
 * AuthSessionScreen — Login / Registro / Recuperar contraseña
 * Adaptado a la UI estilo DiDi (Limpia, blanca, un paso a la vez)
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
import Icon from 'react-native-vector-icons/Ionicons';
import {
    signInWithEmail,
    registerWithEmail,
    sendPasswordRecoveryCode,
    confirmPasswordRecovery,
    confirmRegistration,
    resendVerificationCode,
} from '../services/authService';

import { useAuthStore } from '../store/useAuthStore';
import { C } from '../theme/colors';
import { T } from '../theme/typography';

type AuthView = 
  | 'login'               // Login tradicional: Email + Contraseña
  | 'register_email'      // Paso 1 Registro: Correo
  | 'register_password'   // Paso 2 Registro: Contraseña
  | 'register_confirm'    // Paso 3 Registro: Código OTP
  | 'forgot' 
  | 'forgot_confirm';

export default function AuthSessionScreen() {
    const { setAuthUser } = useAuthStore();
    const [view, setView] = useState<AuthView>('login');

    const translateAuthError = (err: any): string => {
        if (!err) return 'Ha ocurrido un error inesperado.';
        
        let message = '';
        let name = '';
        
        if (typeof err === 'string') {
            message = err;
        } else {
            message = err.message || err.messageText || String(err);
            name = err.name || err.code || err.__type || '';
        }

        const lowerMessage = message.toLowerCase();
        const lowerName = name.toLowerCase();

        if (
            lowerName.includes('usernameexists') || 
            lowerName.includes('useralreadyexists') ||
            lowerMessage.includes('already exists') || 
            lowerMessage.includes('alreadyexists') || 
            lowerMessage.includes('ya existe') || 
            lowerMessage.includes('registrado')
        ) {
            return 'Este correo electrónico ya está registrado. Por favor, intenta iniciar sesión o recuperar tu contraseña.';
        }
        if (
            lowerName.includes('invalidpassword') || 
            (lowerMessage.includes('password') && lowerMessage.includes('validation')) ||
            (lowerMessage.includes('contraseña') && lowerMessage.includes('mínimo'))
        ) {
            return 'La contraseña debe tener al menos 8 caracteres.';
        }
        if (
            lowerName.includes('invalidparameter') || 
            (lowerMessage.includes('validation') && lowerMessage.includes('email')) ||
            (lowerMessage.includes('correo') && lowerMessage.includes('formato'))
        ) {
            return 'El formato del correo electrónico ingresado no es válido.';
        }
        if (
            lowerName.includes('codemismatch') || 
            lowerMessage.includes('mismatch') || 
            lowerMessage.includes('incorrect') || 
            lowerMessage.includes('inválido') || 
            lowerMessage.includes('código incorrecto')
        ) {
            return 'El código de verificación es incorrecto. Por favor, verifícalo.';
        }
        if (
            lowerName.includes('expiredcode') || 
            lowerMessage.includes('expired') || 
            lowerMessage.includes('expirado')
        ) {
            return 'El código ha expirado. Por favor, solicita uno nuevo.';
        }
        if (
            lowerName.includes('limitexceeded') || 
            lowerMessage.includes('limit exceeded') || 
            lowerMessage.includes('excedido')
        ) {
            return 'Se ha excedido el límite de intentos. Por favor, intenta de nuevo más tarde.';
        }
        if (
            lowerName.includes('notauthorized') || 
            lowerMessage.includes('incorrect username or password') || 
            lowerMessage.includes('incorrectas')
        ) {
            return 'Correo o contraseña incorrectos. Verifica tus credenciales.';
        }
        if (
            lowerName.includes('usernotfound') || 
            lowerMessage.includes('user does not exist') || 
            lowerMessage.includes('no se encontró')
        ) {
            return 'No existe una cuenta registrada con este correo electrónico.';
        }
        if (
            lowerName.includes('usernotconfirmed') || 
            lowerMessage.includes('not confirmed') || 
            lowerMessage.includes('no verificado')
        ) {
            return 'Tu cuenta aún no ha sido verificada. Te hemos enviado un código de confirmación.';
        }

        return message;
    };

    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [recoveryCode, setRecoveryCode] = useState('');
    const [newPassword, setNewPassword] = useState('');
    const [showPass, setShowPass] = useState(false);
    
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [alertConfig, setAlertConfig] = useState<{ title?: string; message: string; confirmText?: string; onConfirm?: () => void } | null>(null);

    const shakeAnim = useRef(new Animated.Value(0)).current;

    const shake = () => {
        Animated.sequence([
            Animated.timing(shakeAnim, { toValue: 8, duration: 60, useNativeDriver: false }),
            Animated.timing(shakeAnim, { toValue: -8, duration: 60, useNativeDriver: false }),
            Animated.timing(shakeAnim, { toValue: 6, duration: 60, useNativeDriver: false }),
            Animated.timing(shakeAnim, { toValue: -4, duration: 60, useNativeDriver: false }),
            Animated.timing(shakeAnim, { toValue: 0, duration: 50, useNativeDriver: false }),
        ]).start();
    };

    const showError = (msg: string) => {
        setError(translateAuthError(msg));
        shake();
    };

    const renderErrorBanner = () => {
        if (!error) return null;
        return (
            <View style={styles.errorBanner}>
                <Icon name="alert-circle-outline" size={20} color={C.error} style={styles.errorIcon} />
                <Text style={styles.errorBannerText}>{error}</Text>
            </View>
        );
    };

    const clearForm = () => {
        setError('');
        setPassword('');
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

    // ─── REGISTER WIZARD ───────────────────────────────────────────────────────
    const advanceToPassword = () => {
        const trimEmail = email.trim();
        if (!trimEmail || !trimEmail.includes('@')) {
            showError('Por favor ingresa un correo electrónico válido.');
            return;
        }
        setError('');
        setView('register_password');
    };

    const handleRegister = async () => {
        const trimEmail = email.trim();
        if (password.length < 8) return showError('La contraseña debe tener al menos 8 caracteres.');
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

    const handleConfirmRegistration = async () => {
        const trimEmail = email.trim();
        if (!recoveryCode.trim() || recoveryCode.length < 6) return showError('Ingresa los 6 dígitos.');
        setLoading(true);
        setError('');
        try {
            await confirmRegistration(trimEmail, recoveryCode);
            const user = await signInWithEmail(trimEmail, password);
            setAuthUser(user);
            setAlertConfig({
                title: 'Cuenta verificada',
                message: 'Tu cuenta ha sido confirmada con éxito. Sigamos con el registro.',
                confirmText: 'Aceptar'
            });
        } catch (e: any) {
            showError(e.message ?? 'Código inválido o expirado. Verifica otra vez.');
        } finally {
            setLoading(false);
        }
    };

    const handleResendCode = async () => {
        const trimEmail = email.trim();
        if (!trimEmail) return showError('No hay un correo electrónico válido.');
        setLoading(true);
        setError('');
        try {
            await resendVerificationCode(trimEmail);
            setAlertConfig({
                title: 'Código reenviado',
                message: 'Hemos enviado un nuevo código de verificación a tu correo.',
                confirmText: 'Entendido'
            });
        } catch (e: any) {
            showError(e.message ?? 'Error al reenviar el código. Intenta de nuevo.');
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

    // ─── UI HELPERS ────────────────────────────────────────────────────────────
    const canGoBack = view !== 'login' && view !== 'register_email';

    const handleGoBack = () => {
        if (view === 'register_password') setView('register_email');
        else if (view === 'register_confirm') setView('register_password');
        else if (view === 'forgot_confirm') setView('forgot');
        else if (view === 'forgot') setView('login');
    };

    // Solo mostramos logo en Login o Forgot, en registro lo hacemos minimalista
    const showHeaderLogo = view === 'login' || view === 'forgot';

    return (
        <KeyboardAvoidingView
            style={styles.root}
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
            {/* BACK BUTTON ROW */}
            <View style={styles.topNav}>
                {canGoBack ? (
                    <TouchableOpacity onPress={handleGoBack} style={styles.backButton}>
                        <Icon name="chevron-back" size={28} color={C.textPrimary} />
                    </TouchableOpacity>
                ) : (
                    <View style={styles.backButtonPlaceholder} />
                )}
                {view === 'register_email' && (
                     <TouchableOpacity onPress={() => setView('login')}>
                         <Text style={styles.tertiaryText}>Inicia Sesión</Text>
                     </TouchableOpacity>
                )}
            </View>

            <ScrollView 
                contentContainerStyle={styles.scrollContent}
                keyboardShouldPersistTaps="handled"
            >
                {showHeaderLogo && (
                    <View style={styles.brandContainer}>
                        <Image
                            source={require('../assets/images/logo.png')}
                            style={styles.logoImage}
                            resizeMode="contain"
                        />
                    </View>
                )}

                <Animated.View style={[styles.mainCard, { transform: [{ translateX: shakeAnim }] }]}>
                    
                    {/* -- LOGIN -- */}
                    {view === 'login' && (
                        <>
                            <Text style={styles.title}>Bienvenido de nuevo</Text>
                            
                            <TextInput
                                style={styles.cleanInput}
                                placeholder="Correo electrónico"
                                placeholderTextColor={C.textMuted}
                                value={email}
                                onChangeText={setEmail}
                                keyboardType="email-address"
                                autoCapitalize="none"
                            />
                            <View style={styles.cleanDivider} />

                            <View style={styles.passwordRow}>
                                <TextInput
                                    style={[styles.cleanInput, { flex: 1, borderBottomWidth: 0, marginBottom: 0 }]}
                                    placeholder="Contraseña"
                                    placeholderTextColor={C.textMuted}
                                    value={password}
                                    onChangeText={setPassword}
                                    secureTextEntry={!showPass}
                                />
                                <TouchableOpacity onPress={() => setShowPass(!showPass)} style={styles.eyeIcon}>
                                    <Icon name={showPass ? 'eye-off-outline' : 'eye-outline'} size={22} color={C.textPrimary} />
                                </TouchableOpacity>
                            </View>
                            <View style={styles.cleanDivider} />

                            <TouchableOpacity onPress={() => gotoView('forgot')} style={{ alignSelf: 'flex-start', marginTop: 16 }}>
                                <Text style={styles.linkText}>¿Olvidaste tu contraseña?</Text>
                            </TouchableOpacity>

                            <View style={styles.spacer} />

                            {renderErrorBanner()}

                            <TouchableOpacity 
                                style={[styles.primaryButton, loading && styles.disabledButton]}
                                onPress={handleLogin}
                                disabled={loading}
                            >
                                {loading ? <ActivityIndicator color="#FFF" /> : <Text style={styles.primaryButtonText}>Iniciar sesión</Text>}
                            </TouchableOpacity>

                            <TouchableOpacity onPress={() => setView('register_email')} style={styles.footerRow}>
                                <Text style={styles.linkTextDark}>Crear una cuenta nueva</Text>
                            </TouchableOpacity>
                        </>
                    )}

                    {/* -- REGISTER WIZARD: EMAIL -- */}
                    {view === 'register_email' && (
                        <>
                            <Text style={styles.wizardTitle}>Ingresa tu Correo</Text>
                            
                            <TextInput
                                style={styles.wizardLargeInput}
                                placeholder="tu@correo.com"
                                placeholderTextColor={C.textMuted}
                                value={email}
                                onChangeText={setEmail}
                                keyboardType="email-address"
                                autoCapitalize="none"
                                autoFocus={Platform.OS === 'ios'}
                            />
                            <View style={styles.cleanDivider} />

                            <View style={styles.spacer} />
                            {renderErrorBanner()}

                            <TouchableOpacity 
                                style={[styles.primaryButton, (!email || loading) && styles.disabledButton]}
                                onPress={advanceToPassword}
                                disabled={!email || loading}
                            >
                                <Text style={styles.primaryButtonText}>Siguiente</Text>
                            </TouchableOpacity>
                        </>
                    )}

                    {/* -- REGISTER WIZARD: PASSWORD -- */}
                    {view === 'register_password' && (
                        <>
                            <Text style={styles.wizardTitle}>Crea tu Contraseña</Text>
                            
                            <View style={styles.passwordRow}>
                                <TextInput
                                    style={[styles.wizardLargeInput, { flex: 1, borderBottomWidth: 0, marginBottom: 0 }]}
                                    placeholder="Contraseña"
                                    placeholderTextColor={C.textMuted}
                                    value={password}
                                    onChangeText={setPassword}
                                    secureTextEntry={!showPass}
                                    autoFocus
                                />
                                <TouchableOpacity onPress={() => setShowPass(!showPass)} style={styles.eyeIcon}>
                                    <Icon name={showPass ? 'eye-off-outline' : 'eye-outline'} size={24} color={C.textPrimary} />
                                </TouchableOpacity>
                            </View>
                            <View style={styles.cleanDivider} />

                            <Text style={styles.helperText}>Debe contener al menos 8 caracteres.</Text>

                            <View style={styles.spacer} />
                            {renderErrorBanner()}

                            <TouchableOpacity 
                                style={[styles.primaryButton, (!password || loading) && styles.disabledButton]}
                                onPress={handleRegister}
                                disabled={!password || loading}
                            >
                                {loading ? <ActivityIndicator color="#FFF" /> : <Text style={styles.primaryButtonText}>Siguiente</Text>}
                            </TouchableOpacity>
                        </>
                    )}

                    {/* -- REGISTER WIZARD: VERIFICATION CODE -- */}
                    {view === 'register_confirm' && (
                        <>
                            <Text style={styles.wizardTitle}>Ingresa el Código</Text>
                            <Text style={styles.wizardSubtitle}>Código de verificación enviado a {email.trim()}</Text>
                            
                            <View style={styles.otpContainer}>
                                <TextInput
                                    style={styles.otpInput}
                                    placeholder="0 0 0 0 0 0"
                                    placeholderTextColor={C.textMuted}
                                    value={recoveryCode}
                                    onChangeText={setRecoveryCode}
                                    keyboardType="number-pad"
                                    maxLength={6}
                                    autoFocus
                                />
                            </View>

                            <View style={styles.spacer} />
                            {renderErrorBanner()}

                            <TouchableOpacity 
                                style={[styles.primaryButton, (recoveryCode.length < 6 || loading) && styles.disabledButton]}
                                onPress={handleConfirmRegistration}
                                disabled={recoveryCode.length < 6 || loading}
                            >
                                {loading ? <ActivityIndicator color="#FFF" /> : <Text style={styles.primaryButtonText}>Verificar y continuar</Text>}
                            </TouchableOpacity>

                            <TouchableOpacity
                                onPress={handleResendCode}
                                style={styles.footerRow}
                                disabled={loading}
                            >
                                <Text style={styles.linkTextDark}>¿No recibiste el código? Reenviar</Text>
                            </TouchableOpacity>
                        </>
                    )}

                    {/* -- FORGOT PASSWORD -- */}
                    {view === 'forgot' && (
                        <>
                            <Text style={styles.wizardTitle}>Recuperar cuenta</Text>
                            
                            <TextInput
                                style={styles.cleanInput}
                                placeholder="Correo electrónico"
                                placeholderTextColor={C.textMuted}
                                value={email}
                                onChangeText={setEmail}
                            />
                            <View style={styles.cleanDivider} />

                            <View style={styles.spacer} />
                            {renderErrorBanner()}

                            <TouchableOpacity 
                                style={[styles.primaryButton, loading && styles.disabledButton]}
                                onPress={handleSendCode}
                                disabled={loading}
                            >
                                {loading ? <ActivityIndicator color="#FFF" /> : <Text style={styles.primaryButtonText}>Enviar código</Text>}
                            </TouchableOpacity>
                        </>
                    )}

                    {view === 'forgot_confirm' && (
                        <>
                            <Text style={styles.wizardTitle}>Ingresa el Código</Text>
                            <TextInput
                                style={styles.cleanInput}
                                placeholder="Código"
                                placeholderTextColor={C.textMuted}
                                value={recoveryCode}
                                onChangeText={setRecoveryCode}
                                keyboardType="number-pad"
                            />
                            <View style={styles.cleanDivider} />

                            <TextInput
                                style={styles.cleanInput}
                                placeholder="Nueva Contraseña"
                                placeholderTextColor={C.textMuted}
                                value={newPassword}
                                onChangeText={setNewPassword}
                                secureTextEntry={!showPass}
                            />
                            <View style={styles.cleanDivider} />

                            <View style={styles.spacer} />
                            {renderErrorBanner()}

                            <TouchableOpacity 
                                style={[styles.primaryButton, loading && styles.disabledButton]}
                                onPress={handleConfirmReset}
                                disabled={loading}
                            >
                                {loading ? <ActivityIndicator color="#FFF" /> : <Text style={styles.primaryButtonText}>Cambiar contraseña</Text>}
                            </TouchableOpacity>
                        </>
                    )}

                </Animated.View>
            </ScrollView>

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
                            <Text style={styles.modalBtnText}>{alertConfig?.confirmText || 'Aceptar'}</Text>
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
        backgroundColor: C.bgPrimary,
    },
    topNav: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingTop: Platform.OS === 'ios' ? 50 : 20,
        paddingHorizontal: 20,
        height: 80,
    },
    backButton: {
        padding: 4,
        marginLeft: -4,
    },
    backButtonPlaceholder: {
        width: 36,
        height: 36,
    },
    tertiaryText: {
        color: C.textPrimary,
        fontWeight: 'bold',
        fontSize: 16,
    },
    scrollContent: {
        paddingHorizontal: 24,
        paddingTop: 10,
        paddingBottom: 40,
        flexGrow: 1,
    },
    brandContainer: {
        alignItems: 'center',
        marginBottom: 40,
        marginTop: 20,
    },
    logoImage: {
        width: 220,
        height: 60,
    },
    mainCard: {
        flex: 1,
    },
    title: {
        color: C.textPrimary,
        ...T.h2,
        marginBottom: 30,
        textAlign: 'center',
    },
    wizardTitle: {
        color: C.textPrimary,
        ...T.h1,
        fontSize: 32,
        marginBottom: 10,
        fontWeight: '800',
    },
    wizardSubtitle: {
        color: C.textSecond,
        ...T.body,
        marginBottom: 30,
    },
    cleanInput: {
        color: C.textPrimary,
        fontSize: 16,
        paddingVertical: 12,
        marginBottom: 6,
    },
    wizardLargeInput: {
        color: C.textPrimary,
        fontSize: 26,
        paddingVertical: 12,
        marginBottom: 6,
        letterSpacing: 1.5,
    },
    cleanDivider: {
        height: 1,
        backgroundColor: C.gold, // Acento para el borde inferior
        marginBottom: 20,
    },
    passwordRow: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    eyeIcon: {
        padding: 10,
        marginRight: -10,
    },
    helperText: {
        color: C.textMuted,
        fontSize: 13,
    },
    linkText: {
        color: C.textMuted,
        fontSize: 14,
    },
    linkTextDark: {
        color: C.textPrimary,
        fontSize: 15,
        fontWeight: '600',
        textDecorationLine: 'underline',
    },
    errorText: {
        color: C.error,
        fontSize: 14,
        marginBottom: 16,
        textAlign: 'center',
    },
    errorBanner: {
        flexDirection: 'row',
        backgroundColor: '#1C1C1E', // Dark charcoal premium background
        borderRadius: 14,
        padding: 16,
        alignItems: 'center',
        marginBottom: 16,
        marginTop: 8,
        // Premium drop shadow
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.22,
        shadowRadius: 16,
        elevation: 6,
        borderWidth: 1,
        borderColor: '#2C2C2E',
    },
    errorIcon: {
        marginRight: 12,
    },
    errorBannerText: {
        color: '#FFFFFF', // Premium white text
        fontSize: 14,
        fontWeight: '600',
        lineHeight: 20,
        flex: 1,
    },
    spacer: {
        flex: 1,
        minHeight: 40,
    },
    primaryButton: {
        backgroundColor: C.gold, // Botón principal (Action Color similar a DiDi)
        borderRadius: 12,
        height: 56,
        alignItems: 'center',
        justifyContent: 'center',
        shadowColor: C.goldGlow,
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.2,
        shadowRadius: 8,
        elevation: 3,
    },
    disabledButton: {
        backgroundColor: '#E5E5EA',
        shadowOpacity: 0,
        elevation: 0,
    },
    primaryButtonText: {
        color: '#FFFFFF',
        fontSize: 18,
        fontWeight: '700',
    },
    footerRow: {
        marginTop: 40,
        alignItems: 'center',
    },
    otpContainer: {
        alignItems: 'center',
        marginTop: 20,
    },
    otpInput: {
        fontSize: 36,
        letterSpacing: 20,
        fontWeight: '300',
        color: C.textPrimary,
        textAlign: 'center',
        width: '100%',
        borderBottomWidth: 1,
        borderBottomColor: C.gold,
        paddingVertical: 10,
    },
    // Modal
    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.5)',
        justifyContent: 'center',
        alignItems: 'center',
        padding: 24,
    },
    modalCard: {
        width: '100%',
        backgroundColor: C.bgPrimary,
        borderRadius: 20,
        padding: 24,
        alignItems: 'center',
    },
    modalTitle: {
        color: C.textPrimary,
        ...T.h3,
        marginBottom: 12,
        textAlign: 'center',
    },
    modalMessage: {
        color: C.textSecond,
        ...T.body,
        textAlign: 'center',
        marginBottom: 24,
    },
    modalBtn: {
        backgroundColor: C.gold,
        borderRadius: 12,
        paddingVertical: 14,
        width: '100%',
        alignItems: 'center',
    },
    modalBtnText: {
        color: C.textOnGold,
        fontWeight: '700',
        fontSize: 16,
    },
});
