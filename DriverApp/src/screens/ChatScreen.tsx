import React, { useRef, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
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
import { useChatScreen } from '../hooks/useChatScreen';
import { ChatMessage } from '../store/useChatStore';
import { DriverAccount } from '../types';

interface Props {
    orderId: string;
    driver: DriverAccount;
    onClose: () => void;
}

const GOLD = '#D6B35A';
const GOLD_SOFT = '#F2D986';
const INK = '#15130F';
const PAPER = '#FFFFFF';
const PAPER_SOFT = '#F8F6F0';
const BORDER_GOLD = 'rgba(214,179,90,0.34)';

export default function ChatScreen({ orderId, driver, onClose }: Props) {
    const { t } = useTranslation();
    const insets = useSafeAreaInsets();
    const pulseAnim = useRef(new Animated.Value(1)).current;

    const {
        cachedMessages,
        inputText,
        setInputText,
        isSending,
        isLoading,
        historyFailed,
        retryHistory,
        handleSend,
        handleRetry,
        flatListRef,
    } = useChatScreen({ orderId, driver });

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

        return (
            <View style={[styles.bubbleRow, mine ? styles.bubbleRowRight : styles.bubbleRowLeft]}>
                {!mine && (
                        <View style={styles.avatarCircle}>
                        {isSupport ? (
                            <Icon name="headset-outline" size={15} color={GOLD} />
                        ) : (
                            <Icon name="person" size={14} color={GOLD} />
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
                        <View style={styles.metaRow}>
                            <Text style={mine ? styles.bubbleTimeMine : styles.bubbleTime}>
                                {formatTime(item.createdAt)}
                            </Text>
                            {mine && (
                                <View style={styles.statusIcon}>
                                    {item.status === 'PENDING' && (
                                        <Icon name="time-outline" size={12} color="rgba(17,16,13,0.55)" />
                                    )}
                                    {(item.status === 'SENT' || !item.status) && (
                                        <Icon name="checkmark-done" size={13} color="rgba(17,16,13,0.72)" />
                                    )}
                                    {item.status === 'FAILED' && (
                                        <Icon name="alert-circle" size={13} color="#FF3B30" />
                                    )}
                                </View>
                            )}
                        </View>
                    </View>
                    {mine && item.status === 'FAILED' && (
                        <>
                            {item.failureReason ? <Text style={styles.failureReason}>{item.failureReason}</Text> : null}
                            <TouchableOpacity
                                style={styles.retryBtn}
                                onPress={() => handleRetry(item)}
                                activeOpacity={0.7}
                                accessibilityRole="button"
                                accessibilityLabel={t('chat.retrySendLabel', 'Retry failed message send')}
                            >
                                <Icon name="refresh-outline" size={12} color="#FF3B30" />
                                <Text style={styles.retryBtnText}>{t('chat.retry', 'Retry')}</Text>
                            </TouchableOpacity>
                        </>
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
                    <Icon name="chevron-back" size={22} color={INK} />
                </TouchableOpacity>

                <View style={styles.headerCenter}>
                    {/* Support Avatar */}
                    <View style={styles.headerAvatarWrap}>
                        <View style={styles.headerAvatar}>
                            {isSupport ? (
                                <Icon name="headset" size={20} color={PAPER} />
                            ) : (
                                <Icon name="person" size={20} color={PAPER} />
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
                            {isSupport ? t('chat.supportTitle', 'GO DELUXE Support') : t('chat.tripChat', 'Trip Chat')}
                        </Text>
                        <Text style={styles.headerSubtitle}>
                            {'• '}{isSupport ? t('chat.supportOnline', 'Support 24/7') : t('chat.online', 'Online')}
                        </Text>
                    </View>
                </View>

                <View style={styles.headerBadge}>
                    <Icon name={isSupport ? 'headset' : 'mail'} size={17} color={GOLD} />
                </View>
            </View>

            {/* ─── Encrypted banner ───────────────────────── */}
            <View style={styles.encryptedBar}>
                <Icon name="lock-closed" size={9} color={GOLD} />
                <Text style={styles.encryptedBarText}>{t('chat.encryption', 'AES-256 END-TO-END ENCRYPTED')}</Text>
            </View>

            {/* ─── Messages ───────────────────────────────── */}
            {historyFailed && (
                <TouchableOpacity onPress={retryHistory} accessibilityRole="button" style={styles.encryptedBar}>
                    <Text style={styles.encryptedBarText}>{t('chat.historyError')}</Text>
                </TouchableOpacity>
            )}
            {isLoading ? (
                <View style={styles.loadingWrap}>
                    <ActivityIndicator size="small" color={GOLD} />
                    <Text style={styles.loadingText}>{t('chat.loading', 'Loading messages...')}</Text>
                </View>
            ) : (
                <FlatList
                    ref={flatListRef}
                    inverted
                    data={reversedMessages}
                    keyExtractor={item => item.renderKey ?? item.id}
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
                                <Icon name="chatbubbles" size={34} color={GOLD} />
                            </View>
                            <Text style={styles.emptyTitle}>{t('chat.noMessages', 'No messages yet')}</Text>
                            <Text style={styles.emptySubtitle}>
                                {t('chat.encryptedMessages', 'All messages are end-to-end encrypted.')}{'\n'}
                                {isSupport
                                    ? t('chat.supportOnly', 'Only you and the support team can read them.')
                                    : t('chat.passengerOnly', 'Only you and the passenger can read them.')}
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
                            placeholder={t('chat.typeMessage', 'Type a message...')}
                            placeholderTextColor="#9A9383"
                            multiline
                            maxLength={500}
                            returnKeyType="send"
                            onSubmitEditing={handleSend}
                            blurOnSubmit={false}
                            accessibilityLabel={t('chat.inputLabel', 'Message field')}
                        />
                    </View>
                    <TouchableOpacity
                        style={[styles.sendBtn, (!inputText.trim() || isSending) && styles.sendBtnDisabled]}
                        onPress={handleSend}
                        activeOpacity={0.75}
                        disabled={!inputText.trim() || isSending}
                        accessibilityRole="button"
                        accessibilityLabel={t('chat.sendLabel', 'Send message')}
                    >
                        {isSending ? (
                            <ActivityIndicator size="small" color="#11100D" />
                        ) : (
                            <Icon
                                name="arrow-up"
                                size={20}
                                color={(!inputText.trim() || isSending) ? '#B8B1A1' : '#11100D'}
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
        backgroundColor: PAPER,
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        backgroundColor: PAPER,
        borderBottomWidth: 1,
        borderBottomColor: '#EFE8D8',
        paddingBottom: 14,
        paddingHorizontal: 16,
        shadowColor: '#000',
        shadowOpacity: 0.06,
        shadowRadius: 12,
        shadowOffset: { width: 0, height: 4 },
        elevation: 5,
    },
    closeBtn: {
        width: 42,
        height: 42,
        borderRadius: 21,
        backgroundColor: PAPER_SOFT,
        borderWidth: 1,
        borderColor: BORDER_GOLD,
        alignItems: 'center',
        justifyContent: 'center',
    },
    headerCenter: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 11,
        paddingHorizontal: 10,
    },
    headerAvatarWrap: {
        position: 'relative',
    },
    headerAvatar: {
        width: 46,
        height: 46,
        borderRadius: 23,
        backgroundColor: INK,
        borderWidth: 1,
        borderColor: GOLD,
        alignItems: 'center',
        justifyContent: 'center',
        shadowColor: GOLD,
        shadowOpacity: 0.22,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 3 },
        elevation: 4,
    },
    onlineDotWrapper: {
        position: 'absolute',
        bottom: 0,
        right: 0,
        alignItems: 'center',
        justifyContent: 'center',
    },
    onlineDot: {
        width: 11,
        height: 11,
        borderRadius: 6,
        backgroundColor: '#32D36B',
        borderWidth: 2,
        borderColor: PAPER,
        position: 'absolute',
    },
    onlineDotPulse: {
        width: 11,
        height: 11,
        borderRadius: 6,
        backgroundColor: 'rgba(50,211,107,0.32)',
    },
    headerTextBlock: {
        alignItems: 'flex-start',
        minWidth: 0,
    },
    headerTitle: {
        fontSize: 16,
        fontWeight: '800',
        color: INK,
        letterSpacing: 0,
    },
    headerSubtitle: {
        fontSize: 11,
        fontWeight: '700',
        color: GOLD,
        marginTop: 2,
        letterSpacing: 0,
    },
    headerBadge: {
        width: 42,
        height: 42,
        borderRadius: 21,
        backgroundColor: PAPER_SOFT,
        borderWidth: 1,
        borderColor: BORDER_GOLD,
        alignItems: 'center',
        justifyContent: 'center',
    },
    encryptedBar: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        backgroundColor: '#FFF8E4',
        paddingVertical: 8,
        borderBottomWidth: 1,
        borderBottomColor: '#F0E4C5',
    },
    encryptedBarText: {
        color: '#8C7330',
        fontSize: 10,
        fontWeight: '800',
        letterSpacing: 0,
        textTransform: 'uppercase',
    },
    loadingWrap: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 10,
        backgroundColor: PAPER,
    },
    loadingText: {
        color: '#8D8576',
        fontSize: 13,
        fontWeight: '600',
    },
    messageList: {
        flexGrow: 1,
        paddingHorizontal: 14,
        paddingTop: 20,
        paddingBottom: 14,
        gap: 7,
        backgroundColor: PAPER,
    },
    bubbleRow: {
        flexDirection: 'row',
        alignItems: 'flex-end',
        gap: 8,
        marginBottom: 3,
    },
    bubbleRowRight: {
        justifyContent: 'flex-end',
    },
    bubbleRowLeft: {
        justifyContent: 'flex-start',
    },
    avatarCircle: {
        width: 31,
        height: 31,
        borderRadius: 16,
        backgroundColor: PAPER_SOFT,
        borderWidth: 1,
        borderColor: BORDER_GOLD,
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
    },
    bubbleWrap: {
        maxWidth: '78%',
        flexShrink: 1,
    },
    bubbleWrapMine: {
        alignItems: 'flex-end',
    },
    bubbleWrapTheirs: {
        alignItems: 'flex-start',
    },
    bubble: {
        paddingHorizontal: 14,
        paddingTop: 10,
        paddingBottom: 8,
        borderRadius: 18,
        borderWidth: 1,
    },
    bubbleMine: {
        backgroundColor: GOLD,
        borderColor: GOLD_SOFT,
        borderBottomRightRadius: 5,
        shadowColor: GOLD,
        shadowOpacity: 0.22,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 3 },
        elevation: 3,
    },
    bubbleTheirs: {
        backgroundColor: PAPER,
        borderColor: BORDER_GOLD,
        borderBottomLeftRadius: 5,
        shadowColor: '#000',
        shadowOpacity: 0.07,
        shadowRadius: 7,
        shadowOffset: { width: 0, height: 2 },
        elevation: 2,
    },
    bubbleSupport: {
        backgroundColor: '#FFF9E9',
        borderColor: BORDER_GOLD,
        borderBottomLeftRadius: 5,
        shadowColor: GOLD,
        shadowOpacity: 0.12,
        shadowRadius: 7,
        shadowOffset: { width: 0, height: 2 },
        elevation: 2,
    },
    bubbleFailed: {
        borderColor: 'rgba(255,82,82,0.75)',
        backgroundColor: '#2A1111',
    },
    bubbleTextMine: {
        color: '#11100D',
        fontSize: 15,
        fontWeight: '700',
        lineHeight: 21,
    },
    bubbleTextTheirs: {
        color: INK,
        fontSize: 15,
        fontWeight: '600',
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
        color: '#8E846B',
        fontSize: 10,
        fontWeight: '700',
    },
    bubbleTimeMine: {
        color: 'rgba(17,16,13,0.58)',
        fontSize: 10,
        fontWeight: '800',
    },
    statusIcon: {
        alignItems: 'center',
        justifyContent: 'center',
    },
    retryBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        marginTop: 6,
        paddingHorizontal: 2,
    },
  retryBtnText: {
        color: '#FF6B6B',
        fontSize: 11,
        fontWeight: '700',
  },
  failureReason: {
    color: '#B42318', fontSize: 10, lineHeight: 14, marginTop: 3, maxWidth: 230,
  },
    emptyWrap: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingTop: 80,
        paddingHorizontal: 32,
    },
    emptyIconBg: {
        width: 82,
        height: 82,
        borderRadius: 41,
        backgroundColor: PAPER_SOFT,
        borderWidth: 1,
        borderColor: BORDER_GOLD,
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 20,
        shadowColor: GOLD,
        shadowOpacity: 0.14,
        shadowRadius: 12,
        shadowOffset: { width: 0, height: 4 },
        elevation: 3,
    },
    emptyTitle: {
        color: INK,
        fontSize: 18,
        fontWeight: '800',
        marginBottom: 8,
        letterSpacing: 0,
    },
    emptySubtitle: {
        color: '#8D8576',
        fontSize: 13,
        textAlign: 'center',
        lineHeight: 20,
    },
    inputBar: {
        flexDirection: 'row',
        alignItems: 'flex-end',
        gap: 10,
        paddingHorizontal: 14,
        paddingVertical: 11,
        paddingBottom: 14,
        backgroundColor: PAPER,
        borderTopWidth: 1,
        borderTopColor: '#EFE8D8',
        shadowColor: '#000',
        shadowOpacity: 0.06,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: -2 },
        elevation: 6,
    },
    inputWrap: {
        flex: 1,
        minHeight: 46,
        maxHeight: 122,
        backgroundColor: PAPER_SOFT,
        borderRadius: 23,
        borderWidth: 1,
        borderColor: BORDER_GOLD,
        justifyContent: 'center',
    },
    input: {
        minHeight: 46,
        maxHeight: 122,
        paddingHorizontal: 16,
        paddingVertical: 12,
        color: INK,
        fontSize: 15,
        lineHeight: 20,
    },
    sendBtn: {
        width: 46,
        height: 46,
        borderRadius: 23,
        backgroundColor: GOLD,
        alignItems: 'center',
        justifyContent: 'center',
        shadowColor: GOLD,
        shadowOpacity: 0.28,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 3 },
        elevation: 4,
    },
    sendBtnDisabled: {
        backgroundColor: '#F1EEE6',
        borderWidth: 1,
        borderColor: 'rgba(214,179,90,0.14)',
        shadowOpacity: 0,
        elevation: 0,
    },
});
