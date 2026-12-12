jest.mock('../src/services/amplifyDataService', () => ({
  sendPassengerMessage: jest.fn(),
}));

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
}));

jest.mock('../src/store/useChatStore', () => ({
  updateMessageId: jest.fn(),
  updateMessageStatus: jest.fn(),
}));

import { sendPassengerMessage } from '../src/services/amplifyDataService';
import { updateMessageId, updateMessageStatus } from '../src/store/useChatStore';
import {
  enqueuePassengerMessage,
  retryFailedMessage,
  subscribeChatQueueEvents,
  __resetChatQueueForTests,
} from '../src/services/chatMessagingService';

const mockedSendPassengerMessage = jest.mocked(sendPassengerMessage);
const mockedUpdateMessageId = jest.mocked(updateMessageId);
const mockedUpdateMessageStatus = jest.mocked(updateMessageStatus);

describe('chatMessagingService', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    jest.useFakeTimers();
    __resetChatQueueForTests();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('conciliates optimistic id on successful send', async () => {
    mockedSendPassengerMessage.mockResolvedValueOnce({
      id: 'msg-1',
      orderId: 'order-1',
      senderId: 'user-1',
      senderRole: 'PASSENGER',
      content: 'enc',
      iv: 'iv',
      createdAt: '2026-05-16T00:00:00.000Z',
      updatedAt: '2026-05-16T00:00:00.000Z',
    });

    await enqueuePassengerMessage({
      orderId: 'order-1',
      senderId: 'user-1',
      text: 'hola',
      messageId: 'temp-1',
    });

    await Promise.resolve();

    expect(mockedUpdateMessageId).toHaveBeenCalledWith('order-1', 'temp-1', 'msg-1', 'SENT');
  });

  it('marks failed and emits FORBIDDEN event on permission error', async () => {
    mockedSendPassengerMessage.mockRejectedValueOnce(new Error('FORBIDDEN'));
    const listener = jest.fn();
    const unsubscribe = subscribeChatQueueEvents(listener);

    await enqueuePassengerMessage({
      orderId: 'order-2',
      senderId: 'user-2',
      text: 'denied',
      messageId: 'temp-2',
    });

    await Promise.resolve();

    expect(mockedUpdateMessageStatus).toHaveBeenCalledWith('order-2', 'temp-2', 'FAILED', 0);
    expect(listener).toHaveBeenCalledWith({
      orderId: 'order-2',
      messageId: 'temp-2',
      type: 'FORBIDDEN',
      retryCount: 0,
    });

    unsubscribe();
  });

  it('forwards senderRole when queueing a driver message', async () => {
    mockedSendPassengerMessage.mockResolvedValueOnce({
      id: 'msg-driver',
      orderId: 'order-driver',
      senderId: 'driver-user',
      senderRole: 'DRIVER',
      content: 'enc-driver',
      iv: 'iv',
      createdAt: '2026-05-16T00:00:00.000Z',
      updatedAt: '2026-05-16T00:00:00.000Z',
    });

    await enqueuePassengerMessage({
      orderId: 'order-driver',
      senderId: 'driver-user',
      senderRole: 'DRIVER',
      text: 'llego en 2 min',
      messageId: 'temp-driver',
    });

    await Promise.resolve();

    expect(mockedSendPassengerMessage).toHaveBeenCalledWith({
      orderId: 'order-driver',
      text: 'llego en 2 min',
      senderRole: 'DRIVER',
    });
  });

  it('retries with exponential backoff and keeps message as PENDING before max retries', async () => {
    mockedSendPassengerMessage
      .mockRejectedValueOnce(new Error('Network down'))
      .mockResolvedValueOnce({
        id: 'msg-retried',
        orderId: 'order-3',
        senderId: 'user-3',
        senderRole: 'PASSENGER',
        content: 'enc',
        iv: 'iv',
        createdAt: '2026-05-16T00:00:00.000Z',
        updatedAt: '2026-05-16T00:00:00.000Z',
      });

    await enqueuePassengerMessage({
      orderId: 'order-3',
      senderId: 'user-3',
      text: 'retry me',
      messageId: 'temp-3',
    });

    await Promise.resolve();

    expect(mockedUpdateMessageStatus).toHaveBeenCalledWith('order-3', 'temp-3', 'PENDING', 1);

    jest.advanceTimersByTime(1000);
    jest.runOnlyPendingTimers();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(mockedSendPassengerMessage).toHaveBeenCalled();
  });

  it('supports manual retry helper', async () => {
    mockedSendPassengerMessage.mockResolvedValueOnce({
      id: 'msg-4',
      orderId: 'order-4',
      senderId: 'user-4',
      senderRole: 'PASSENGER',
      content: 'enc',
      iv: 'iv',
      createdAt: '2026-05-16T00:00:00.000Z',
      updatedAt: '2026-05-16T00:00:00.000Z',
    });

    await retryFailedMessage('order-4', 'temp-4', 'user-4', 'retry');

    await Promise.resolve();

    expect(mockedUpdateMessageStatus).toHaveBeenCalledWith('order-4', 'temp-4', 'PENDING', 0);
    expect(mockedUpdateMessageId).toHaveBeenCalledWith('order-4', 'temp-4', 'msg-4', 'SENT');
  });
});
