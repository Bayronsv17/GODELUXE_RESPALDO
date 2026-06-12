import React, { useRef, useEffect } from 'react';
import {
    View,
    Text,
    StyleSheet,
    TextInput,
    TouchableOpacity,
    FlatList,
    KeyboardAvoidingView,
    Platform,
    ActivityIndicator,
    Animated,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/Ionicons';
import { C } from '../theme/colors';
import { useChatScreen } from '../hooks/useChatScreen';
import { ChatMessage } from '../store/useChatStore';
import { DriverAccount } from '../types';

interface Props {
    orderId: string;
    driver: DriverAccount;
    passengerLocale?: string;
    onClose: () => void;
}

export default function ChatScreen({ orderId, driver, passengerLocale, onClose }: Props) {
    const insets = useSafeAreaInsets();
    const pulseAnim = useRef(new Animated.Value(1)).current;

    const {
        cachedMessages,
        inputText,
        setInputText,
        isSending,
        isLoading,
        translationEnabled,
        setTranslationEnabled,
        translatedTexts,
        handleSend,
        handleRetry,
        flatListRef,
    } = useChatScreen({ orderId, driver, passengerLocale });

    const isMyMessage = (msg: ChatMessage) => msg.senderId === driver.userId;

    const formatTime = (iso: string) => {
        try {
            const d = new Date(iso);
            return `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
        } catch { return ''; }
    };

    const isSupport = orderId.startsWith('support-');

    // Pulse animation for online indicator
    useEffect(() => {
        const loop = Animated.loop(
            Animated.sequence([
                Animated.timing(pulseAnim, { toValue: 1.6, duration: 900, useNativeDriver: false }),
                Animated.timing(pulseAnim, { toValue: 1, duration: 900, useNativeDriver: false }),
            ])
        );
        loop.start();
        return () => loop.stop();
    }, [pulseAnim]);

    const renderMessage = ({ item }: { item: ChatMessage }) => {
        const mine = isMyMessage(item);
        const translatedText = !mine && translationEnabled ? translatedTexts[item.id] : undefined;

        return (
            <View style={[styles.bubbleRow, mine ? styles.bubbleRowRight : styles.bubbleRowLeft]}>
                {!mine && (
                        <View style={styles.avatarCircle}>
                        {isSupport ? (
                            <Icon name="headset-outline" size={15} color="#3A3A3C" />
                        ) : (
                            <Icon name="person" size={14} color={C.textMuted} />
                        )}
                    </View>
                )}
                <View style={[styles.bubbleWrap, mine ? styles.bubbleWrapMine : styles.bubbleWrapTheirs]}>
                    <View style={[
                        styles.bubble,
                        mine
                            ? styles.bubbleMine
                            : (isSupport ? styles.bubbleSupport : styles.bubbleTheirs),
                        item.status === 'FAILED' && styles.bubbleFailed,
                    ]}>
                        <Text style={mine ? styles.bubbleTextMine : styles.bubbleTextTheirs}>
                            {item.plainText}
                        </Text>
                        {translatedText && (
                            <View style={styles.translatedContainer}>
                                <Icon name="language" size={11} color="#6B7280" style={{ marginRight: 3 }} />
                                <Text style={styles.translatedText}>{translatedText}</Text>
                            </View>
                        )}
                        <View style={styles.metaRow}>
                            <Text style={mine ? styles.bubbleTimeMine : styles.bubbleTime}>
                                {formatTime(item.createdAt)}
                            </Text>
                            {mine && (
                                <View style={styles.statusIcon}>
                                    {item.status === 'PENDING' && (
                                        <Icon name="time-outline" size={12} color="rgba(255,255,255,0.6)" />
                                    )}
                                    {(item.status === 'SENT' || !item.status) && (
                                        <Icon name="checkmark-done" size={13} color="rgba(255,255,255,0.85)" />
                                    )}
                                    {item.status === 'FAILED' && (
                                        <Icon name="alert-circle" size={13} color="#FF3B30" />
                                    )}
                                </View>
                            )}
                        </View>
                    </View>
                    {mine && item.status === 'FAILED' && (
                        <TouchableOpacity
                            style={styles.retryBtn}
                            onPress={() => handleRetry(item)}
                            activeOpacity={0.7}
                            accessibilityRole="button"
                            accessibilityLabel="Reintentar envío de mensaje fallido"
                        >
                            <Icon name="refresh-outline" size={12} color="#FF3B30" />
                            <Text style={styles.retryBtnText}>Reintentar</Text>
                        </TouchableOpacity>
                    )}
                </View>
            </View>
        );
    };

    const reversedMessages = React.useMemo(() => {
        return [...cachedMessages].reverse();
    }, [cachedMessages]);

    return (
        <SafeAreaView style={styles.container} edges={['bottom']}>

            {/* ─── Header Premium ─────────────────────────── */}
            <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
                <TouchableOpacity onPress={onClose} style={styles.closeBtn} activeOpacity={0.7}>
                    <Icon name="chevron-back" size={22} color="#1C1C1E" />
                </TouchableOpacity>

                <View style={styles.headerCenter}>
                    {/* Support Avatar */}
                    <View style={styles.headerAvatarWrap}>
                        <View style={styles.headerAvatar}>
                            {isSupport ? (
                                <Icon name="headset" size={20} color="#FFFFFF" />
                            ) : (
                                <Icon name="person" size={20} color="#FFFFFF" />
                            )}
                        </View>
                        {/* Online pulse dot */}
                        <View style={styles.onlineDotWrapper}>
                            <Animated.View style={[styles.onlineDotPulse, { transform: [{ scale: pulseAnim }] }]} />
                            <View style={styles.onlineDot} />
                        </View>
                    </View>

                    <View style={styles.headerTextBlock}>
                        <Text style={styles.headerTitle} numberOfLines={1}>
                            {isSupport ? 'Soporte GO DELUXE' : 'Chat del Viaje'}
                        </Text>
                        <Text style={styles.headerSubtitle}>
                            {isSupport ? '● Soporte 24/7' : '● En línea'}
                        </Text>
                    </View>
                </View>

                {!isSupport ? (
                    <TouchableOpacity
                        style={[styles.actionBtn, translationEnabled && styles.actionBtnActive]}
                        onPress={() => setTranslationEnabled(v => !v)}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        accessibilityRole="button"
                        accessibilityLabel="Traducción automática"
                    >
                        <Icon name="language" size={18} color={translationEnabled ? '#FFFFFF' : '#636366'} />
                    </TouchableOpacity>
                ) : (
                    <View style={{ width: 40 }} />
                )}
            </View>

            {/* ─── Encrypted banner ───────────────────────── */}
            <View style={styles.encryptedBar}>
                <Icon name="lock-closed" size={9} color="#34C759" />
                <Text style={styles.encryptedBarText}>Cifrado AES-256 extremo a extremo</Text>
            </View>

            {/* ─── Messages ───────────────────────────────── */}
            {isLoading ? (
                <View style={styles.loadingWrap}>
                    <ActivityIndicator size="small" color="#1C1C1E" />
                    <Text style={styles.loadingText}>Cargando mensajes...</Text>
                </View>
            ) : (
                <FlatList
                    ref={flatListRef}
                    inverted
                    data={reversedMessages}
                    keyExtractor={item => item.id}
                    renderItem={renderMessage}
                    contentContainerStyle={styles.messageList}
                    showsVerticalScrollIndicator={false}
                    ListEmptyComponent={
                        <View style={[
                            styles.emptyWrap,
                            {
                                transform: Platform.OS === 'android'
                                    ? [{ scaleY: -1 }, { scaleX: -1 }]
                                    : [{ scaleY: -1 }],
                            },
                        ]}>
                            <View style={styles.emptyIconBg}>
                                <Icon name="chatbubbles" size={34} color="#1C1C1E" />
                            </View>
                            <Text style={styles.emptyTitle}>Sin mensajes aún</Text>
                            <Text style={styles.emptySubtitle}>
                                Todos los mensajes están cifrados de extremo a extremo.{'\n'}
                                {isSupport
                                    ? 'Solo tú y el equipo de soporte pueden leerlos.'
                                    : 'Solo tú y el pasajero pueden leerlos.'}
                            </Text>
                        </View>
                    }
                />
            )}

            {/* ─── Input Bar ──────────────────────────────── */}
            <KeyboardAvoidingView
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                keyboardVerticalOffset={0}
            >
                <View style={styles.inputBar}>
                    <View style={styles.inputWrap}>
                        <TextInput
                            style={styles.input}
                            value={inputText}
                            onChangeText={setInputText}
                            placeholder="Escribe un mensaje..."
                            placeholderTextColor="#AEAEB2"
                            multiline
                            maxLength={500}
                            returnKeyType="send"
                            onSubmitEditing={handleSend}
                            blurOnSubmit={false}
                            accessibilityLabel="Campo de mensaje"
                        />
                    </View>
                    <TouchableOpacity
                        style={[styles.sendBtn, (!inputText.trim() || isSending) && styles.sendBtnDisabled]}
                        onPress={handleSend}
                        activeOpacity={0.75}
                        disabled={!inputText.trim() || isSending}
                        accessibilityRole="button"
                        accessibilityLabel="Enviar mensaje"
                    >
                        {isSending ? (
                            <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                            <Icon
                                name="arrow-up"
                                size={20}
                                color={(!inputText.trim() || isSending) ? '#C7C7CC' : '#FFFFFF'}
                            />
                        )}
                    </TouchableOpacity>
                </View>
            </KeyboardAvoidingView>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: '#F7F7F8',
    },

    // ── Header ──────────────────────────────────────
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        backgroundColor: '#FFFFFF',
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: '#E5E5EA',
        paddingBottom: 12,
        paddingHorizontal: 14,
        shadowColor: '#000',
        shadowOpacity: 0.04,
        shadowRadius: 6,
        shadowOffset: { width: 0, height: 2 },
        elevation: 3,
    },
    closeBtn: {
        width: 38, height: 38, borderRadius: 19,
        backgroundColor: '#F3F4F6',
        alignItems: 'center', justifyContent: 'center',
    },
    headerCenter: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 10,
    },
    headerAvatarWrap: {
        position: 'relative',
    },
    headerAvatar: {
        width: 42, height: 42, borderRadius: 21,
        backgroundColor: '#1C1C1E',
        alignItems: 'center', justifyContent: 'center',
        shadowColor: '#000',
        shadowOpacity: 0.15,
        shadowRadius: 6,
        shadowOffset: { width: 0, height: 2 },
        elevation: 3,
    },
    onlineDotWrapper: {
        position: 'absolute',
        bottom: 0, right: 0,
        alignItems: 'center', justifyContent: 'center',
    },
    onlineDot: {
        width: 11, height: 11, borderRadius: 6,
        backgroundColor: '#34C759',
        borderWidth: 2, borderColor: '#FFFFFF',
        position: 'absolute',
    },
    onlineDotPulse: {
        width: 11, height: 11, borderRadius: 6,
        backgroundColor: 'rgba(52,199,89,0.35)',
    },
    headerTextBlock: {
        alignItems: 'flex-start',
    },
    headerTitle: {
        fontSize: 15,
        fontWeight: '700',
        color: '#1C1C1E',
        letterSpacing: -0.2,
    },
    headerSubtitle: {
        fontSize: 11,
        fontWeight: '600',
        color: '#34C759',
        marginTop: 1,
    },
    actionBtn: {
        width: 38, height: 38, borderRadius: 19,
        backgroundColor: '#F3F4F6',
        alignItems: 'center', justifyContent: 'center',
    },
    actionBtnActive: {
        backgroundColor: '#1C1C1E',
    },

    // ── Encrypted banner ────────────────────────────
    encryptedBar: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 5,
        backgroundColor: '#F0FDF4',
        paddingVertical: 6,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: '#D1FAE5',
    },
    encryptedBarText: {
        color: '#6B7280',
        fontSize: 10,
        fontWeight: '600',
        letterSpacing: 0.3,
    },

    // ── Loading ─────────────────────────────────────
    loadingWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
    loadingText: { color: '#636366', fontSize: 13 },

    // ── Messages ────────────────────────────────────
    messageList: {
        flexGrow: 1,
        paddingHorizontal: 14,
        paddingTop: 18,
        paddingBottom: 12,
        gap: 6,
    },

    // ── Bubbles ─────────────────────────────────────
    bubbleRow: {
        flexDirection: 'row',
        alignItems: 'flex-end',
        gap: 7,
        marginBottom: 2,
    },
    bubbleRowRight: { justifyContent: 'flex-end' },
    bubbleRowLeft: { justifyContent: 'flex-start' },

    avatarCircle: {
        width: 30, height: 30, borderRadius: 15,
        backgroundColor: '#EBEBEF',
        alignItems: 'center', justifyContent: 'center',
        overflow: 'hidden',
    },

    bubbleWrap: { maxWidth: '78%' },
    bubbleWrapMine: { alignItems: 'flex-end' },
    bubbleWrapTheirs: { alignItems: 'flex-start' },

    bubble: {
        paddingHorizontal: 14,
        paddingTop: 10,
        paddingBottom: 8,
        borderRadius: 20,
        width: '100%',
    },
    bubbleMine: {
        backgroundColor: '#1C1C1E',
        borderBottomRightRadius: 5,
        shadowColor: '#000',
        shadowOpacity: 0.1,
        shadowRadius: 5,
        shadowOffset: { width: 0, height: 2 },
        elevation: 2,
    },
    bubbleTheirs: {
        backgroundColor: '#FFFFFF',
        borderBottomLeftRadius: 5,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: '#E5E5EA',
        shadowColor: '#000',
        shadowOpacity: 0.05,
        shadowRadius: 4,
        shadowOffset: { width: 0, height: 1 },
        elevation: 1,
    },
    bubbleSupport: {
        backgroundColor: '#FFFFFF',
        borderBottomLeftRadius: 5,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: '#E5E5EA',
        shadowColor: '#000',
        shadowOpacity: 0.05,
        shadowRadius: 4,
        shadowOffset: { width: 0, height: 1 },
        elevation: 1,
    },
    bubbleFailed: {
        borderWidth: 1,
        borderColor: 'rgba(255,59,48,0.4)',
        backgroundColor: 'rgba(255,59,48,0.06)',
    },

    bubbleTextMine: {
        color: '#FFFFFF',
        fontSize: 15,
        fontWeight: '400',
        lineHeight: 21,
    },
    bubbleTextTheirs: {
        color: '#1C1C1E',
        fontSize: 15,
        lineHeight: 21,
    },

    metaRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'flex-end',
        gap: 4,
        marginTop: 5,
    },
    bubbleTime: {
        color: '#AEAEB2',
        fontSize: 10,
        fontWeight: '600',
    },
    bubbleTimeMine: {
        color: 'rgba(255,255,255,0.5)',
        fontSize: 10,
        fontWeight: '600',
    },
    statusIcon: { alignItems: 'center', justifyContent: 'center' },

    retryBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        marginTop: 5,
        paddingHorizontal: 2,
    },
    retryBtnText: { color: '#FF3B30', fontSize: 11, fontWeight: '600' },

    translatedContainer: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        marginTop: 6,
        paddingTop: 6,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: 'rgba(0,0,0,0.08)',
    },
    translatedText: {
        color: '#6B7280',
        fontSize: 13,
        fontStyle: 'italic',
        flex: 1,
        lineHeight: 18,
    },

    // ── Empty state ─────────────────────────────────
    emptyWrap: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingTop: 80,
        paddingHorizontal: 32,
    },
    emptyIconBg: {
        width: 80, height: 80, borderRadius: 40,
        backgroundColor: '#EDEDED',
        alignItems: 'center', justifyContent: 'center',
        marginBottom: 20,
        shadowColor: '#000',
        shadowOpacity: 0.06,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 3 },
        elevation: 2,
    },
    emptyTitle: {
        color: '#1C1C1E',
        fontSize: 18,
        fontWeight: '700',
        marginBottom: 8,
        letterSpacing: -0.3,
    },
    emptySubtitle: {
        color: '#8E8E93',
        fontSize: 13,
        textAlign: 'center',
        lineHeight: 20,
    },

    // ── Input bar ───────────────────────────────────
    inputBar: {
        flexDirection: 'row',
        alignItems: 'flex-end',
        gap: 10,
        paddingHorizontal: 14,
        paddingVertical: 10,
        paddingBottom: 14,
        backgroundColor: '#FFFFFF',
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: '#E5E5EA',
        shadowColor: '#000',
        shadowOpacity: 0.05,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: -2 },
        elevation: 5,
    },
    inputWrap: {
        flex: 1,
        minHeight: 44,
        maxHeight: 120,
        backgroundColor: '#F3F4F6',
        borderRadius: 22,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: '#E5E5EA',
        justifyContent: 'center',
    },
    input: {
        minHeight: 44,
        maxHeight: 120,
        paddingHorizontal: 16,
        paddingVertical: 11,
        color: '#1C1C1E',
        fontSize: 15,
        lineHeight: 20,
    },
    sendBtn: {
        width: 44, height: 44, borderRadius: 22,
        backgroundColor: '#1C1C1E',
        alignItems: 'center', justifyContent: 'center',
        shadowColor: '#000',
        shadowOpacity: 0.15,
        shadowRadius: 6,
        shadowOffset: { width: 0, height: 3 },
        elevation: 4,
    },
    sendBtnDisabled: {
        backgroundColor: '#F3F4F6',
        shadowOpacity: 0,
        elevation: 0,
    },
});
