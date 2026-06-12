import { useState, useEffect, useRef, useCallback } from 'react';
import { Alert, FlatList } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useChatStore, ChatMessage } from '../store/useChatStore';
import { enqueueDriverMessage, retryFailedMessage, fetchOrderMessages, subscribeToOrderMessages } from '../services/chatMessagingService';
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
            try {
                const items = await fetchOrderMessages({ orderId });
                if (active && isMounted.current) {
                    setMessages(orderId, items);
                    markLoaded(orderId);
                }
            } catch (error: unknown) {
                if (__DEV__) {
                    console.warn('[useChatScreen] Error cargando historial:', error);
                }
            } finally {
                if (active && isMounted.current) setIsLoading(false);
            }
        };
        loadHistory();

        return () => {
            active = false;
        };
    }, [orderId, isLoaded, markLoaded, setMessages]);

    // Suscripción en tiempo real activa mientras la pantalla de chat esté montada
    useEffect(() => {
        if (__DEV__) {
            console.log('[useChatScreen] Activando suscripción realtime para canal:', orderId);
        }

        const sub = subscribeToOrderMessages({
            orderId,
            onMessage: (msg: ChatMessage, isDriverMsg: boolean) => {
                if (isMounted.current) {
                    addMessage(orderId, msg, isDriverMsg);
                    setTimeout(() => flatListRef.current?.scrollToOffset({ offset: 0, animated: true }), 100);
                }
            },
            onError: (err: any) => {
                if (__DEV__) {
                    console.warn('[useChatScreen] Error en suscripción:', err);
                }
            }
        });

        return () => {
            if (__DEV__) {
                console.log('[useChatScreen] Cancelando suscripción realtime para canal:', orderId);
            }
            sub.unsubscribe();
        };
    }, [orderId, addMessage]);

    useEffect(() => {
        if (!translationEnabled) return;

        const translateAll = async () => {
            const toTranslate = cachedMessages.filter(
                msg => msg.senderRole === 'PASSENGER' && !translatedTexts[msg.id]
            );

            if (toTranslate.length === 0) return;

            try {
                // Traducir mensajes en paralelo para evitar latencias secuenciales
                const results = await Promise.all(
                    toTranslate.map(async (msg) => {
                        try {
                            const { translated, wasTranslated } = await translateMessage(msg.plainText, driverLocale, passengerLocale || 'auto');
                            return { id: msg.id, translated, wasTranslated, original: msg.plainText };
                        } catch (e) {
                            return { id: msg.id, translated: '', wasTranslated: false, original: msg.plainText };
                        }
                    })
                );

                if (isMounted.current) {
                    setTranslatedTexts(prev => {
                        const next = { ...prev };
                        let changed = false;
                        for (const item of results) {
                            if (item.wasTranslated && item.translated.trim().toLowerCase() !== item.original.trim().toLowerCase()) {
                                next[item.id] = item.translated;
                                changed = true;
                            }
                        }
                        return changed ? next : prev;
                    });
                }
            } catch (e) {
                if (__DEV__) {
                    console.warn('[useChatScreen] Error en traducción en lote:', e);
                }
            }
        };

        translateAll();
        setTimeout(() => flatListRef.current?.scrollToOffset({ offset: 0, animated: true }), 250);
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
        setTimeout(() => flatListRef.current?.scrollToOffset({ offset: 0, animated: true }), 100);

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
