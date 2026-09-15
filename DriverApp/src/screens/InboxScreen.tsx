import React, { useState } from 'react';
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    Modal,
    StatusBar,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { Order } from '../types';
import ChatScreen from './ChatScreen';
import { useDriverStore } from '../store/useDriverStore';
import { useAuthStore } from '../store/useAuthStore';
import { useChatStore } from '../store/useChatStore';
import { C } from '../theme/colors';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';

interface Props {
    activeOrder?: Order | null;
    onBack?: () => void;
}

export default function InboxScreen({ activeOrder, onBack }: Props) {
    const { driverAccount: user } = useDriverStore();
    const userId = useAuthStore(state => state.authUser?.userId);
    const supportChannelId = userId ? `support-${userId}` : '';
    const unreadSupport = useChatStore(state => supportChannelId ? state.unreadByOrder[supportChannelId] ?? 0 : 0);
    const [chatOpen, setChatOpen] = useState(false);
    const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
    const insets = useSafeAreaInsets();
    const { t } = useTranslation();

    const openChat = (orderId: string) => {
        setSelectedOrderId(orderId);
        setChatOpen(true);
    };

    return (
        <View style={[styles.container, { paddingTop: insets.top }]}>
            <StatusBar barStyle="dark-content" backgroundColor="transparent" translucent />

            {/* Header */}
            <View style={styles.header}>
                {onBack && (
                    <TouchableOpacity onPress={onBack} style={styles.backButton} activeOpacity={0.7}>
                        <Icon name="arrow-left" size={20} color={C.textPrimary} />
                    </TouchableOpacity>
                )}
                <Text style={styles.title}>{t('inbox.title', 'Messages')}</Text>
                <View style={styles.headerRight} />
            </View>

            <View style={styles.body}>
                {supportChannelId ? (
                    <TouchableOpacity style={styles.chatCard} accessibilityRole="button" accessibilityLabel={t('chat.supportTitle')} onPress={() => openChat(supportChannelId)} testID="inbox-support">
                        <View style={styles.avatarWrap}><Icon name="headset" size={22} color={C.textPrimary} /></View>
                        <View style={styles.cardInfo}>
                            <Text style={styles.cardTitle}>{t('chat.supportTitle')}</Text>
                            <Text style={styles.cardSub}>{t('inbox.supportHint')}</Text>
                        </View>
                        {unreadSupport > 0 ? <Text style={styles.cardTitle}>{unreadSupport}</Text> : null}
                        <Icon name="chevron-right" size={20} color={C.textMuted} />
                    </TouchableOpacity>
                ) : null}

                {/* Sección de conversaciones */}
                {activeOrder ? <Text style={styles.sectionLabel}>{t('inbox.conversations', 'CONVERSATIONS')}</Text> : null}

                {/* Viaje activo o Estado vacío */}
                {activeOrder ? (
                    <TouchableOpacity
                        style={styles.chatCard}
                        onPress={() => openChat(activeOrder.id)}
                        activeOpacity={0.75}
                    >
                        <View style={[styles.avatarWrap, styles.avatarPassenger]}>
                            <Icon name="account" size={22} color="#F5C518" />
                        </View>
                        <View style={styles.cardInfo}>
                            <Text style={styles.cardTitle}>{t('inbox.passenger', 'Passenger')}</Text>
                            <Text style={styles.cardSub}>{t('inbox.activeTripChat', 'Active trip · Encrypted chat')}</Text>
                        </View>
                        <View style={styles.cardRight}>
                            <View style={styles.liveDot} />
                            <Icon name="chevron-right" size={20} color="#C7C7CC" />
                        </View>
                    </TouchableOpacity>
                ) : (
                    <View style={styles.emptyContainer}>
                        <View style={styles.emptyIconCircle}>
                            <Icon name="chat-processing-outline" size={36} color="#AEAEB2" />
                        </View>
                        <Text style={styles.emptyTitle}>{t('inbox.noActiveMessages', 'No active messages')}</Text>
                        <Text style={styles.emptySubtitle}>
                            {t('inbox.noActiveMessagesDesc', 'Chat channels will appear here automatically when you have a trip in progress.')}
                        </Text>
                    </View>
                )}

            </View>

            {/* Footer: seguridad */}
            <View style={[styles.securityFooter, { paddingBottom: insets.bottom + 16 }]}>
                <Icon name="lock" size={13} color="#AEAEB2" />
                <Text style={styles.securityText}>
                    {t('inbox.securityFooter', 'AES-256 encrypted conversations · Only you can read your messages')}
                </Text>
            </View>

            {/* Chat modal */}
            <Modal
                visible={chatOpen}
                animationType="slide"
                presentationStyle="fullScreen"
                onRequestClose={() => setChatOpen(false)}
            >
                {selectedOrderId && user && (
                    <ChatScreen
                        orderId={selectedOrderId}
                        driver={user}
                        onClose={() => setChatOpen(false)}
                    />
                )}
            </Modal>
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: '#FFFFFF',
    },

    // ── Header ──
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 16,
        paddingVertical: 14,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: '#E5E5EA',
        backgroundColor: '#FFFFFF',
    },
    backButton: {
        width: 36,
        height: 36,
        borderRadius: 18,
        backgroundColor: '#F2F2F7',
        alignItems: 'center',
        justifyContent: 'center',
    },
    headerRight: {
        width: 36,
    },
    title: {
        color: '#1C1C1E',
        fontSize: 17,
        fontWeight: '700',
        letterSpacing: -0.3,
    },

    // ── Body ──
    body: {
        flex: 1,
        paddingHorizontal: 16,
        paddingTop: 24,
    },
    sectionLabel: {
        color: '#AEAEB2',
        fontSize: 11,
        fontWeight: '700',
        letterSpacing: 1.2,
        marginBottom: 12,
        marginLeft: 4,
    },

    // ── Chat cards ──
    chatCard: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: '#FFFFFF',
        borderRadius: 16,
        padding: 14,
        marginBottom: 10,
        borderWidth: 1,
        borderColor: '#E5E5EA',
        shadowColor: '#000',
        shadowOpacity: 0.04,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 2 },
        elevation: 2,
    },
    avatarWrap: {
        width: 48,
        height: 48,
        borderRadius: 24,
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: 14,
    },
    avatarPassenger: {
        backgroundColor: 'rgba(245,197,24,0.1)',
        borderWidth: 1,
        borderColor: 'rgba(245,197,24,0.25)',
    },
    cardInfo: {
        flex: 1,
    },
    cardTitleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginBottom: 4,
    },
    cardTitle: {
        color: '#1C1C1E',
        fontSize: 15,
        fontWeight: '600',
    },
    cardSub: {
        color: '#8E8E93',
        fontSize: 13,
        marginTop: 2,
    },
    cardRight: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        marginLeft: 8,
    },
    liveDot: {
        width: 8,
        height: 8,
        borderRadius: 4,
        backgroundColor: '#34C759',
    },

    // ── Empty State ──
    emptyContainer: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 24,
        paddingBottom: 80,
    },
    emptyIconCircle: {
        width: 72,
        height: 72,
        borderRadius: 36,
        backgroundColor: '#F2F2F7',
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 16,
    },
    emptyTitle: {
        fontSize: 18,
        fontWeight: '600',
        color: '#1C1C1E',
        marginBottom: 8,
        textAlign: 'center',
    },
    emptySubtitle: {
        fontSize: 14,
        color: '#8E8E93',
        textAlign: 'center',
        lineHeight: 20,
    },

    // ── Security footer ──
    securityFooter: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        paddingTop: 12,
        paddingHorizontal: 24,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: '#E5E5EA',
    },
    securityText: {
        color: '#AEAEB2',
        fontSize: 11,
        textAlign: 'center',
        lineHeight: 16,
        flex: 1,
    },
});
