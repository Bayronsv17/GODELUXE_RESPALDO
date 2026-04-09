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
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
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
                        <Icon name="account" size={14} color="#F5C518" />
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
                    <Icon name="arrow-left" size={22} color="#FFFFFF" />
                </TouchableOpacity>
                <View style={styles.headerCenter} accessible accessibilityRole="header">
                    <Text style={styles.headerTitle}>Chat del Viaje</Text>
                    <View
                        style={styles.encryptedBadge}
                        accessible
                        accessibilityLabel="Cifrado extremo a extremo AES-256"
                    >
                        <Icon name="lock" size={10} color="#F5C518" importantForAccessibility="no" />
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
                    <Icon name="translate" size={18} color={translationEnabled ? '#000000' : '#F5C518'} />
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
                    <ActivityIndicator size="small" color="#F5C518" />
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
                                <Icon name="chat-outline" size={36} color="#F5C518" />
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
                        placeholderTextColor="#5A5A5A"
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
                                color="#000000"
                                accessibilityLabel="Enviando mensaje"
                            />
                        ) : (
                            <Icon name="send" size={20} color="#000000" importantForAccessibility="no" />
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
        backgroundColor: '#0A0A0A',
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        backgroundColor: '#111111',
        borderBottomWidth: 1,
        borderBottomColor: '#2A2A2A',
        paddingTop: 16,
        paddingBottom: 14,
        paddingHorizontal: 16,
    },
    closeBtn: {
        width: 40,
        height: 40,
        borderRadius: 20,
        backgroundColor: '#1A1A1A',
        alignItems: 'center',
        justifyContent: 'center',
    },
    headerCenter: {
        alignItems: 'center',
    },
    headerTitle: {
        color: '#FFFFFF',
        fontSize: 17,
        fontWeight: '700',
        marginBottom: 4,
    },
    encryptedBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        backgroundColor: 'rgba(245,197,24,0.1)',
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: 'rgba(245,197,24,0.2)',
    },
    encryptedBadgeText: {
        color: '#F5C518',
        fontSize: 10,
        fontWeight: '700',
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
        backgroundColor: 'rgba(245,197,24,0.1)',
        borderWidth: 1,
        borderColor: 'rgba(245,197,24,0.2)',
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 16,
    },
    emptyTitle: {
        color: '#FFFFFF',
        fontSize: 18,
        fontWeight: '700',
        marginBottom: 8,
    },
    emptySubtitle: {
        color: '#6B6B6B',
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
        backgroundColor: '#1A1A1A',
        borderWidth: 1,
        borderColor: 'rgba(245,197,24,0.3)',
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
        backgroundColor: '#F5C518',
        borderBottomRightRadius: 4,
    },
    bubbleTheirs: {
        backgroundColor: '#1A1A1A',
        borderWidth: 1,
        borderColor: '#2A2A2A',
        borderBottomLeftRadius: 4,
    },
    bubbleTextMine: {
        color: '#000000',
        fontSize: 15,
        fontWeight: '500',
        lineHeight: 21,
    },
    bubbleTextTheirs: {
        color: '#FFFFFF',
        fontSize: 15,
        fontWeight: '400',
        lineHeight: 21,
    },
    bubbleTime: {
        color: 'rgba(0,0,0,0.4)',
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
        borderTopWidth: 1,
        borderTopColor: '#1A1A1A',
        backgroundColor: '#0A0A0A',
    },
    input: {
        flex: 1,
        minHeight: 44,
        maxHeight: 120,
        backgroundColor: '#161616',
        borderRadius: 22,
        paddingHorizontal: 18,
        paddingVertical: 12,
        color: '#FFFFFF',
        fontSize: 15,
        borderWidth: 1,
        borderColor: '#333333',
    },
    sendBtn: {
        width: 44,
        height: 44,
        borderRadius: 22,
        backgroundColor: '#F5C518',
        alignItems: 'center',
        justifyContent: 'center',
        shadowColor: '#F5C518',
        shadowOpacity: 0.3,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 4 },
        elevation: 6,
    },
    sendBtnDisabled: {
        backgroundColor: '#2A2A2A',
        shadowOpacity: 0,
        elevation: 0,
    },
    // ── Traducción ──────────────────────────────────────────────────────────
    translateBtn: {
        width: 40,
        height: 40,
        borderRadius: 20,
        backgroundColor: '#1A1A1A',
        borderWidth: 1,
        borderColor: 'rgba(245,197,24,0.3)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    translateBtnActive: {
        backgroundColor: '#F5C518',
        borderColor: '#F5C518',
    },
    translatedText: {
        color: '#94a3b8',
        fontSize: 12,
        fontStyle: 'italic',
        marginTop: 4,
        lineHeight: 17,
        borderTopWidth: 1,
        borderTopColor: 'rgba(255,255,255,0.08)',
        paddingTop: 4,
    },
});

