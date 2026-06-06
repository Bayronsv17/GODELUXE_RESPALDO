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
import { DriverAccount, Order } from '../types';
import ChatScreen from './ChatScreen';
import { useDriverStore } from '../store/useDriverStore';
import { C } from '../theme/colors';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

interface Props {
    activeOrder?: Order | null;
    onBack?: () => void;
}

export default function InboxScreen({ activeOrder, onBack }: Props) {
    const { driverAccount: user } = useDriverStore();
    const [chatOpen, setChatOpen] = useState(false);
    const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
    const insets = useSafeAreaInsets();

    const openChat = (orderId: string) => {
        setSelectedOrderId(orderId);
        setChatOpen(true);
    };

    return (
        <View style={[styles.container, { paddingTop: insets.top }]}>
            <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

            {/* Header */}
            <View style={styles.header}>
                {onBack && (
                    <TouchableOpacity onPress={onBack} style={styles.backButton} activeOpacity={0.7}>
                        <Icon name="arrow-left" size={20} color={C.textPrimary} />
                    </TouchableOpacity>
                )}
                <Text style={styles.title}>Mensajes</Text>
                <View style={styles.headerRight} />
            </View>

            <View style={styles.body}>

                {/* Sección de conversaciones */}
                <Text style={styles.sectionLabel}>CONVERSACIONES</Text>

                {/* Viaje activo */}
                {activeOrder && (
                    <TouchableOpacity
                        style={styles.chatCard}
                        onPress={() => openChat(activeOrder.id)}
                        activeOpacity={0.75}
                    >
                        <View style={[styles.avatarWrap, styles.avatarPassenger]}>
                            <Icon name="account" size={22} color="#F5C518" />
                        </View>
                        <View style={styles.cardInfo}>
                            <Text style={styles.cardTitle}>Pasajero</Text>
                            <Text style={styles.cardSub}>Viaje activo · Chat cifrado</Text>
                        </View>
                        <View style={styles.cardRight}>
                            <View style={styles.liveDot} />
                            <Icon name="chevron-right" size={20} color="#C7C7CC" />
                        </View>
                    </TouchableOpacity>
                )}



            </View>

            {/* Footer: seguridad */}
            <View style={[styles.securityFooter, { paddingBottom: insets.bottom + 16 }]}>
                <Icon name="lock" size={13} color="#AEAEB2" />
                <Text style={styles.securityText}>
                    Conversaciones cifradas con AES-256 · Solo tú puedes leer tus mensajes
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
                        passengerLocale={selectedOrderId.startsWith('support-') ? 'es' : ((activeOrder as any)?.passengerLocale ?? 'en')}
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
