/**
 * useChatStore.ts
 *
 * Store en memoria para mensajes de chat.
 * - Cachea mensajes por orderId (sin recargar AppSync al reabrir el chat)
 * - Lleva contador de mensajes NO leídos por orderId (badge estilo WhatsApp)
 * - Mantiene suscripción de fondo mientras hay viaje activo
 * - Soporta estado de confirmación de entrega (PENDING, SENT, FAILED) y reintentos
 */

import { create } from 'zustand';

export interface ChatMessage {
    id: string;
    senderId: string;
    senderRole: string;
    plainText: string;
    createdAt: string;
    status?: 'PENDING' | 'SENT' | 'FAILED';
    retryCount?: number;
}

interface ChatState {
    messagesByOrder: Record<string, ChatMessage[]>;
    loadedOrders: Record<string, boolean>;
    unreadByOrder: Record<string, number>;
    activeChatId: string | null;
    _bgSub: { unsubscribe: () => void } | null;

    setMessages: (orderId: string, messages: ChatMessage[]) => void;
    addMessage: (orderId: string, message: ChatMessage, isRead?: boolean) => void;
    updateMessageStatus: (orderId: string, messageId: string, status: 'PENDING' | 'SENT' | 'FAILED', retryCount?: number) => void;
    updateMessageId: (orderId: string, oldId: string, newId: string, status?: 'PENDING' | 'SENT' | 'FAILED') => void;
    markRead: (orderId: string) => void;
    setActiveChat: (orderId: string | null) => void;
    getUnread: (orderId: string) => number;
    markLoaded: (orderId: string) => void;
    isLoaded: (orderId: string) => boolean;
    _setBgSub: (sub: { unsubscribe: () => void } | null) => void;
    clearChat: (orderId: string) => void;
    clearAll: () => void;
}

export const useChatStore = create<ChatState>((set, get) => ({
    messagesByOrder: {},
    loadedOrders: {},
    unreadByOrder: {},
    activeChatId: null,
    _bgSub: null,

    setMessages: (orderId, messages) =>
        set(state => ({
            messagesByOrder: { ...state.messagesByOrder, [orderId]: messages },
        })),

    addMessage: (orderId, message, isReadOverride = false) =>
        set(state => {
            const existing = state.messagesByOrder[orderId] ?? [];
            // Deduplicación por ID
            if (existing.some(m => m.id === message.id)) {
                // Si ya existe y el nuevo viene de AppSync (ej. suscripción), actualizamos su estado a SENT
                return {
                    messagesByOrder: {
                        ...state.messagesByOrder,
                        [orderId]: existing.map(m => m.id === message.id ? { ...m, status: 'SENT' } : m),
                    },
                };
            }

            const isRead = isReadOverride || state.activeChatId === orderId;
            const prevUnread = state.unreadByOrder[orderId] ?? 0;

            return {
                messagesByOrder: {
                    ...state.messagesByOrder,
                    [orderId]: [...existing, message],
                },
                unreadByOrder: {
                    ...state.unreadByOrder,
                    [orderId]: isRead ? prevUnread : prevUnread + 1,
                },
            };
        }),

    updateMessageStatus: (orderId, messageId, status, retryCount) =>
        set(state => {
            const existing = state.messagesByOrder[orderId] ?? [];
            return {
                messagesByOrder: {
                    ...state.messagesByOrder,
                    [orderId]: existing.map(m => m.id === messageId ? { ...m, status, retryCount: retryCount ?? m.retryCount } : m),
                },
            };
        }),

    updateMessageId: (orderId, oldId, newId, status) =>
        set(state => {
            const existing = state.messagesByOrder[orderId] ?? [];
            const alreadyHasNewId = existing.some(m => m.id === newId);

            // Si el mensaje real ya llegó por suscripción, eliminamos el optimista temporal (oldId)
            const updated = alreadyHasNewId
                ? existing.filter(m => m.id !== oldId)
                : existing.map(m => m.id === oldId ? { ...m, id: newId, status: status ?? m.status } : m);

            return {
                messagesByOrder: {
                    ...state.messagesByOrder,
                    [orderId]: updated,
                },
            };
        }),

    markRead: (orderId) =>
        set(state => ({
            unreadByOrder: { ...state.unreadByOrder, [orderId]: 0 },
        })),

    setActiveChat: (orderId) => set({ activeChatId: orderId }),

    getUnread: (orderId) => get().unreadByOrder[orderId] ?? 0,

    markLoaded: (orderId) =>
        set(state => ({
            loadedOrders: { ...state.loadedOrders, [orderId]: true },
        })),

    isLoaded: (orderId) => !!get().loadedOrders[orderId],

    _setBgSub: (sub) => set({ _bgSub: sub }),

    clearChat: (orderId) =>
        set(state => {
            const { [orderId]: _m, ...restMsgs } = state.messagesByOrder;
            const { [orderId]: _l, ...restLoaded } = state.loadedOrders;
            const { [orderId]: _u, ...restUnread } = state.unreadByOrder;
            return { messagesByOrder: restMsgs, loadedOrders: restLoaded, unreadByOrder: restUnread };
        }),

    clearAll: () => {
        get()._bgSub?.unsubscribe();
        set({ messagesByOrder: {}, loadedOrders: {}, unreadByOrder: {}, _bgSub: null });
    },
}));
