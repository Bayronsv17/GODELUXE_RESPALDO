import { client, authClient } from './amplifyConfig';
import { sendSecureChatMessage, createMessage } from '../graphql/mutations';
import { messagesByOrderId } from '../graphql/queries';
import { onCreateMessage } from '../graphql/subscriptions';
import { deriveKey, encryptMessage, decryptMessage } from './chatCryptoService';
import { useChatStore, ChatMessage } from '../store/useChatStore';

export interface SendMessageParams {
    orderId: string;
    senderId: string;
    text: string;
}

export interface FetchMessagesParams {
    orderId: string;
}

export interface SubscribeMessagesParams {
    orderId: string;
    onMessage: (message: ChatMessage, isDriverMsg: boolean) => void;
    onError?: (err: unknown) => void;
}

interface GraphQLMutationResponse {
    data?: {
        sendSecureChatMessage?: {
            id: string;
            orderId: string;
            senderId: string;
            senderRole: string;
            content: string;
            iv: string;
            createdAt: string;
        };
        createMessage?: {
            id: string;
            orderId: string;
            senderId: string;
            senderRole: string;
            content: string;
            iv: string;
            createdAt: string;
        };
    };
}

interface GraphQLQueryResponse {
    data?: {
        messagesByOrderId?: {
            items?: Array<{
                id: string;
                senderId: string;
                senderRole: string;
                content: string;
                iv: string;
                createdAt: string;
            }>;
        };
    };
}

interface GraphQLSubscriptionResponse {
    data?: {
        onCreateMessage?: {
            id: string;
            orderId: string;
            senderId: string;
            senderRole: string;
            content: string;
            iv: string;
            createdAt: string;
        };
    };
}

interface QueuedMessage {
    orderId: string;
    senderId: string;
    text: string;
    messageId: string;
    retryCount: number;
}

let offlineQueue: QueuedMessage[] = [];
let isProcessingQueue = false;

/**
 * Encola un mensaje en la cola offline y activa el gestor de reintentos exponenciales.
 */
export async function enqueueDriverMessage({ orderId, senderId, text, messageId }: SendMessageParams & { messageId: string }): Promise<void> {
    offlineQueue.push({ orderId, senderId, text, messageId, retryCount: 0 });
    if (__DEV__) {
        console.log(`[chatMessagingService] Mensaje encolado en offlineQueue (Total: ${offlineQueue.length}). ID: ${messageId}`);
    }
    processQueue();
}

/**
 * Procesa la cola offline de mensajes con estrategia de reintento exponencial (Backoff).
 */
async function processQueue() {
    if (isProcessingQueue || offlineQueue.length === 0) return;
    isProcessingQueue = true;

    while (offlineQueue.length > 0) {
        const current = offlineQueue[0];
        try {
            const newMsg = await sendDriverMessage({
                orderId: current.orderId,
                senderId: current.senderId,
                text: current.text,
            });

            useChatStore.getState().updateMessageId(current.orderId, current.messageId, newMsg.id, 'SENT');
            offlineQueue.shift();
            if (__DEV__) {
                console.log(`[chatMessagingService] Mensaje encolado enviado exitosamente. ID original: ${current.messageId} -> Nuevo ID: ${newMsg.id}`);
            }
        } catch (error: unknown) {
            const errMsg = error instanceof Error ? error.message : JSON.stringify(error);
            if (__DEV__) {
                console.warn(`[chatMessagingService] Fallo al enviar mensaje encolado (${current.messageId}):`, errMsg);
            }

            if (errMsg.includes('FORBIDDEN') || errMsg.includes('No tienes permisos')) {
                useChatStore.getState().updateMessageStatus(current.orderId, current.messageId, 'FAILED', current.retryCount);
                offlineQueue.shift();
                continue;
            }

            current.retryCount += 1;
            const MAX_RETRIES = 5;

            if (current.retryCount > MAX_RETRIES) {
                if (__DEV__) {
                    console.error(`[chatMessagingService] Máximo de reintentos alcanzado para ID: ${current.messageId}. Marcando como FAILED.`);
                }
                useChatStore.getState().updateMessageStatus(current.orderId, current.messageId, 'FAILED', current.retryCount);
                offlineQueue.shift();
            } else {
                const backoffDelay = Math.min(1000 * Math.pow(2, current.retryCount), 15000);
                if (__DEV__) {
                    console.log(`[chatMessagingService] Programando reintento #${current.retryCount} en ${backoffDelay}ms para ID: ${current.messageId}`);
                }
                useChatStore.getState().updateMessageStatus(current.orderId, current.messageId, 'PENDING', current.retryCount);

                isProcessingQueue = false;
                setTimeout(() => {
                    processQueue();
                }, backoffDelay);
                return;
            }
        }
    }

    isProcessingQueue = false;
}

/**
 * Reintenta manualmente el envío de un mensaje fallido.
 */
export async function retryFailedMessage(orderId: string, messageId: string, senderId: string, text: string): Promise<void> {
    useChatStore.getState().updateMessageStatus(orderId, messageId, 'PENDING', 0);
    enqueueDriverMessage({ orderId, senderId, text, messageId });
}

/**
 * Envía un mensaje de chat desde la app de conductor utilizando la estrategia de homologación segura con fallback.
 */
export async function sendDriverMessage({ orderId, senderId, text }: SendMessageParams): Promise<ChatMessage> {
    if (!senderId) {
        throw new Error('UNAUTHORIZED: Usuario no autenticado localmente');
    }
    const cleanText = text.trim();
    if (!cleanText) {
        throw new Error('INVALID_INPUT: El mensaje no puede estar vacío');
    }

    const aesKey = deriveKey(orderId);
    const { ciphertext, iv } = encryptMessage(cleanText, aesKey);

    try {
        const graphqlCall = authClient.graphql({
            query: sendSecureChatMessage,
            variables: {
                orderId,
                senderRole: 'DRIVER',
                content: ciphertext,
                iv,
            },
        });

        // Timeout de 2.5 segundos para la mutación segura de Cognito
        const timeoutPromise = new Promise((_, reject) =>
            setTimeout(() => reject(new Error('TIMEOUT: Mutation timed out')), 2500)
        );

        const response: any = await Promise.race([graphqlCall, timeoutPromise]);
        const raw = response?.data?.sendSecureChatMessage;
        
        if (!raw || !raw.id) {
            throw new Error('FALLBACK_NEEDED: Respuesta vacía o mutación no disponible en este ambiente');
        }

        if (__DEV__) {
            console.log('[chatMessagingService] Mensaje enviado exitosamente por mutación segura sendSecureChatMessage');
        }

        return {
            id: raw.id,
            senderId: raw.senderId || senderId,
            senderRole: raw.senderRole as 'DRIVER' | 'PASSENGER' | 'SYSTEM',
            plainText: cleanText,
            createdAt: raw.createdAt || new Date().toISOString(),
            status: 'SENT',
        };
    } catch (error: unknown) {
        const errMsg = error instanceof Error ? error.message : JSON.stringify(error);
        
        if (__DEV__) {
            console.warn('[chatMessagingService] Fallo en mutación segura, evaluando fallback. Error:', errMsg);
        }

        if (errMsg.includes('No tienes permisos') || errMsg.includes('Not Authorized to access order') || errMsg.includes('ajeno al viaje') || errMsg.includes('FORBIDDEN')) {
            throw new Error('FORBIDDEN: No tienes permisos para enviar mensajes en este viaje.');
        }

        if (__DEV__) {
            console.log('[chatMessagingService] Ejecutando fallback a createMessage legacy con apiKey...');
        }

        try {
            const fallbackResponse: unknown = await client.graphql({
                query: createMessage,
                variables: {
                    input: {
                        orderId,
                        senderId,
                        senderRole: 'DRIVER',
                        content: ciphertext,
                        iv,
                        createdAt: new Date().toISOString(),
                    },
                },
            });

            const fallbackRes = fallbackResponse as GraphQLMutationResponse;
            const rawFallback = fallbackRes?.data?.createMessage;

            if (!rawFallback || !rawFallback.id) {
                throw new Error('NETWORK_ERROR: No pudimos enviar tu mensaje. Intenta nuevamente.');
            }

            if (__DEV__) {
                console.log('[chatMessagingService] Mensaje enviado exitosamente por fallback legacy createMessage');
            }

            return {
                id: rawFallback.id,
                senderId: rawFallback.senderId || senderId,
                senderRole: rawFallback.senderRole as 'DRIVER' | 'PASSENGER' | 'SYSTEM',
                plainText: cleanText,
                createdAt: rawFallback.createdAt || new Date().toISOString(),
                status: 'SENT',
            };
        } catch (fallbackError: unknown) {
            const fallbackErrMsg = fallbackError instanceof Error ? fallbackError.message : JSON.stringify(fallbackError);
            if (__DEV__) {
                console.error('[chatMessagingService] Fallo total en fallback legacy:', fallbackErrMsg);
            }
            if (fallbackErrMsg.includes('Unauthorized') || fallbackErrMsg.includes('permisos') || fallbackErrMsg.includes('Not Authorized')) {
                throw new Error('FORBIDDEN: No tienes permisos para enviar mensajes en este viaje.');
            }
            throw new Error('NETWORK_ERROR: No pudimos enviar tu mensaje. Intenta nuevamente.');
        }
    }
}

/**
 * Consulta el historial de mensajes de un viaje intentando primero con cliente autenticado (userPool) y fallback a legacy (apiKey).
 */
export async function fetchOrderMessages({ orderId }: FetchMessagesParams): Promise<ChatMessage[]> {
    const aesKey = deriveKey(orderId);
    
    const decryptAndMap = (raw: { id: string; senderId: string; senderRole: string; content: string; iv: string; createdAt: string }): ChatMessage => ({
        id: raw.id,
        senderId: raw.senderId,
        senderRole: raw.senderRole as 'DRIVER' | 'PASSENGER' | 'SYSTEM',
        plainText: decryptMessage(raw.content, raw.iv, aesKey),
        createdAt: raw.createdAt,
        status: 'SENT',
    });

    const isSupportChannel = orderId.startsWith('support-');

    try {
        if (isSupportChannel) {
            throw new Error('SUPPORT_CHANNEL: Redirigiendo directo a apiKey');
        }

        const queryCall = authClient.graphql({
            query: messagesByOrderId,
            variables: { orderId, limit: 200, sortDirection: 'ASC' },
        });

        // Timeout de 2.5 segundos para la consulta con userPool
        const timeoutPromise = new Promise((_, reject) =>
            setTimeout(() => reject(new Error('TIMEOUT: Query timed out')), 2500)
        );

        const response: any = await Promise.race([queryCall, timeoutPromise]);
        const res = response as GraphQLQueryResponse;
        const items = res?.data?.messagesByOrderId?.items ?? [];
        if (__DEV__) {
            console.log('[chatMessagingService] Historial cargado exitosamente vía authClient (userPool)');
        }
        return items.map(decryptAndMap);
    } catch (error: unknown) {
        if (__DEV__ && !isSupportChannel) {
            console.warn('[chatMessagingService] Fallo al cargar historial con authClient, intentando fallback legacy (apiKey)...', error);
        }
        try {
            const fallbackResponse: unknown = await client.graphql({
                query: messagesByOrderId,
                variables: { orderId, limit: 200, sortDirection: 'ASC' },
            });
            const fallbackRes = fallbackResponse as GraphQLQueryResponse;
            const items = fallbackRes?.data?.messagesByOrderId?.items ?? [];
            if (__DEV__) {
                console.log('[chatMessagingService] Historial cargado exitosamente vía client legacy (apiKey)');
            }
            return items.map(decryptAndMap);
        } catch (fallbackError: unknown) {
            if (__DEV__) {
                console.error('[chatMessagingService] Fallo total al cargar historial en fallback:', fallbackError);
            }
            throw new Error('NETWORK_ERROR: No pudimos cargar el historial de mensajes.');
        }
    }
}

/**
 * Establece la suscripción en tiempo real a mensajes de un viaje intentando con authClient (userPool) y fallback a client (apiKey).
 */
export function subscribeToOrderMessages({ orderId, onMessage, onError }: SubscribeMessagesParams): { unsubscribe: () => void } {
    const aesKey = deriveKey(orderId);
    let currentSub: { unsubscribe: () => void } | null = null;
    let isUnsubscribed = false;

    const startSubscription = (useAuth: boolean) => {
        if (isUnsubscribed) return;

        const activeClient = useAuth ? authClient : client;
        const modeName = useAuth ? 'userPool' : 'apiKey';

        if (__DEV__) {
            console.log(`[chatMessagingService] Iniciando suscripción realtime para orderId: ${orderId} vía ${modeName}`);
        }

        try {
            const observable = activeClient.graphql({
                query: onCreateMessage,
                variables: { filter: { orderId: { eq: orderId } } },
            }) as { subscribe: (observer: { next: (val: unknown) => void; error: (err: unknown) => void }) => { unsubscribe: () => void } };

            currentSub = observable.subscribe({
                next: (response: unknown) => {
                    const res = response as GraphQLSubscriptionResponse;
                    const raw = res?.data?.onCreateMessage;
                    if (!raw) return;

                    // Blindaje de seguridad: validar que el mensaje pertenezca exactamente al orderId de la suscripción
                    if (raw.orderId !== orderId) {
                        if (__DEV__) {
                            console.warn(`[chatMessagingService] Ignorando mensaje recibido de canal ajeno. Esperado: ${orderId}, Recibido: ${raw.orderId}`);
                        }
                        return;
                    }

                    const isDriverMsg = raw.senderRole === 'DRIVER';
                    const plainText = (() => {
                        try { return decryptMessage(raw.content, raw.iv, aesKey); }
                        catch { return ''; }
                    })();

                    onMessage({
                        id: raw.id,
                        senderId: raw.senderId,
                        senderRole: raw.senderRole as 'DRIVER' | 'PASSENGER' | 'SYSTEM',
                        plainText,
                        createdAt: raw.createdAt,
                        status: 'SENT',
                    }, isDriverMsg);
                },
                error: (err: unknown) => {
                    if (__DEV__) {
                        console.warn(`[chatMessagingService] Error en suscripción realtime (${modeName}):`, err);
                    }
                    if (useAuth && !isUnsubscribed) {
                        if (__DEV__) {
                            console.log('[chatMessagingService] Falló suscripción userPool, ejecutando fallback a apiKey...');
                        }
                        if (currentSub) {
                            currentSub.unsubscribe();
                            currentSub = null;
                        }
                        startSubscription(false);
                    } else if (onError) {
                        onError(err);
                    }
                },
            });
        } catch (e: unknown) {
            if (__DEV__) {
                console.warn(`[chatMessagingService] Excepción al iniciar suscripción (${modeName}):`, e);
            }
            if (useAuth && !isUnsubscribed) {
                startSubscription(false);
            } else if (onError) {
                onError(e);
            }
        }
    };

    startSubscription(!orderId.startsWith('support-'));

    return {
        unsubscribe: () => {
            isUnsubscribed = true;
            if (currentSub) {
                currentSub.unsubscribe();
                currentSub = null;
            }
            if (__DEV__) {
                console.log(`[chatMessagingService] Suscripción realtime cancelada para orderId: ${orderId}`);
            }
        },
    };
}
