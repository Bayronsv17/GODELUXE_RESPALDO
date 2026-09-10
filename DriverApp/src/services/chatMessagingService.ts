import { fetchAuthSession, getCurrentUser } from 'aws-amplify/auth';
import { deriveKey, encryptMessage, decryptMessage } from './chatCryptoService';
import { useChatStore, ChatMessage } from '../store/useChatStore';
import { listDriverMessages, sendDriverSupportMessage, sendDriverTripMessage } from './driverApiService';

export interface SendMessageParams {
    orderId: string;
    senderId: string;
    text: string;
    clientMessageId?: string;
}

export interface FetchMessagesParams {
    orderId: string;
}

export interface SubscribeMessagesParams {
    orderId: string;
    onMessage: (message: ChatMessage, isDriverMsg: boolean) => void;
    onError?: (err: unknown) => void;
}

interface QueuedMessage {
    channelId: string;
    senderId: string;
    ownerSub: string;
    ownerSessionId: string;
    text: string;
    messageId: string;
    retryCount: number;
}

interface AuthenticatedChatOwner {
    ownerSub: string;
    sessionId: string;
}

class ChatSessionError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'ChatSessionError';
    }
}

const MAX_QUEUE_RETRIES = 5;
let offlineQueue: QueuedMessage[] = [];
let isProcessingQueue = false;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let queueGeneration = 0;

const getAuthenticatedChatOwner = async (): Promise<AuthenticatedChatOwner> => {
    try {
        const [session, currentUser] = await Promise.all([
            fetchAuthSession(),
            getCurrentUser(),
        ]);
        const token = session.tokens?.accessToken ?? session.tokens?.idToken;
        const payload = token?.payload as Record<string, unknown> | undefined;
        const tokenSub = typeof payload?.sub === 'string' ? payload.sub : '';
        const ownerSub = currentUser.userId?.trim();

        if (!token || !ownerSub || tokenSub !== ownerSub) {
            throw new ChatSessionError('CHAT_SESSION_REQUIRED: La sesion autenticada no es valida.');
        }

        const originJti = typeof payload?.origin_jti === 'string' ? payload.origin_jti : '';
        const authTime = typeof payload?.auth_time === 'number' || typeof payload?.auth_time === 'string'
            ? String(payload.auth_time)
            : '';
        const tokenJti = typeof payload?.jti === 'string' ? payload.jti : '';
        const issuedAt = typeof payload?.iat === 'number' || typeof payload?.iat === 'string'
            ? String(payload.iat)
            : '';
        const sessionId = originJti || authTime || tokenJti || issuedAt;
        if (!sessionId) {
            throw new ChatSessionError('CHAT_SESSION_REQUIRED: La sesion no tiene un identificador verificable.');
        }

        return {
            ownerSub,
            sessionId,
        };
    } catch (error) {
        if (error instanceof ChatSessionError) throw error;
        throw new ChatSessionError('CHAT_SESSION_REQUIRED: No hay una sesion autenticada para enviar el mensaje.');
    }
};

const assertOwnerAndChannel = (
    owner: AuthenticatedChatOwner,
    senderId: string,
    channelId: string,
) => {
    if (!senderId || senderId !== owner.ownerSub) {
        throw new ChatSessionError('CHAT_IDENTITY_CHANGED: El mensaje pertenece a otra identidad.');
    }
    if (!channelId) {
        throw new Error('INVALID_INPUT: El canal del mensaje es obligatorio');
    }
    if (channelId.startsWith('support-') && channelId !== `support-${owner.ownerSub}`) {
        throw new ChatSessionError('CHAT_CHANNEL_OWNER_MISMATCH: El canal de soporte pertenece a otra identidad.');
    }
};

const hasSameOwnerSession = (message: QueuedMessage, owner: AuthenticatedChatOwner) =>
    message.ownerSub === owner.ownerSub &&
    message.ownerSessionId === owner.sessionId;

const removeQueuedMessage = (message: QueuedMessage) => {
    if (offlineQueue[0] === message) {
        offlineQueue.shift();
        return;
    }
    offlineQueue = offlineQueue.filter(candidate => candidate !== message);
};

const addOwnedMessageToQueue = ({
    orderId,
    senderId,
    text,
    messageId,
}: SendMessageParams & { messageId: string }, owner: AuthenticatedChatOwner) => {
    assertOwnerAndChannel(owner, senderId, orderId);
    offlineQueue.push({
        channelId: orderId,
        senderId,
        ownerSub: owner.ownerSub,
        ownerSessionId: owner.sessionId,
        text,
        messageId,
        retryCount: 0,
    });
};

/**
 * Cancels pending retry timers and invalidates any in-flight queue worker.
 * Call this before signing out or replacing the authenticated identity.
 */
export function resetChatMessagingQueue(): number {
    const purgedCount = offlineQueue.length;
    queueGeneration += 1;
    offlineQueue = [];
    isProcessingQueue = false;
    if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
    }
    return purgedCount;
}

export async function enqueueDriverMessage({ orderId, senderId, text, messageId }: SendMessageParams & { messageId: string }): Promise<void> {
    const enqueueGeneration = queueGeneration;
    const owner = await getAuthenticatedChatOwner();
    if (enqueueGeneration !== queueGeneration) {
        throw new ChatSessionError('CHAT_QUEUE_RESET: La sesion cambio antes de encolar el mensaje.');
    }
    addOwnedMessageToQueue({ orderId, senderId, text, messageId }, owner);
    if (__DEV__) {
        void 0;
    }
    void processQueue();
}

async function processQueue() {
    if (isProcessingQueue || retryTimer || offlineQueue.length === 0) return;
    isProcessingQueue = true;
    const processingGeneration = queueGeneration;

    try {
        while (processingGeneration === queueGeneration && offlineQueue.length > 0) {
            const current = offlineQueue[0];
            let activeOwner: AuthenticatedChatOwner;
            try {
                activeOwner = await getAuthenticatedChatOwner();
            } catch {
                removeQueuedMessage(current);
                continue;
            }

            if (processingGeneration !== queueGeneration) return;
            if (!hasSameOwnerSession(current, activeOwner)) {
                removeQueuedMessage(current);
                continue;
            }

            try {
                const newMsg = await sendAuthenticatedDriverMessage({
                    orderId: current.channelId,
                    senderId: current.senderId,
                    text: current.text,
                    clientMessageId: current.messageId,
                }, activeOwner);

                if (processingGeneration !== queueGeneration) return;
                const ownerAfterSend = await getAuthenticatedChatOwner();
                if (processingGeneration !== queueGeneration) return;
                if (!hasSameOwnerSession(current, ownerAfterSend)) {
                    removeQueuedMessage(current);
                    continue;
                }

                useChatStore.getState().updateMessageId(current.channelId, current.messageId, newMsg.id, 'SENT');
                removeQueuedMessage(current);
                if (__DEV__) {
                    void 0;
                }
            } catch (error: unknown) {
                if (processingGeneration !== queueGeneration) return;

                let ownerAfterFailure: AuthenticatedChatOwner;
                try {
                    ownerAfterFailure = await getAuthenticatedChatOwner();
                } catch {
                    removeQueuedMessage(current);
                    continue;
                }
                if (processingGeneration !== queueGeneration) return;
                if (!hasSameOwnerSession(current, ownerAfterFailure)) {
                    removeQueuedMessage(current);
                    continue;
                }

                const errMsg = error instanceof Error ? error.message : JSON.stringify(error);
                if (__DEV__) {
                    void 0;
                }

                if (error instanceof ChatSessionError || errMsg.includes('FORBIDDEN') || errMsg.includes('No tienes permisos')) {
                    useChatStore.getState().updateMessageStatus(current.channelId, current.messageId, 'FAILED', current.retryCount, errMsg);
                    removeQueuedMessage(current);
                    continue;
                }

                current.retryCount += 1;
                if (current.retryCount > MAX_QUEUE_RETRIES) {
                    useChatStore.getState().updateMessageStatus(current.channelId, current.messageId, 'FAILED', current.retryCount, errMsg);
                    removeQueuedMessage(current);
                    continue;
                }

                const backoffDelay = Math.min(1000 * Math.pow(2, current.retryCount), 15000);
                useChatStore.getState().updateMessageStatus(current.channelId, current.messageId, 'PENDING', current.retryCount);
                retryTimer = setTimeout(() => {
                    retryTimer = null;
                    void processQueue();
                }, backoffDelay);
                return;
            }
        }
    } finally {
        if (processingGeneration === queueGeneration) {
            isProcessingQueue = false;
        }
    }
}

export async function retryFailedMessage(orderId: string, messageId: string, senderId: string, text: string): Promise<void> {
    const enqueueGeneration = queueGeneration;
    const owner = await getAuthenticatedChatOwner();
    if (enqueueGeneration !== queueGeneration) {
        throw new ChatSessionError('CHAT_QUEUE_RESET: La sesion cambio antes de reintentar el mensaje.');
    }
    addOwnedMessageToQueue({ orderId, senderId, text, messageId }, owner);
    useChatStore.getState().updateMessageStatus(orderId, messageId, 'PENDING', 0);
    void processQueue();
}

export async function sendDriverMessage({ orderId, senderId, text, clientMessageId }: SendMessageParams): Promise<ChatMessage> {
    const owner = await getAuthenticatedChatOwner();
    assertOwnerAndChannel(owner, senderId, orderId);
    return sendAuthenticatedDriverMessage({ orderId, senderId, text, clientMessageId }, owner);
}

async function sendAuthenticatedDriverMessage(
    { orderId, senderId, text, clientMessageId }: SendMessageParams,
    owner: AuthenticatedChatOwner,
): Promise<ChatMessage> {
    assertOwnerAndChannel(owner, senderId, orderId);
    const cleanText = text.trim();
    if (!cleanText) {
        throw new Error('INVALID_INPUT: El mensaje no puede estar vacio');
    }

    const aesKey = deriveKey(orderId);
    const { ciphertext, iv } = encryptMessage(cleanText, aesKey);
    const messageId = clientMessageId ?? `driver-message:${orderId}:${Date.now()}`;

    try {
        const raw = orderId.startsWith('support-')
            ? await sendDriverSupportMessage({
                content: ciphertext,
                iv,
                clientMessageId: messageId,
                idempotencyKey: messageId,
            })
            : await sendDriverTripMessage({
                orderId,
                content: ciphertext,
                iv,
                clientMessageId: messageId,
                idempotencyKey: messageId,
            });

        if (raw.orderId !== orderId || raw.senderId !== owner.ownerSub) {
            throw new ChatSessionError('CHAT_IDENTITY_CHANGED: El backend respondio para otra identidad o canal.');
        }

        return {
            id: raw.id,
            senderId: raw.senderId,
            senderRole: raw.senderRole as 'DRIVER' | 'PASSENGER' | 'SYSTEM',
            plainText: cleanText,
            createdAt: raw.createdAt || new Date().toISOString(),
            status: 'SENT',
        };
    } catch (error) {
        const errMsg = error instanceof Error ? error.message : JSON.stringify(error);
        if (__DEV__) {
            void 0;
        }

        if (error instanceof ChatSessionError) throw error;
        if (errMsg.includes('No tienes permisos') || errMsg.includes('Not Authorized to access order') || errMsg.includes('ajeno al viaje') || errMsg.includes('FORBIDDEN')) {
            throw new Error('FORBIDDEN: No tienes permisos para enviar mensajes en este viaje.');
        }

        throw new Error('NETWORK_ERROR: No pudimos enviar tu mensaje. Intenta nuevamente.');
    }
}

export async function fetchOrderMessages({ orderId }: FetchMessagesParams): Promise<ChatMessage[]> {
    const aesKey = deriveKey(orderId);

    const decryptAndMap = (raw: { id: string; orderId: string; senderId: string; senderRole: string; content: string; iv: string; createdAt: string }): ChatMessage => ({
        id: raw.id,
        senderId: raw.senderId,
        senderRole: raw.senderRole as 'DRIVER' | 'PASSENGER' | 'SYSTEM',
        plainText: decryptMessage(raw.content, raw.iv, aesKey),
        createdAt: raw.createdAt,
        status: 'SENT',
    });

    try {
        const messages = new Map<string, ChatMessage>();
        let nextToken: string | null = null;
        for (let pageNumber = 0; pageNumber < 100; pageNumber += 1) {
            const page = await listDriverMessages({ orderId, limit: 50, nextToken });
            for (const raw of page.items) {
                messages.set(raw.id, decryptAndMap(raw));
            }
            nextToken = page.nextToken;
            if (!nextToken) break;
        }
        if (nextToken) throw new Error('MESSAGE_HISTORY_PAGE_LIMIT_EXCEEDED');
        return [...messages.values()].sort((first, second) =>
            first.createdAt.localeCompare(second.createdAt) || first.id.localeCompare(second.id));
    } catch {
        if (__DEV__) {
            void 0;
        }
        throw new Error('NETWORK_ERROR: No pudimos cargar el historial de mensajes.');
    }
}

export function subscribeToOrderMessages({ orderId, onMessage, onError }: SubscribeMessagesParams): { unsubscribe: () => void } {
    let stopped = false;
    let polling = false;
    const seen = new Set(
        (useChatStore.getState().messagesByOrder[orderId] ?? []).map(message => message.id),
    );
    const poll = async () => {
        if (stopped || polling) return;
        polling = true;
        try {
            const messages = await fetchOrderMessages({ orderId });
            if (stopped) return;
            for (const message of messages) {
                if (seen.has(message.id)) continue;
                seen.add(message.id);
                onMessage(message, message.senderRole === 'DRIVER');
            }
        } catch (error) {
            if (!stopped) onError?.(error);
        } finally {
            polling = false;
        }
    };
    void poll();
    const interval = setInterval(() => void poll(), 2000);

    return {
        unsubscribe: () => {
            stopped = true;
            clearInterval(interval);
        },
    };
}
