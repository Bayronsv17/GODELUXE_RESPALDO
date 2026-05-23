import React, { useState } from 'react';
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    Modal,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { DriverAccount, Order } from '../types';
import ChatScreen from './ChatScreen';

import { useDriverStore } from '../store/useDriverStore';
import { C } from '../theme/colors';

interface Props {
    activeOrder?: Order | null;
    onBack?: () => void;
}

export default function InboxScreen({ activeOrder, onBack }: Props) {
    const { driverAccount: user } = useDriverStore();
    const [chatOpen, setChatOpen] = useState(false);
    const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);

    const openChat = (orderId: string) => {
        setSelectedOrderId(orderId);
        setChatOpen(true);
    };

    return (
        <View style={styles.container}>
            {/* Header */}
            <View style={styles.header}>
                {onBack && (
                    <TouchableOpacity onPress={onBack} style={styles.backButton}>
                        <Icon name="arrow-left" size={22} color={C.textPrimary} />
                    </TouchableOpacity>
                )}
                <Text style={styles.title}>Mensajes</Text>
                <View style={styles.headerRight} />
            </View>

            <View style={{ flex: 1 }}>
                {/* Active ride chat entry */}
                {activeOrder && (
                    <TouchableOpacity 
                        style={styles.activeCard} 
                        onPress={() => openChat(activeOrder.id)} 
                        activeOpacity={0.8}
                    >
                        <View style={styles.activeCardLeft}>
                            <View style={styles.activeAvatar}>
                                <Icon name="account" size={22} color="#F5C518" />
                            </View>
                            <View>
                                <Text style={styles.activeCardTitle}>Pasajero — Viaje activo</Text>
                                <Text style={styles.activeCardSub} numberOfLines={1}>
                                    Toca para abrir el chat cifrado con el pasajero
                                </Text>
                            </View>
                        </View>
                        <View style={styles.activeCardRight}>
                            <View style={styles.liveDot} />
                            <Icon name="chevron-right" size={20} color="#5A5A5A" />
                        </View>
                    </TouchableOpacity>
                )}

                {/* Support Chat entry */}
                <TouchableOpacity 
                    style={[styles.activeCard, { borderColor: 'rgba(59,130,246,0.2)', shadowColor: '#3b82f6' }]} 
                    onPress={() => openChat(`support-${user?.userId}`)} 
                    activeOpacity={0.8}
                >
                    <View style={styles.activeCardLeft}>
                        <View style={[styles.activeAvatar, { backgroundColor: 'rgba(59,130,246,0.1)', borderColor: 'rgba(59,130,246,0.3)' }]}>
                            <Icon name="headphones" size={22} color="#3b82f6" />
                        </View>
                        <View>
                            <Text style={styles.activeCardTitle}>Soporte GO DELUXE 24/7</Text>
                            <Text style={styles.activeCardSub} numberOfLines={1}>
                                Chat de ayuda y alertas de emergencias
                            </Text>
                        </View>
                    </View>
                    <View style={styles.activeCardRight}>
                        <Icon name="chevron-right" size={20} color="#5A5A5A" />
                    </View>
                </TouchableOpacity>

                <View style={{ marginTop: 24, alignItems: 'center', paddingHorizontal: 32 }}>
                    <View style={styles.encryptedBadge}>
                        <Icon name="lock" size={12} color="#F5C518" />
                        <Text style={styles.encryptedBadgeText}>Cifrado AES-256</Text>
                    </View>
                    <Text style={[styles.emptySubtitle, { marginTop: 12 }]}>
                        Tus conversaciones están protegidas con criptografía de grado militar. Nadie fuera de este chat, incluyendo a GO DELUXE, puede leer tus mensajes.
                    </Text>
                </View>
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
        backgroundColor: C.bgPrimary,
    },
    header: {
        backgroundColor: C.bgPrimary,
        borderBottomWidth: 1,
        borderBottomColor: C.border,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingTop: 52,
        paddingBottom: 16,
        paddingHorizontal: 16,
    },
    backButton: {
        width: 36,
        height: 36,
        borderRadius: 18,
        backgroundColor: C.bgCardLight,
        alignItems: 'center',
        justifyContent: 'center',
    },
    headerRight: {
        width: 36,
    },
    title: {
        color: C.textPrimary,
        fontSize: 18,
        fontWeight: '800',
    },
    activeCard: {
        margin: 16,
        backgroundColor: C.bgSecondary,
        borderRadius: 18,
        padding: 16,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        borderWidth: 1,
        borderColor: 'rgba(245,197,24,0.2)',
        shadowColor: '#F5C518',
        shadowOpacity: 0.08,
        shadowRadius: 12,
        shadowOffset: { width: 0, height: 4 },
        elevation: 4,
    },
    activeCardLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        flex: 1,
    },
    activeAvatar: {
        width: 48,
        height: 48,
        borderRadius: 24,
        backgroundColor: 'rgba(245,197,24,0.1)',
        borderWidth: 1,
        borderColor: 'rgba(245,197,24,0.3)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    activeCardTitle: {
        color: C.textPrimary,
        fontSize: 15,
        fontWeight: '700',
        marginBottom: 4,
    },
    activeCardSub: {
        color: C.textSecond,
        fontSize: 13,
    },
    activeCardRight: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    liveDot: {
        width: 8,
        height: 8,
        borderRadius: 4,
        backgroundColor: '#22c55e',
    },
    emptyState: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 32,
    },
    emptyIcon: {
        width: 80,
        height: 80,
        borderRadius: 40,
        backgroundColor: 'rgba(245,197,24,0.10)',
        borderWidth: 1,
        borderColor: 'rgba(245,197,24,0.25)',
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 20,
    },
    emptyTitle: {
        color: C.textPrimary,
        fontSize: 20,
        fontWeight: '800',
        marginBottom: 10,
    },
    emptySubtitle: {
        color: C.textSecond,
        fontSize: 14,
        textAlign: 'center',
        lineHeight: 22,
        marginBottom: 20,
    },
    encryptedBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        backgroundColor: 'rgba(245,197,24,0.1)',
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: 'rgba(245,197,24,0.2)',
    },
    encryptedBadgeText: {
        color: '#F5C518',
        fontSize: 12,
        fontWeight: '700',
        letterSpacing: 0.5,
    },
});
