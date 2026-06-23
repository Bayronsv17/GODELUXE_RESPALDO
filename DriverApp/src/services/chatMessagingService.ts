import { authClient } from './amplifyConfig';
import { createMessage, sendSecureChatMessage } from '../graphql/mutations';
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

interface GraphQLMutationResponse {
    data?: {
        createMessage?: {
            id: string;
            orderId: string;
            senderId: string;
            senderRole: string;
            content: string;
            iv: string;
            createdAt: string;
        };
        sendSecureChatMessage?: {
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

export async function enqueueDriverMessage({ orderId, senderId, text, messageId }: SendMessageParams & { messageId: string }): Promise<void> {
    offlineQueue.push({ orderId, senderId, text, messageId, retryCount: 0 });
    if (__DEV__) {
        console.log(`[chatMessagingService] Mensaje encolado en offlineQueue (Total: ${offlineQueue.length}). ID: ${messageId}`);
    }
    processQueue();
}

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
                console.log(`[chatMessagingService] Mensaje encolado enviado. ID original: ${current.messageId} -> Nuevo ID: ${newMsg.id}`);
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
            const maxRetries = 5;

            if (current.retryCount > maxRetries) {
                if (__DEV__) {
                    console.error(`[chatMessagingService] Maximo de reintentos alcanzado para ID: ${current.messageId}. Marcando FAILED.`);
                }
                useChatStore.getState().updateMessageStatus(current.orderId, current.messageId, 'FAILED', current.retryCount);
                offlineQueue.shift();
            } else {
                const backoffDelay = Math.min(1000 * Math.pow(2, current.retryCount), 15000);
                if (__DEV__) {
                    console.log(`[chatMessagingService] Reintento #${current.retryCount} en ${backoffDelay}ms para ID: ${current.messageId}`);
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

export async function retryFailedMessage(orderId: string, messageId: string, senderId: string, text: string): Promise<void> {
    useChatStore.getState().updateMessageStatus(orderId, messageId, 'PENDING', 0);
    enqueueDriverMessage({ orderId, senderId, text, messageId });
}

export async function sendDriverMessage({ orderId, senderId, text }: SendMessageParams): Promise<ChatMessage> {
    if (!senderId) {
        throw new Error('UNAUTHORIZED: Usuario no autenticado localmente');
    }
    const cleanText = text.trim();
    if (!cleanText) {
        throw new Error('INVALID_INPUT: El mensaje no puede estar vacio');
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

        const timeoutPromise = new Promise((_, reject) =>
            setTimeout(() => reject(new Error('TIMEOUT: Mutation timed out')), 2500)
        );

        const response: any = await Promise.race([graphqlCall, timeoutPromise]);
        const raw = response?.data?.sendSecureChatMessage;

        if (!raw || !raw.id) {
            throw new Error('NETWORK_ERROR: Mutacion segura no disponible.');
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
            console.warn('[chatMessagingService] Fallo en mutacion segura:', errMsg);
        }

        if (errMsg.includes('No tienes permisos') || errMsg.includes('Not Authorized to access order') || errMsg.includes('ajeno al viaje') || errMsg.includes('FORBIDDEN')) {
            throw new Error('FORBIDDEN: No tienes permisos para enviar mensajes en este viaje.');
        }

        if (!errMsg.includes('FieldUndefined') && !errMsg.includes('Cannot query field sendSecureChatMessage')) {
            throw new Error('NETWORK_ERROR: No pudimos enviar tu mensaje. Intenta nuevamente.');
        }

        try {
            const fallbackResponse = await authClient.graphql({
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
            }) as GraphQLMutationResponse;

            const raw = fallbackResponse?.data?.createMessage;
            if (!raw?.id) {
                throw new Error('NETWORK_ERROR: Respuesta vacia de createMessage.');
            }

            return {
                id: raw.id,
                senderId: raw.senderId || senderId,
                senderRole: raw.senderRole as 'DRIVER' | 'PASSENGER' | 'SYSTEM',
                plainText: cleanText,
                createdAt: raw.createdAt || new Date().toISOString(),
                status: 'SENT',
            };
        } catch (fallbackError: unknown) {
            const fallbackErrMsg = fallbackError instanceof Error ? fallbackError.message : JSON.stringify(fallbackError);
            if (__DEV__) {
                console.warn('[chatMessagingService] Fallo en createMessage con Cognito:', fallbackErrMsg);
            }
            if (fallbackErrMsg.includes('Unauthorized') || fallbackErrMsg.includes('Not Authorized') || fallbackErrMsg.includes('FORBIDDEN')) {
                throw new Error('FORBIDDEN: No tienes permisos para enviar mensajes en este viaje.');
            }
            throw new Error('NETWORK_ERROR: No pudimos enviar tu mensaje. Intenta nuevamente.');
        }
    }
}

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

    try {
        const queryCall = authClient.graphql({
            query: messagesByOrderId,
            variables: { orderId, limit: 200, sortDirection: 'ASC' },
        });

        const timeoutPromise = new Promise((_, reject) =>
            setTimeout(() => reject(new Error('TIMEOUT: Query timed out')), 2500)
        );

        const response: any = await Promise.race([queryCall, timeoutPromise]);
        const res = response as GraphQLQueryResponse;
        const items = res?.data?.messagesByOrderId?.items ?? [];
        return items.map(decryptAndMap);
    } catch (error: unknown) {
        if (__DEV__) {
            console.warn('[chatMessagingService] Fallo al cargar historial con authClient:', error);
        }
        throw new Error('NETWORK_ERROR: No pudimos cargar el historial de mensajes.');
    }
}

export function subscribeToOrderMessages({ orderId, onMessage, onError }: SubscribeMessagesParams): { unsubscribe: () => void } {
    const aesKey = deriveKey(orderId);
    let currentSub: { unsubscribe: () => void } | null = null;
    let isUnsubscribed = false;

    const startSubscription = () => {
        if (isUnsubscribed) return;

        if (__DEV__) {
            console.log(`[chatMessagingService] Iniciando suscripcion realtime para orderId: ${orderId} via userPool`);
        }

        try {
            const observable = authClient.graphql({
                query: onCreateMessage,
                variables: { filter: { orderId: { eq: orderId } } },
            }) as { subscribe: (observer: { next: (val: unknown) => void; error: (err: unknown) => void }) => { unsubscribe: () => void } };

            currentSub = observable.subscribe({
                next: (response: unknown) => {
                    const res = response as GraphQLSubscriptionResponse;
                    const raw = res?.data?.onCreateMessage;
                    if (!raw) return;

                    if (raw.orderId !== orderId) {
                        if (__DEV__) {
                            console.warn(`[chatMessagingService] Ignorando mensaje de canal ajeno. Esperado: ${orderId}, Recibido: ${raw.orderId}`);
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
                        console.warn('[chatMessagingService] Error en suscripcion realtime (userPool):', err);
                    }
                    onError?.(err);
                },
            });
        } catch (e: unknown) {
            if (__DEV__) {
                console.warn('[chatMessagingService] Excepcion al iniciar suscripcion (userPool):', e);
            }
            onError?.(e);
        }
    };

    startSubscription();

    return {
        unsubscribe: () => {
            isUnsubscribed = true;
            if (currentSub) {
                currentSub.unsubscribe();
                currentSub = null;
            }
            if (__DEV__) {
                console.log(`[chatMessagingService] Suscripcion realtime cancelada para orderId: ${orderId}`);
            }
        },
    };
}
