import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { useChatScreen } from '../useChatScreen';
import { sendDriverMessage } from '../../services/chatMessagingService';
import { Alert } from 'react-native';

jest.mock('../../services/chatMessagingService', () => ({
    sendDriverMessage: jest.fn(),
    fetchOrderMessages: jest.fn(() => Promise.resolve([])),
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

describe('useChatScreen hook', () => {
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
    });

    it('debe inicializar con input vacío e isSending en false', () => {
        renderer.create(React.createElement(TestComponent));
        expect(hookResult.inputText).toBe('');
        expect(hookResult.isSending).toBe(false);
    });

    it('no debe enviar si el texto está vacío', async () => {
        renderer.create(React.createElement(TestComponent));
        await act(async () => {
            await hookResult.handleSend();
        });
        expect(sendDriverMessage).not.toHaveBeenCalled();
    });

    it('debe enviar, limpiar el input al éxito y manejar isSending', async () => {
        (sendDriverMessage as jest.Mock).mockResolvedValueOnce({
            id: 'msg-1',
            plainText: 'Hola',
        });

        renderer.create(React.createElement(TestComponent));

        act(() => {
            hookResult.setInputText('Hola pasajero');
        });

        expect(hookResult.inputText).toBe('Hola pasajero');

        await act(async () => {
            await hookResult.handleSend();
        });

        expect(sendDriverMessage).toHaveBeenCalledWith({
            orderId: 'order-123',
            senderId: 'driver-456',
            text: 'Hola pasajero',
        });
        expect(hookResult.inputText).toBe('');
    });

    it('debe mostrar alerta de error si falla el envío', async () => {
        (sendDriverMessage as jest.Mock).mockRejectedValueOnce(new Error('NETWORK_ERROR'));

        renderer.create(React.createElement(TestComponent));

        act(() => {
            hookResult.setInputText('Fallo');
        });

        await act(async () => {
            await hookResult.handleSend();
        });

        expect(Alert.alert).toHaveBeenCalledWith(
            'Error de envío',
            'No pudimos enviar tu mensaje. Intenta nuevamente.'
        );
    });
});
