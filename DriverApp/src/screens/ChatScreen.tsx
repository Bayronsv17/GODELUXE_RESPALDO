import React, { useCallback, useEffect, useRef, useState } from 'react';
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
    SafeAreaView,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { T } from '../theme/typography';
import { C } from '../theme/colors';
import { useTranslation } from 'react-i18next';
import { client } from '../services/amplifyConfig';
import { messagesByOrderId } from '../graphql/queries';
import { createMessage } from '../graphql/mutations';
import { onCreateMessage } from '../graphql/subscriptions';
import { deriveKey, encryptMessage, decryptMessage } from '../services/chatCryptoService';
import { translateMessage, clearTranslationCache } from '../services/translateService';
import { DriverAccount } from '../types';

interface ChatMessage {
    id: string;
    senderId: string;
    senderRole: string;
    plainText: string;
    createdAt: string;
}

interface Props {
    orderId: string;
    driver: DriverAccount;
    /** Locale del pasajero para traducción (ej: 'en', 'fr'). Opcional. */
    passengerLocale?: string;
    onClose: () => void;
}

export default function ChatScreen({ orderId, driver, passengerLocale, onClose }: Props) {
    const { i18n } = useTranslation();
    const driverLocale = i18n.language ?? 'es';

    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [inputText, setInputText] = useState('');
    const [sending, setSending] = useState(false);
    const [loading, setLoading] = useState(true);
    // Traducciones en memoria: messageId → texto traducido
    const [translatedTexts, setTranslatedTexts] = useState<Record<string, string>>({});
    // El conductor puede activar/desactivar la traducción
    const [translationEnabled, setTranslationEnabled] = useState(
        !!passengerLocale && passengerLocale !== driverLocale,
    );
    const flatListRef = useRef<FlatList>(null);
    const aesKey = useRef(deriveKey(orderId)).current;

    const decryptAndMap = useCallback(
        (raw: any): ChatMessage => ({
            id: raw.id,
            senderId: raw.senderId,
            senderRole: raw.senderRole,
            plainText: decryptMessage(raw.content, raw.iv, aesKey),
            createdAt: raw.createdAt,
        }),
        [aesKey],
    );

    // ── Load message history ──────────────────────────────────────────────
    useEffect(() => {
        const loadHistory = async () => {
            try {
                const { data }: any = await client.graphql({
                    query: messagesByOrderId,
                    variables: { orderId, limit: 100 },
                });
                const items: ChatMessage[] = (data?.messagesByOrderId?.items ?? []).map(decryptAndMap);
                setMessages(items);
            } catch (e) {
                console.warn('ChatScreen: failed to load history', e);
            } finally {
                setLoading(false);
            }
        };
        loadHistory();
    }, [orderId, decryptAndMap]);

    // ── Real-time subscription ────────────────────────────────────────────
    useEffect(() => {
        const sub = (client.graphql({
            query: onCreateMessage,
            variables: {
                filter: { orderId: { eq: orderId } },
            },
        }) as any).subscribe({
            next: ({ data }: any) => {
                const raw = data?.onCreateMessage;
                if (!raw) return;
                const msg = decryptAndMap(raw);
                setMessages(prev => {
                    if (prev.find(m => m.id === msg.id)) return prev;
                    return [...prev, msg];
                });
                // Traducir automáticamente si viene del pasajero y la traducción está activa
                if (translationEnabled && msg.senderRole === 'PASSENGER' && passengerLocale) {
                    translateMessage(msg.plainText, driverLocale, passengerLocale)
                        .then(({ translated, wasTranslated }) => {
                            if (wasTranslated) {
                                setTranslatedTexts(prev => ({ ...prev, [msg.id]: translated }));
                            }
                        })
                        .catch(() => {});
                }
                setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 100);
            },
            error: (err: any) => console.warn('ChatScreen sub error', err),
        });
        return () => sub.unsubscribe();
    }, [orderId, decryptAndMap, translationEnabled, passengerLocale, driverLocale]);

    // Limpiar caché de traducciones al desmontar (fin del viaje)
    useEffect(() => {
        return () => clearTranslationCache();
    }, []);

    // ── Send message ──────────────────────────────────────────────────────
    const handleSend = async () => {
        const text = inputText.trim();
        if (!text || sending) return;
        setInputText('');
        setSending(true);
        try {
            const { ciphertext, iv } = encryptMessage(text, aesKey);
            await client.graphql({
                query: createMessage,
                variables: {
                    input: {
                        orderId,
                        senderId: driver.userId,
                        senderRole: 'DRIVER',
                        content: ciphertext,
                        iv,
                    },
                },
            });
        } catch (e) {
            console.warn('ChatScreen: failed to send', e);
        } finally {
            setSending(false);
        }
    };

    const isMyMessage = (msg: ChatMessage) => msg.senderId === driver.userId;

    const formatTime = (iso: string) => {
        try {
            const d = new Date(iso);
            return `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
        } catch {
            return '';
        }
    };

    const renderMessage = ({ item }: { item: ChatMessage }) => {
        const mine = isMyMessage(item);
        const translatedText = !mine && translationEnabled ? translatedTexts[item.id] : undefined;
        const senderLabel = mine ? 'Tú' : 'Pasajero';
        const timeLabel = formatTime(item.createdAt);
        const a11yLabel = `${senderLabel}: ${item.plainText}${translatedText ? `. Traducción: ${translatedText}` : ''}. ${timeLabel}`;
        return (
            <View
                style={[styles.bubbleRow, mine ? styles.bubbleRowRight : styles.bubbleRowLeft]}
                accessible
                accessibilityRole="text"
                accessibilityLabel={a11yLabel}
            >
                {!mine && (
                    <View
                        style={styles.avatarCircle}
                        accessible={false}
                        importantForAccessibility="no"
                    >
                        <Icon name="person" size={14} color={C.textMuted} />
                    </View>
                )}
                <View
                    style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleTheirs]}
                    accessible={false}
                    importantForAccessibility="no-hide-descendants"
                >
                    <Text style={mine ? styles.bubbleTextMine : styles.bubbleTextTheirs}>
                        {item.plainText}
                    </Text>
                    {/* Texto traducido debajo del original */}
                    {translatedText && (
                        <Text style={styles.translatedText}>
                            🌐 {translatedText}
                        </Text>
                    )}
                    <Text style={styles.bubbleTime}>{formatTime(item.createdAt)}</Text>
                </View>
            </View>
        );
    };

    return (
        <SafeAreaView style={styles.container} accessibilityRole="none">
            {/* ── Header ── */}
            <View style={styles.header} accessibilityRole="header">
                <TouchableOpacity
                    onPress={onClose}
                    style={styles.closeBtn}
                    accessibilityRole="button"
                    accessibilityLabel="Cerrar chat"
                    accessibilityHint="Regresa a la pantalla anterior"
                >
                    <Icon name="chevron-back" size={24} color={C.textPrimary} />
                </TouchableOpacity>
                <View style={styles.headerCenter} accessible accessibilityRole="header">
                    <Text style={styles.headerTitle}>Chat del Viaje</Text>
                    <View
                        style={styles.encryptedBadge}
                        accessible
                        accessibilityLabel="Cifrado extremo a extremo AES-256"
                    >
                        <Icon name="lock-closed" size={10} color={C.success} importantForAccessibility="no" />
                        <Text style={styles.encryptedBadgeText}>Cifrado AES-256</Text>
                    </View>
                </View>
                {/* Botón de traducción — se oculta si es el mismo idioma */}
                <TouchableOpacity
                    style={[styles.translateBtn, translationEnabled && styles.translateBtnActive]}
                    onPress={() => setTranslationEnabled(v => !v)}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    accessibilityRole="button"
                    accessibilityLabel="Traducción automática"
                    accessibilityHint="Activa o desactiva la traducción de mensajes del pasajero"
                    accessibilityState={{ checked: translationEnabled }}
                >
                    <Icon name="language" size={18} color={translationEnabled ? C.textOnGold : C.textPrimary} />
                </TouchableOpacity>
            </View>

            {/* ── Messages ── */}
            {loading ? (
                <View
                    style={styles.loadingWrap}
                    accessible
                    accessibilityLabel="Cargando mensajes"
                    accessibilityRole="progressbar"
                >
                    <ActivityIndicator size="small" color="#1C1C1E" />
                </View>
            ) : (
                <FlatList
                    ref={flatListRef}
                    data={messages}
                    keyExtractor={item => item.id}
                    renderItem={renderMessage}
                    contentContainerStyle={styles.messageList}
                    accessibilityLabel="Lista de mensajes del chat"
                    ListEmptyComponent={
                        <View
                            style={styles.emptyWrap}
                            accessible
                            accessibilityLabel="Sin mensajes aún. Los mensajes están cifrados extremo a extremo y solo tú y el pasajero pueden leerlos."
                        >
                            <View style={styles.emptyIcon} importantForAccessibility="no">
                                <Icon name="chatbubbles-outline" size={36} color={C.textMuted} />
                            </View>
                            <Text style={styles.emptyTitle}>Sin mensajes aún</Text>
                            <Text style={styles.emptySubtitle}>
                                Los mensajes están cifrados extremo a extremo.{'\n'}Solo tú y el pasajero pueden leerlos.
                            </Text>
                        </View>
                    }
                    onContentSizeChange={() => flatListRef.current?.scrollToEnd({ animated: false })}
                />
            )}

            {/* ── Input bar ── */}
            <KeyboardAvoidingView
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                keyboardVerticalOffset={0}
            >
                <View style={styles.inputBar}>
                    <TextInput
                        style={styles.input}
                        value={inputText}
                        onChangeText={setInputText}
                        placeholder="Escribe un mensaje..."
                        placeholderTextColor="#8E8E93"
                        multiline
                        maxLength={500}
                        returnKeyType="send"
                        onSubmitEditing={handleSend}
                        accessibilityLabel="Campo de mensaje"
                        accessibilityHint="Escribe tu mensaje aquí y presiona enviar"
                    />
                    <TouchableOpacity
                        style={[styles.sendBtn, (!inputText.trim() || sending) && styles.sendBtnDisabled]}
                        onPress={handleSend}
                        activeOpacity={0.7}
                        disabled={!inputText.trim() || sending}
                        accessibilityRole="button"
                        accessibilityLabel="Enviar mensaje"
                        accessibilityState={{ disabled: !inputText.trim() || sending }}
                    >
                        {sending ? (
                            <ActivityIndicator
                                size="small"
                                color={C.textOnGold}
                                accessibilityLabel="Enviando mensaje"
                            />
                        ) : (
                            <Icon name="send" size={20} color={(!inputText.trim() || sending) ? C.textMuted : C.textOnGold} importantForAccessibility="no" />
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
        backgroundColor: C.bgSecondary,
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        backgroundColor: C.bgPrimary,
        borderBottomWidth: 1,
        borderBottomColor: C.border,
        paddingTop: 52,
        paddingBottom: 16,
        paddingHorizontal: 16,
    },
    closeBtn: {
        width: 40,
        height: 40,
        borderRadius: 20,
        backgroundColor: C.bgCardLight,
        alignItems: 'center',
        justifyContent: 'center',
    },
    headerCenter: {
        alignItems: 'center',
    },
    headerTitle: {
        color: C.textPrimary,
        ...T.h3,
        marginBottom: 4,
    },
    encryptedBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        backgroundColor: 'rgba(52,199,89,0.1)',
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 8,
    },
    encryptedBadgeText: {
        color: C.success,
        ...T.label,
        fontSize: 10,
        letterSpacing: 0.5,
    },
    loadingWrap: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    messageList: {
        flexGrow: 1,
        paddingHorizontal: 16,
        paddingTop: 20,
        paddingBottom: 16,
        gap: 12,
    },
    emptyWrap: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingTop: 80,
    },
    emptyIcon: {
        width: 72,
        height: 72,
        borderRadius: 36,
        backgroundColor: C.bgCardLight,
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 16,
    },
    emptyTitle: {
        color: C.textPrimary,
        fontSize: 18,
        fontWeight: '700',
        marginBottom: 8,
    },
    emptySubtitle: {
        color: C.textSecond,
        fontSize: 13,
        textAlign: 'center',
        lineHeight: 20,
    },
    bubbleRow: {
        flexDirection: 'row',
        alignItems: 'flex-end',
        gap: 8,
        marginBottom: 4,
    },
    bubbleRowRight: {
        justifyContent: 'flex-end',
    },
    bubbleRowLeft: {
        justifyContent: 'flex-start',
    },
    avatarCircle: {
        width: 28,
        height: 28,
        borderRadius: 14,
        backgroundColor: C.bgCardLight,
        alignItems: 'center',
        justifyContent: 'center',
    },
    bubble: {
        maxWidth: '75%',
        paddingHorizontal: 14,
        paddingVertical: 10,
        borderRadius: 18,
    },
    bubbleMine: {
        backgroundColor: C.gold,
        borderBottomRightRadius: 4,
    },
    bubbleTheirs: {
        backgroundColor: C.bgPrimary,
        borderBottomLeftRadius: 4,
        borderWidth: 1,
        borderColor: C.border,
    },
    bubbleTextMine: {
        color: C.textOnGold,
        fontSize: 15,
        fontWeight: '500',
        lineHeight: 21,
    },
    bubbleTextTheirs: {
        color: C.textPrimary,
        ...T.body,
        lineHeight: 21,
    },
    bubbleTime: {
        color: C.textMuted,
        fontSize: 10,
        fontWeight: '600',
        marginTop: 4,
        textAlign: 'right',
    },
    inputBar: {
        flexDirection: 'row',
        alignItems: 'flex-end',
        gap: 12,
        paddingHorizontal: 16,
        paddingVertical: 12,
        backgroundColor: C.bgPrimary,
        borderTopWidth: 1,
        borderTopColor: C.border,
    },
    input: {
        flex: 1,
        minHeight: 44,
        maxHeight: 120,
        backgroundColor: C.bgCardLight,
        borderRadius: 22,
        paddingHorizontal: 18,
        paddingVertical: 12,
        color: C.textPrimary,
        ...T.body,
    },
    sendBtn: {
        width: 44,
        height: 44,
        borderRadius: 22,
        backgroundColor: C.gold,
        alignItems: 'center',
        justifyContent: 'center',
    },
    sendBtnDisabled: {
        backgroundColor: C.bgCardLight,
        shadowOpacity: 0,
        elevation: 0,
    },
    // ── Traducción ──────────────────────────────────────────────────────────
    translateBtn: {
        width: 40,
        height: 40,
        borderRadius: 20,
        backgroundColor: C.bgCardLight,
        alignItems: 'center',
        justifyContent: 'center',
    },
    translateBtnActive: {
        backgroundColor: C.gold,
    },
    translatedText: {
        color: '#636366',
        fontSize: 12,
        fontStyle: 'italic',
        marginTop: 4,
        lineHeight: 17,
        borderTopWidth: 1,
        borderTopColor: '#E5E5EA',
        paddingTop: 4,
    },
});

