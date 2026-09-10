import { useEffect } from 'react';
import { subscribeToOrderMessages } from '../services/chatMessagingService';
import { useChatStore } from '../store/useChatStore';

export const useDriverChatSync = (activeOrderId?: string | null, driverId?: string) => {
  useEffect(() => {
    if (!activeOrderId) return;
    return subscribeToOrderMessages({
      orderId: activeOrderId,
      onMessage: (message, isDriverMessage) => {
        useChatStore.getState().addMessage(activeOrderId, message, isDriverMessage);
      },
    }).unsubscribe;
  }, [activeOrderId]);

  useEffect(() => {
    if (!driverId) return;
    const supportChannelId = `support-${driverId}`;
    return subscribeToOrderMessages({
      orderId: supportChannelId,
      onMessage: (message, isDriverMessage) => {
        useChatStore.getState().addMessage(supportChannelId, message, isDriverMessage);
      },
    }).unsubscribe;
  }, [driverId]);
};
