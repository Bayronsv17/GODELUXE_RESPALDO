import { sendPassengerMessage } from './amplifyDataService';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  updateMessageId,
  updateMessageStatus,
  type ChatMessage,
} from '../store/useChatStore';
import type { MessageSenderRole } from './amplifyDataService';

interface QueuedMessage {
  orderId: string;
  senderId: string;
  senderRole: MessageSenderRole;
  text: string;
  messageId: string;
  retryCount: number;
}

interface EnqueuePassengerMessageParams {
  orderId: string;
  senderId: string;
  senderRole?: MessageSenderRole;
  text: string;
  messageId: string;
}

type QueueEventType = 'FORBIDDEN' | 'NETWORK_FAILED';

interface QueueEvent {
  orderId: string;
  messageId: string;
  type: QueueEventType;
  retryCount: number;
}

type QueueListener = (event: QueueEvent) => void;

const MAX_RETRIES = 5;
const MAX_BACKOFF_DELAY_MS = 15000;
const CHAT_QUEUE_STORAGE_KEY = 'godeluxe_chat_offline_queue_v1';

const offlineQueue: QueuedMessage[] = [];
const queueListeners = new Set<QueueListener>();

let isProcessingQueue = false;
let hasHydratedQueue = false;

const persistOfflineQueue = async (): Promise<void> => {
  try {
    await AsyncStorage.setItem(CHAT_QUEUE_STORAGE_KEY, JSON.stringify(offlineQueue));
  } catch {
    // Queue cache persistence failures should not break send attempts.
  }
};

const hydrateOfflineQueue = async (): Promise<void> => {
  if (hasHydratedQueue) {
    return;
  }

  try {
    const rawValue = await AsyncStorage.getItem(CHAT_QUEUE_STORAGE_KEY);
    if (!rawValue) {
      hasHydratedQueue = true;
      return;
    }

    const parsedQueue = JSON.parse(rawValue) as QueuedMessage[];
    if (Array.isArray(parsedQueue) && parsedQueue.length > 0) {
      parsedQueue.forEach((item) => {
        if (
          item &&
          typeof item.orderId === 'string' &&
          typeof item.senderId === 'string' &&
          typeof item.text === 'string' &&
          typeof item.messageId === 'string' &&
          typeof item.retryCount === 'number'
        ) {
          offlineQueue.push({
            ...item,
            senderRole:
              item.senderRole === 'DRIVER' || item.senderRole === 'PROVIDER'
                ? item.senderRole
                : 'PASSENGER',
          });
        }
      });
    }
  } catch {
    // Ignore hydration errors and proceed with empty in-memory queue.
  }

  hasHydratedQueue = true;
};

const getErrorMessage = (error: unknown): string => {
  if (error instanceof Error) {
    return error.message;
  }

  try {
    return JSON.stringify(error);
  } catch {
    return 'unknown-error';
  }
};

const isForbiddenError = (message: string): boolean => {
  const normalized = message.toLowerCase();
  return normalized.includes('forbidden') || normalized.includes('not authorized') || normalized.includes('no tienes permisos');
};

const emitQueueEvent = (event: QueueEvent): void => {
  queueListeners.forEach((listener) => {
    listener(event);
  });
};

const computeBackoffDelay = (retryCount: number): number => {
  const delay = 1000 * Math.pow(2, Math.max(0, retryCount - 1));
  return Math.min(delay, MAX_BACKOFF_DELAY_MS);
};

const processQueue = async (): Promise<void> => {
  await hydrateOfflineQueue();

  if (isProcessingQueue || offlineQueue.length === 0) {
    return;
  }

  isProcessingQueue = true;

  while (offlineQueue.length > 0) {
    const currentMessage = offlineQueue[0];

    try {
      const createdMessage = await sendPassengerMessage({
        orderId: currentMessage.orderId,
        text: currentMessage.text,
        senderRole: currentMessage.senderRole,
      });

      updateMessageId(
        currentMessage.orderId,
        currentMessage.messageId,
        createdMessage.id,
        'SENT',
        createdMessage.createdAt,
      );

      offlineQueue.shift();
      await persistOfflineQueue();
      continue;
    } catch (error) {
      const errorMessage = getErrorMessage(error);

      if (isForbiddenError(errorMessage)) {
        updateMessageStatus(
          currentMessage.orderId,
          currentMessage.messageId,
          'FAILED',
          currentMessage.retryCount,
        );

        emitQueueEvent({
          orderId: currentMessage.orderId,
          messageId: currentMessage.messageId,
          type: 'FORBIDDEN',
          retryCount: currentMessage.retryCount,
        });

        offlineQueue.shift();
        await persistOfflineQueue();
        continue;
      }

      currentMessage.retryCount += 1;

      if (currentMessage.retryCount > MAX_RETRIES) {
        updateMessageStatus(
          currentMessage.orderId,
          currentMessage.messageId,
          'FAILED',
          currentMessage.retryCount,
        );

        emitQueueEvent({
          orderId: currentMessage.orderId,
          messageId: currentMessage.messageId,
          type: 'NETWORK_FAILED',
          retryCount: currentMessage.retryCount,
        });

        offlineQueue.shift();
        await persistOfflineQueue();
        continue;
      }

      updateMessageStatus(
        currentMessage.orderId,
        currentMessage.messageId,
        'PENDING',
        currentMessage.retryCount,
      );

      const backoffDelay = computeBackoffDelay(currentMessage.retryCount);
      await persistOfflineQueue();
      isProcessingQueue = false;
      setTimeout(() => {
        void processQueue();
      }, backoffDelay);
      return;
    }
  }

  isProcessingQueue = false;
};

export const enqueuePassengerMessage = async ({
  orderId,
  senderId,
  senderRole = 'PASSENGER',
  text,
  messageId,
}: EnqueuePassengerMessageParams): Promise<void> => {
  await hydrateOfflineQueue();

  const alreadyQueued = offlineQueue.some((message) => message.messageId === messageId);
  if (alreadyQueued) {
    return;
  }

  offlineQueue.push({
    orderId,
    senderId,
    senderRole,
    text,
    messageId,
    retryCount: 0,
  });
  await persistOfflineQueue();

  void processQueue();
};

export const retryFailedMessage = async (
  orderId: string,
  messageId: string,
  senderId: string,
  text: string,
  senderRole: MessageSenderRole = 'PASSENGER',
): Promise<void> => {
  updateMessageStatus(orderId, messageId, 'PENDING', 0);
  await enqueuePassengerMessage({
    orderId,
    senderId,
    senderRole,
    text,
    messageId,
  });
};

export const subscribeChatQueueEvents = (listener: QueueListener): (() => void) => {
  queueListeners.add(listener);

  return () => {
    queueListeners.delete(listener);
  };
};

export const __resetChatQueueForTests = (): void => {
  offlineQueue.splice(0, offlineQueue.length);
  isProcessingQueue = false;
  hasHydratedQueue = true;
};

void hydrateOfflineQueue().then(() => {
  void processQueue();
});

export const mapServerMessageToChatMessage = (
  message: {
    id: string;
    senderId: string;
    senderRole: 'PASSENGER' | 'DRIVER' | 'PROVIDER';
    plaintext: string;
    createdAt: string;
  },
): ChatMessage | null => {
  if (message.senderRole !== 'PASSENGER' && message.senderRole !== 'DRIVER' && message.senderRole !== 'PROVIDER') {
    return null;
  }

  return {
    id: message.id,
    senderId: message.senderId,
    senderRole: message.senderRole,
    plainText: message.plaintext,
    createdAt: message.createdAt,
    status: 'SENT',
    retryCount: 0,
  };
};
