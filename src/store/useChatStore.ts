import { createStore } from 'zustand/vanilla';
import AsyncStorage from '@react-native-async-storage/async-storage';

export type ChatDeliveryStatus = 'PENDING' | 'SENT' | 'FAILED';

export interface ChatMessage {
  id: string;
  senderId: string;
  // Client app only sends PASSENGER; incoming stream can include DRIVER/PROVIDER.
  senderRole: 'PASSENGER' | 'DRIVER' | 'PROVIDER';
  plainText: string;
  createdAt: string;
  status?: ChatDeliveryStatus;
  retryCount?: number;
}

export interface ChatStore {
  activeChatId: string | null;
  unreadByOrderId: Record<string, number>;
  messagesByOrderId: Record<string, ChatMessage[]>;
  setActiveChatId: (orderId: string | null) => void;
  incrementUnread: (orderId: string) => void;
  incrementUnreadBy: (orderId: string, amount: number) => void;
  resetUnread: (orderId: string) => void;
  clearAllUnread: () => void;
  setOrderMessages: (orderId: string, messages: ChatMessage[]) => void;
  upsertMessage: (orderId: string, message: ChatMessage) => void;
  updateMessageStatus: (
    orderId: string,
    messageId: string,
    status: ChatDeliveryStatus,
    retryCount: number,
  ) => void;
  updateMessageId: (
    orderId: string,
    oldId: string,
    newId: string,
    status: ChatDeliveryStatus,
    createdAt?: string,
  ) => void;
}

const CHAT_MESSAGES_STORAGE_KEY = 'godeluxe_chat_messages_v1';

const getMessageTime = (value: string): number => {
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? Number.POSITIVE_INFINITY : time;
};

const sortChatMessages = (messages: ChatMessage[]): ChatMessage[] =>
  [...messages].sort((a, b) => {
    const timeDiff = getMessageTime(a.createdAt) - getMessageTime(b.createdAt);
    if (timeDiff !== 0) return timeDiff;
    return a.id.localeCompare(b.id);
  });

const dedupeMessagesById = (messages: ChatMessage[]): ChatMessage[] => {
  const byId = new Map<string, ChatMessage>();
  messages.forEach((message) => {
    byId.set(message.id, message);
  });

  return sortChatMessages(Array.from(byId.values()));
};

const dedupeMessagesRecord = (
  record: Record<string, ChatMessage[]>,
): Record<string, ChatMessage[]> => {
  const nextRecord: Record<string, ChatMessage[]> = {};
  Object.entries(record).forEach(([orderId, messages]) => {
    nextRecord[orderId] = dedupeMessagesById(messages);
  });

  return nextRecord;
};

const persistChatMessages = async (messagesByOrderId: Record<string, ChatMessage[]>): Promise<void> => {
  try {
    await AsyncStorage.setItem(CHAT_MESSAGES_STORAGE_KEY, JSON.stringify(messagesByOrderId));
  } catch {
    // Cache persistence errors should not block chat UX.
  }
};

export const chatStore = createStore<ChatStore>((set) => ({
  activeChatId: null,
  unreadByOrderId: {},
  messagesByOrderId: {},
  setActiveChatId: (orderId) => set({ activeChatId: orderId }),
  incrementUnread: (orderId) =>
    set((state) => ({
      unreadByOrderId: {
        ...state.unreadByOrderId,
        [orderId]: (state.unreadByOrderId[orderId] ?? 0) + 1,
      },
    })),
  incrementUnreadBy: (orderId, amount) =>
    set((state) => {
      const safeAmount = Number.isFinite(amount) ? Math.max(0, Math.floor(amount)) : 0;
      if (safeAmount <= 0) return state;

      return {
        unreadByOrderId: {
          ...state.unreadByOrderId,
          [orderId]: (state.unreadByOrderId[orderId] ?? 0) + safeAmount,
        },
      };
    }),
  resetUnread: (orderId) =>
    set((state) => {
      if (!state.unreadByOrderId[orderId]) return state;
      return {
        unreadByOrderId: {
          ...state.unreadByOrderId,
          [orderId]: 0,
        },
      };
    }),
  clearAllUnread: () => set({ unreadByOrderId: {} }),
  setOrderMessages: (orderId, messages) =>
    set((state) => ({
      messagesByOrderId: {
        ...state.messagesByOrderId,
        [orderId]: dedupeMessagesById(messages),
      },
    })),
  upsertMessage: (orderId, message) =>
    set((state) => {
      const currentMessages = state.messagesByOrderId[orderId] ?? [];
      const existingIndex = currentMessages.findIndex((item) => item.id === message.id);

      if (existingIndex === -1) {
        return {
          messagesByOrderId: {
            ...state.messagesByOrderId,
            [orderId]: dedupeMessagesById([...currentMessages, message]),
          },
        };
      }

      const nextMessages = [...currentMessages];
      nextMessages[existingIndex] = {
        ...nextMessages[existingIndex],
        ...message,
      };

      return {
        messagesByOrderId: {
          ...state.messagesByOrderId,
          [orderId]: dedupeMessagesById(nextMessages),
        },
      };
    }),
  updateMessageStatus: (orderId, messageId, status, retryCount) =>
    set((state) => {
      const currentMessages = state.messagesByOrderId[orderId] ?? [];
      const nextMessages = currentMessages.map((message) =>
        message.id === messageId
          ? {
              ...message,
              status,
              retryCount,
            }
          : message,
      );

      return {
        messagesByOrderId: {
          ...state.messagesByOrderId,
          [orderId]: dedupeMessagesById(nextMessages),
        },
      };
    }),
  updateMessageId: (orderId, oldId, newId, status, createdAt) =>
    set((state) => {
      const currentMessages = state.messagesByOrderId[orderId] ?? [];
      const nextMessages = dedupeMessagesById(
        currentMessages.map((message) =>
          message.id === oldId
            ? {
                ...message,
                id: newId,
                status,
                ...(createdAt ? { createdAt } : null),
              }
            : message,
        ),
      );

      return {
        messagesByOrderId: {
          ...state.messagesByOrderId,
          [orderId]: dedupeMessagesById(nextMessages),
        },
      };
    }),
}));

let lastPersistedSnapshot = '';
chatStore.subscribe((state) => {
  const snapshot = JSON.stringify(state.messagesByOrderId);
  if (snapshot === lastPersistedSnapshot) {
    return;
  }

  lastPersistedSnapshot = snapshot;
  void persistChatMessages(state.messagesByOrderId);
});

export const setActiveChatId = (orderId: string | null): void => {
  chatStore.getState().setActiveChatId(orderId);
};

export const incrementUnread = (orderId: string): void => {
  chatStore.getState().incrementUnread(orderId);
};

export const incrementUnreadBy = (orderId: string, amount: number): void => {
  chatStore.getState().incrementUnreadBy(orderId, amount);
};

export const resetUnread = (orderId: string): void => {
  chatStore.getState().resetUnread(orderId);
};

export const setOrderMessages = (orderId: string, messages: ChatMessage[]): void => {
  chatStore.getState().setOrderMessages(orderId, messages);
};

export const upsertChatMessage = (orderId: string, message: ChatMessage): void => {
  chatStore.getState().upsertMessage(orderId, message);
};

export const updateMessageStatus = (
  orderId: string,
  messageId: string,
  status: ChatDeliveryStatus,
  retryCount: number,
): void => {
  chatStore.getState().updateMessageStatus(orderId, messageId, status, retryCount);
};

export const updateMessageId = (
  orderId: string,
  oldId: string,
  newId: string,
  status: ChatDeliveryStatus,
  createdAt?: string,
): void => {
  chatStore.getState().updateMessageId(orderId, oldId, newId, status, createdAt);
};

export const hydrateChatMessagesCache = async (): Promise<void> => {
  try {
    const rawValue = await AsyncStorage.getItem(CHAT_MESSAGES_STORAGE_KEY);
    if (!rawValue) {
      return;
    }

    const parsed = JSON.parse(rawValue) as Record<string, ChatMessage[]>;
    if (!parsed || typeof parsed !== 'object') {
      return;
    }

    const dedupedParsed = dedupeMessagesRecord(parsed);

    chatStore.setState((state) => {
      const mergedMessagesByOrderId: Record<string, ChatMessage[]> = {
        ...state.messagesByOrderId,
      };

      Object.entries(dedupedParsed).forEach(([orderId, messages]) => {
        const currentMessages = mergedMessagesByOrderId[orderId] ?? [];
        mergedMessagesByOrderId[orderId] = dedupeMessagesById([
          ...currentMessages,
          ...messages,
        ]);
      });

      return {
        ...state,
        messagesByOrderId: mergedMessagesByOrderId,
      };
    });
    lastPersistedSnapshot = JSON.stringify(dedupedParsed);
  } catch {
    // Ignore cache hydration errors and continue with network flow.
  }
};
