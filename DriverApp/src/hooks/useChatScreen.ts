import { useState, useEffect, useRef, useCallback } from 'react';
import { Alert, FlatList } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useChatStore, ChatMessage } from '../store/useChatStore';
import { enqueueDriverMessage, retryFailedMessage, fetchOrderMessages } from '../services/chatMessagingService';
import { translateMessage, clearTranslationCache } from '../services/translateService';
import { DriverAccount } from '../types';

export interface UseChatScreenProps {
    orderId: string;
    driver: DriverAccount;
    passengerLocale?: string;
}

export function useChatScreen({ orderId, driver, passengerLocale }: UseChatScreenProps) {
    const { i18n } = useTranslation();
    const driverLocale = i18n.language ?? 'es';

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
    const [translatedTexts, setTranslatedTexts] = useState<Record<string, string>>({});
    const [translationEnabled, setTranslationEnabled] = useState(
        !!passengerLocale && passengerLocale !== driverLocale,
    );

    const flatListRef = useRef<FlatList>(null);
    const isMounted = useRef(true);

    useEffect(() => {
        useChatStore.getState().setActiveChat(orderId);
        useChatStore.getState().markRead(orderId);

        return () => {
            useChatStore.getState().setActiveChat(null);
        };
    }, [orderId]);

    useEffect(() => {
        if (isLoaded(orderId)) {
            setIsLoading(false);
            return;
        }

        const loadHistory = async () => {
            try {
                const items = await fetchOrderMessages({ orderId });
                if (isMounted.current) {
                    setMessages(orderId, items);
                    markLoaded(orderId);
                }
            } catch (error: unknown) {
                if (__DEV__) {
                    console.warn('[useChatScreen] Error cargando historial:', error);
                }
            } finally {
                if (isMounted.current) setIsLoading(false);
            }
        };
        loadHistory();
    }, [orderId, isLoaded, markLoaded, setMessages]);

    useEffect(() => {
        if (!translationEnabled) return;

        const translateAll = async () => {
            const toTranslate = cachedMessages.filter(
                msg => msg.senderRole === 'PASSENGER' && !translatedTexts[msg.id]
            );

            for (const msg of toTranslate) {
                try {
                    const { translated, wasTranslated } = await translateMessage(msg.plainText, driverLocale, passengerLocale || 'auto');
                    if (wasTranslated && isMounted.current) {
                        if (translated.trim().toLowerCase() !== msg.plainText.trim().toLowerCase()) {
                            setTranslatedTexts(prev => ({ ...prev, [msg.id]: translated }));
                        }
                    }
                } catch (e: unknown) {
                    if (__DEV__) {
                        console.warn('[useChatScreen] Error traduciendo historial:', e);
                    }
                }
            }
        };

        translateAll();
        setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 250);
    }, [translationEnabled, cachedMessages.length, driverLocale, passengerLocale]);

    useEffect(() => {
        isMounted.current = true;
        return () => {
            isMounted.current = false;
            clearTranslationCache();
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
        setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 100);

        try {
            await enqueueDriverMessage({
                orderId,
                senderId: driver.userId,
                text,
                messageId: optimisticId,
            });
        } catch (error: unknown) {
            if (__DEV__) {
                console.warn('[useChatScreen] Error al encolar mensaje:', error);
            }
        }
    }, [inputText, isSending, orderId, driver.userId, addMessage]);

    const handleRetry = useCallback(async (msg: ChatMessage) => {
        if (msg.status !== 'FAILED') return;
        try {
            await retryFailedMessage(orderId, msg.id, driver.userId, msg.plainText);
        } catch (error: unknown) {
            if (__DEV__) {
                console.warn('[useChatScreen] Error al reintentar mensaje:', error);
            }
        }
    }, [orderId, driver.userId]);

    return {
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
        driverLocale,
    };
}
