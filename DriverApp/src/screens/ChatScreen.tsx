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
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/Ionicons';
import { T } from '../theme/typography';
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
    const connColor = C.success;
    const connLabel = isSupport ? 'Soporte 24/7' : 'En línea';

    const renderMessage = ({ item }: { item: ChatMessage }) => {
        const mine = isMyMessage(item);
        const translatedText = !mine && translationEnabled ? translatedTexts[item.id] : undefined;
        
        return (
            <View style={[styles.bubbleRow, mine ? styles.bubbleRowRight : styles.bubbleRowLeft]}>
                {!mine && (
                    <View style={[styles.avatarCircle, isSupport && { backgroundColor: '#eff6ff' }]}>
                        <Icon 
                            name={isSupport ? "headset" : "person"} 
                            size={14} 
                            color={isSupport ? "#3b82f6" : C.textMuted} 
                        />
                    </View>
                )}
                <View style={[styles.bubbleWrap, mine ? styles.bubbleWrapMine : styles.bubbleWrapTheirs]}>
                    <View style={[
                        styles.bubble, 
                        mine 
                            ? styles.bubbleMine 
                            : (isSupport ? styles.bubbleSupport : styles.bubbleTheirs), 
                        item.status === 'FAILED' && styles.bubbleFailed
                    ]}>
                        <Text style={mine ? styles.bubbleTextMine : styles.bubbleTextTheirs}>
                            {item.plainText}
                        </Text>
                        {translatedText && (
                            <Text style={styles.translatedText}>🌐 {translatedText}</Text>
                        )}
                        <View style={styles.metaRow}>
                            <Text style={mine ? styles.bubbleTimeMine : styles.bubbleTime}>{formatTime(item.createdAt)}</Text>
                            {mine && (
                                <View style={styles.statusIcon}>
                                    {item.status === 'PENDING' && (
                                        <Icon name="time-outline" size={12} color="rgba(255,255,255,0.7)" />
                                    )}
                                    {(item.status === 'SENT' || !item.status) && (
                                        <Icon name="checkmark-done" size={14} color="#FFFFFF" />
                                    )}
                                    {item.status === 'FAILED' && (
                                        <Icon name="alert-circle" size={14} color="#FF3B30" />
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
                            <Icon name="refresh-outline" size={14} color="#FF3B30" />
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
            <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
                <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
                    <Icon name="chevron-back" size={24} color={C.textPrimary} />
                </TouchableOpacity>

                <View style={styles.headerCenter}>
                    <Text style={styles.headerTitle}>
                        {isSupport ? 'Soporte GO DELUXE' : 'Chat del Viaje'}
                    </Text>
                    <View style={styles.statusRow}>
                        <View style={[styles.statusDot, { backgroundColor: connColor }]} />
                        <Text style={[styles.statusText, { color: connColor }]}>{connLabel}</Text>
                    </View>
                </View>

                {!isSupport ? (
                    <TouchableOpacity
                        style={[styles.translateBtn, translationEnabled && styles.translateBtnActive]}
                        onPress={() => setTranslationEnabled(v => !v)}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        accessibilityRole="button"
                        accessibilityLabel="Traducción automática"
                    >
                        <Icon name="language" size={18} color={translationEnabled ? C.textOnGold : C.textPrimary} />
                    </TouchableOpacity>
                ) : (
                    <View style={{ width: 40 }} />
                )}
            </View>

            <View style={styles.encryptedBar}>
                <Icon name="lock-closed" size={10} color={C.success} />
                <Text style={styles.encryptedBarText}>Cifrado AES-256 extremo a extremo</Text>
            </View>

            {isLoading ? (
                <View style={styles.loadingWrap}>
                    <ActivityIndicator size="small" color={C.textPrimary} />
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
                    ListEmptyComponent={
                        <View style={[
                            styles.emptyWrap, 
                            { 
                                transform: Platform.OS === 'android' 
                                    ? [{ scaleY: -1 }, { scaleX: -1 }] 
                                    : [{ scaleY: -1 }] 
                            }
                        ]}>
                            <View style={styles.emptyIcon}>
                                <Icon name="chatbubbles-outline" size={36} color={C.textMuted} />
                            </View>
                            <Text style={styles.emptyTitle}>Sin mensajes aún</Text>
                            <Text style={styles.emptySubtitle}>
                                Los mensajes están cifrados extremo a extremo.{"\n"}
                                {isSupport
                                    ? "Solo tú y el equipo de soporte pueden leerlos."
                                    : "Solo tú y el pasajero pueden leerlos."}
                            </Text>
                        </View>
                    }
                />
            )}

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
                        blurOnSubmit={false}
                        accessibilityLabel="Campo de mensaje"
                    />
                    <TouchableOpacity
                        style={[styles.sendBtn, (!inputText.trim() || isSending) && styles.sendBtnDisabled]}
                        onPress={handleSend}
                        activeOpacity={0.7}
                        disabled={!inputText.trim() || isSending}
                        accessibilityRole="button"
                        accessibilityLabel="Enviar mensaje"
                    >
                        {isSending ? (
                            <ActivityIndicator size="small" color={C.textOnGold} />
                        ) : (
                            <Icon
                                name="send"
                                size={20}
                                color={(!inputText.trim() || isSending) ? C.textMuted : C.textOnGold}
                            />
                        )}
                    </TouchableOpacity>
                </View>
            </KeyboardAvoidingView>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: '#F2F2F7' },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        backgroundColor: '#FFFFFF',
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: '#E5E5EA',
        paddingBottom: 12,
        paddingHorizontal: 16,
    },
    closeBtn: {
        width: 40, height: 40, borderRadius: 20,
        backgroundColor: C.bgCardLight,
        alignItems: 'center', justifyContent: 'center',
    },
    headerCenter: { alignItems: 'center', flex: 1 },
    headerTitle: { color: C.textPrimary, ...T.h3, marginBottom: 4 },
    statusRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    statusDot: { width: 7, height: 7, borderRadius: 4 },
    statusText: { fontSize: 11, fontWeight: '600' },
    encryptedBar: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 5,
        backgroundColor: '#F9F9FB',
        paddingVertical: 5,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: '#E5E5EA',
    },
    encryptedBarText: { color: '#AEAEB2', fontSize: 10, fontWeight: '600', letterSpacing: 0.4 },
    loadingWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
    loadingText: { color: C.textSecond, fontSize: 13 },
    messageList: {
        flexGrow: 1, paddingHorizontal: 16,
        paddingTop: 20, paddingBottom: 16, gap: 12,
    },
    emptyWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingTop: 80 },
    emptyIcon: {
        width: 72, height: 72, borderRadius: 36,
        backgroundColor: C.bgCardLight,
        alignItems: 'center', justifyContent: 'center', marginBottom: 16,
    },
    emptyTitle: { color: C.textPrimary, fontSize: 18, fontWeight: '700', marginBottom: 8 },
    emptySubtitle: { color: C.textSecond, fontSize: 13, textAlign: 'center', lineHeight: 20 },
    bubbleRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, marginBottom: 4 },
    bubbleRowRight: { justifyContent: 'flex-end' },
    bubbleRowLeft: { justifyContent: 'flex-start' },
    avatarCircle: {
        width: 28, height: 28, borderRadius: 14,
        backgroundColor: C.bgCardLight,
        alignItems: 'center', justifyContent: 'center',
    },
    bubbleWrap: { maxWidth: '75%', alignItems: 'flex-end' },
    bubbleWrapMine: { alignItems: 'flex-end' },
    bubbleWrapTheirs: { alignItems: 'flex-start' },
    bubble: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 18, width: '100%' },
    bubbleMine: { backgroundColor: C.gold, borderBottomRightRadius: 4 },
    bubbleTheirs: {
        backgroundColor: '#F3F4F6',
        borderBottomLeftRadius: 4,
        borderWidth: 1, borderColor: '#E5E5EA',
    },
    bubbleSupport: {
        backgroundColor: '#EFF6FF',
        borderBottomLeftRadius: 4,
        borderWidth: 1, borderColor: '#DBEAFE',
    },
    bubbleFailed: { borderWidth: 1, borderColor: '#FF3B30', backgroundColor: 'rgba(255,59,48,0.1)' },
    bubbleTextMine: { color: '#FFFFFF', fontSize: 15, fontWeight: '500', lineHeight: 21 },
    bubbleTextTheirs: { color: '#1C1C1E', fontSize: 15, lineHeight: 21 },
    metaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4, marginTop: 4 },
    bubbleTime: { color: '#8E8E93', fontSize: 10, fontWeight: '600', textAlign: 'right' },
    bubbleTimeMine: { color: 'rgba(255,255,255,0.65)', fontSize: 10, fontWeight: '600', textAlign: 'right' },
    statusIcon: { alignItems: 'center', justifyContent: 'center' },
    retryBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4, paddingHorizontal: 4 },
    retryBtnText: { color: '#FF3B30', fontSize: 11, fontWeight: '600' },
    translatedText: {
        color: '#48484A', fontSize: 13, fontStyle: 'italic',
        marginTop: 6, lineHeight: 18,
        borderTopWidth: 1, borderTopColor: 'rgba(0,0,0,0.05)', paddingTop: 6,
    },
    inputBar: {
        flexDirection: 'row', alignItems: 'flex-end', gap: 12,
        paddingHorizontal: 16, paddingVertical: 12,
        backgroundColor: '#FFFFFF',
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: '#E5E5EA',
        shadowColor: '#000',
        shadowOpacity: 0.04,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: -2 },
        elevation: 4,
    },
    input: {
        flex: 1, minHeight: 44, maxHeight: 120,
        backgroundColor: C.bgCardLight, borderRadius: 22,
        paddingHorizontal: 18, paddingVertical: 12,
        color: C.textPrimary, ...T.body,
    },
    sendBtn: {
        width: 44, height: 44, borderRadius: 22,
        backgroundColor: C.gold,
        alignItems: 'center', justifyContent: 'center',
    },
    sendBtnDisabled: { backgroundColor: C.bgCardLight, shadowOpacity: 0, elevation: 0 },
    translateBtn: {
        width: 40, height: 40, borderRadius: 20,
        backgroundColor: C.bgCardLight,
        alignItems: 'center', justifyContent: 'center',
    },
    translateBtnActive: { backgroundColor: C.gold },
});
