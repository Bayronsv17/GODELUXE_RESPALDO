import { useState, useEffect, useRef, useCallback } from 'react';
import { FlatList } from 'react-native';
import { useChatStore, ChatMessage } from '../store/useChatStore';
import { enqueueDriverMessage, retryFailedMessage, fetchOrderMessages, subscribeToOrderMessages } from '../services/chatMessagingService';
import { DriverAccount } from '../types';

export interface UseChatScreenProps {
    orderId: string;
    driver: DriverAccount;
}

export function useChatScreen({ orderId, driver }: UseChatScreenProps) {
    const {
        messagesByOrder,
        addMessage,
        setMessages,
        markLoaded,
        isLoaded,
    } = useChatStore();

    const cachedMessages = messagesByOrder[orderId] ?? [];

    const [inputText, setInputText] = useState('');
    const [isSending, setIsSending] = useState(false);
    const [isLoading, setIsLoading] = useState(!isLoaded(orderId));
    const [historyFailed, setHistoryFailed] = useState(false);
    const [historyAttempt, setHistoryAttempt] = useState(0);
    const retryHistory = useCallback(() => setHistoryAttempt(value => value + 1), []);

    const flatListRef = useRef<FlatList>(null);
    const isMounted = useRef(true);

    useEffect(() => {
        useChatStore.getState().setActiveChat(orderId);
        useChatStore.getState().markRead(orderId);

        return () => {
            useChatStore.getState().setActiveChat(null);
        };
    }, [orderId]);

    // Cargar historial con estrategia Stale-While-Revalidate para sincronizar la caché
    useEffect(() => {
        let active = true;
        const alreadyLoaded = isLoaded(orderId);
        if (alreadyLoaded) {
            setIsLoading(false);
        } else {
            setIsLoading(true);
        }

        const loadHistory = async () => {
            setHistoryFailed(false);
            try {
                const items = await fetchOrderMessages({ orderId });
                if (active && isMounted.current) {
                    setMessages(orderId, items);
                    markLoaded(orderId);
                }
            } catch {
                if (active && isMounted.current) setHistoryFailed(true);
            } finally {
                if (active && isMounted.current) setIsLoading(false);
            }
        };
        loadHistory();

        return () => {
            active = false;
        };
    }, [orderId, isLoaded, markLoaded, setMessages, historyAttempt]);

    // Suscripción en tiempo real activa mientras la pantalla de chat esté montada
    useEffect(() => {
        if (__DEV__) {
            void 0;
        }

        const sub = subscribeToOrderMessages({
            orderId,
            onMessage: (msg: ChatMessage, isDriverMsg: boolean) => {
                if (isMounted.current) {
                    addMessage(orderId, msg, isDriverMsg);
                }
            },
            onError: () => {
                if (__DEV__) {
                    void 0;
                }
            }
        });

        return () => {
            if (__DEV__) {
                void 0;
            }
            sub.unsubscribe();
        };
    }, [orderId, addMessage]);

    useEffect(() => {
        isMounted.current = true;
        return () => {
            isMounted.current = false;
        };
    }, []);

    const handleSend = useCallback(async () => {
        const text = inputText.trim();
        if (!text || isSending) return;

        // Generamos ID único temporal para el mensaje optimista
        const optimisticId = `temp-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`;
        const optimisticMsg: ChatMessage = {
            id: optimisticId,
            senderId: driver.userId,
            senderRole: 'DRIVER',
            plainText: text,
            createdAt: new Date().toISOString(),
            status: 'PENDING',
            retryCount: 0,
        };

        setInputText('');
        addMessage(orderId, optimisticMsg, true);
        setIsSending(true);

        try {
            await enqueueDriverMessage({
                orderId,
                senderId: driver.userId,
                text,
                messageId: optimisticId,
            });
        } catch {
            if (__DEV__) {
                void 0;
            }
        } finally {
            if (isMounted.current) setIsSending(false);
        }
    }, [inputText, isSending, orderId, driver.userId, addMessage]);

    const handleRetry = useCallback(async (msg: ChatMessage) => {
        if (msg.status !== 'FAILED') return;
        try {
            await retryFailedMessage(orderId, msg.id, driver.userId, msg.plainText);
        } catch {
            if (__DEV__) {
                void 0;
            }
        }
    }, [orderId, driver.userId]);

    return {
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
    };
}
