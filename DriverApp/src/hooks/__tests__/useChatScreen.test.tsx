import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { useChatScreen } from '../useChatScreen';
import { enqueueDriverMessage, retryFailedMessage } from '../../services/chatMessagingService';
import { Alert } from 'react-native';

jest.mock('../../services/chatMessagingService', () => ({
    enqueueDriverMessage: jest.fn(),
    retryFailedMessage: jest.fn(),
    fetchOrderMessages: jest.fn(() => Promise.resolve([])),
    subscribeToOrderMessages: jest.fn(() => ({ unsubscribe: jest.fn() })),
}));

jest.mock('react-i18next', () => ({
    useTranslation: () => ({ i18n: { language: 'es' } }),
}));

jest.mock('../../store/useChatStore', () => {
    const actualStore = {
        messagesByOrder: {},
        addMessage: jest.fn(),
        setMessages: jest.fn(),
        markLoaded: jest.fn(),
        isLoaded: jest.fn(() => true),
    };
    const useChatStoreMock: any = () => actualStore;
    useChatStoreMock.getState = () => ({
        setActiveChat: jest.fn(),
        markRead: jest.fn(),
    });
    return { useChatStore: useChatStoreMock };
});

jest.spyOn(Alert, 'alert');

describe('useChatScreen hook - Cola Offline y Reintentos', () => {
    let hookResult: any;

    const TestComponent = () => {
        hookResult = useChatScreen({
            orderId: 'order-123',
            driver: { userId: 'driver-456' } as any,
        });
        return null;
    };

    beforeEach(() => {
        jest.clearAllMocks();
        hookResult = null;
    });

    it('debe inicializar con input vacío e isSending en false', () => {
        act(() => {
            renderer.create(<TestComponent />);
        });
        expect(hookResult.inputText).toBe('');
        expect(hookResult.isSending).toBe(false);
    });

    it('no debe encolar si el texto está vacío', async () => {
        act(() => {
            renderer.create(<TestComponent />);
        });
        await act(async () => {
            await hookResult.handleSend();
        });
        expect(enqueueDriverMessage).not.toHaveBeenCalled();
    });

    it('debe encolar mensaje optimista con estado PENDING y limpiar input', async () => {
        (enqueueDriverMessage as jest.Mock).mockResolvedValueOnce(undefined);

        act(() => {
            renderer.create(<TestComponent />);
        });

        act(() => {
            hookResult.setInputText('Hola pasajero');
        });

        expect(hookResult.inputText).toBe('Hola pasajero');

        await act(async () => {
            await hookResult.handleSend();
        });

        expect(enqueueDriverMessage).toHaveBeenCalledTimes(1);
        expect(enqueueDriverMessage).toHaveBeenCalledWith({
            orderId: 'order-123',
            senderId: 'driver-456',
            text: 'Hola pasajero',
            messageId: expect.stringContaining('temp-'),
        });
        expect(hookResult.inputText).toBe('');
    });

    it('debe invocar retryFailedMessage al reintentar un mensaje FAILED', async () => {
        act(() => {
            renderer.create(<TestComponent />);
        });

        const failedMsg: any = {
            id: 'msg-err',
            plainText: 'Fallo',
            status: 'FAILED',
        };

        await act(async () => {
            await hookResult.handleRetry(failedMsg);
        });

        expect(retryFailedMessage).toHaveBeenCalledWith(
            'order-123',
            'msg-err',
            'driver-456',
            'Fallo'
        );
    });
});
