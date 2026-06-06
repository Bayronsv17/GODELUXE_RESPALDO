declare const process: any;
import { sendDriverMessage, enqueueDriverMessage, retryFailedMessage } from '../chatMessagingService';
import { client, authClient } from '../amplifyConfig';
import { useChatStore } from '../../store/useChatStore';

jest.mock('../amplifyConfig', () => ({
    client: { graphql: jest.fn() },
    authClient: { graphql: jest.fn() },
}));

jest.mock('../chatCryptoService', () => ({
    deriveKey: jest.fn(() => 'mock-aes-key'),
    encryptMessage: jest.fn((text: string) => ({ ciphertext: `encrypted-${text}`, iv: 'mock-iv' })),
    decryptMessage: jest.fn((ciphertext: string) => ciphertext.replace('encrypted-', '')),
}));

jest.mock('../../store/useChatStore', () => {
    const actualStore = {
        updateMessageId: jest.fn(),
        updateMessageStatus: jest.fn(),
    };
    return {
        useChatStore: {
            getState: () => actualStore,
        },
    };
});

describe('chatMessagingService - sendDriverMessage y Cola Offline', () => {
    const defaultParams = {
        orderId: 'order-123',
        senderId: 'driver-456',
        text: 'Hola pasajero',
    };

    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('debe enviar exitosamente por sendSecureChatMessage (userPool) y retornar estado SENT', async () => {
        (authClient.graphql as jest.Mock).mockResolvedValueOnce({
            data: {
                sendSecureChatMessage: {
                    id: 'msg-1',
                    orderId: 'order-123',
                    senderId: 'driver-456',
                    senderRole: 'DRIVER',
                    content: 'encrypted-Hola pasajero',
                    iv: 'mock-iv',
                    createdAt: '2026-05-16T10:00:00Z',
                },
            },
        });

        const result = await sendDriverMessage(defaultParams);

        expect(authClient.graphql).toHaveBeenCalledTimes(1);
        expect(client.graphql).not.toHaveBeenCalled();
        expect(result).toEqual({
            id: 'msg-1',
            senderId: 'driver-456',
            senderRole: 'DRIVER',
            plainText: 'Hola pasajero',
            createdAt: '2026-05-16T10:00:00Z',
            status: 'SENT',
        });
    });

    it('debe hacer fallback a createMessage si authClient falla por mutación inexistente', async () => {
        (authClient.graphql as jest.Mock).mockRejectedValueOnce(new Error('Validation error of type FieldUndefined: Cannot query field sendSecureChatMessage'));
        (client.graphql as jest.Mock).mockResolvedValueOnce({
            data: {
                createMessage: {
                    id: 'msg-fallback',
                    orderId: 'order-123',
                    senderId: 'driver-456',
                    senderRole: 'DRIVER',
                    content: 'encrypted-Hola pasajero',
                    iv: 'mock-iv',
                    createdAt: '2026-05-16T10:01:00Z',
                },
            },
        });

        const result = await sendDriverMessage(defaultParams);

        expect(authClient.graphql).toHaveBeenCalledTimes(1);
        expect(client.graphql).toHaveBeenCalledTimes(1);
        expect(result.id).toBe('msg-fallback');
        expect(result.status).toBe('SENT');
    });

    it('NO debe hacer fallback y debe lanzar FORBIDDEN si falla por no autorizado (ajeno al viaje)', async () => {
        (authClient.graphql as jest.Mock).mockRejectedValueOnce(new Error('Not Authorized to access order'));

        await expect(sendDriverMessage(defaultParams)).rejects.toThrow('FORBIDDEN: No tienes permisos para enviar mensajes en este viaje.');
        expect(client.graphql).not.toHaveBeenCalled();
    });

    it('debe lanzar error final si ambos envíos fallan', async () => {
        (authClient.graphql as jest.Mock).mockRejectedValueOnce(new Error('Network error'));
        (client.graphql as jest.Mock).mockRejectedValueOnce(new Error('Network error fallback'));

        await expect(sendDriverMessage(defaultParams)).rejects.toThrow('NETWORK_ERROR: No pudimos enviar tu mensaje. Intenta nuevamente.');
    });

    it('debe encolar y procesar exitosamente un mensaje en offlineQueue', async () => {
        (authClient.graphql as jest.Mock).mockResolvedValueOnce({
            data: {
                sendSecureChatMessage: {
                    id: 'msg-queued-1',
                    orderId: 'order-123',
                    senderId: 'driver-456',
                    senderRole: 'DRIVER',
                    content: 'encrypted-Hola',
                    iv: 'mock-iv',
                    createdAt: '2026-05-16T10:02:00Z',
                },
            },
        });

        await enqueueDriverMessage({
            orderId: 'order-123',
            senderId: 'driver-456',
            text: 'Hola',
            messageId: 'temp-123',
        });

        await new Promise(process.nextTick);

        expect(useChatStore.getState().updateMessageId).toHaveBeenCalledWith(
            'order-123',
            'temp-123',
            'msg-queued-1',
            'SENT'
        );
    });

    it('debe invocar retryFailedMessage correctamente', async () => {
        (authClient.graphql as jest.Mock).mockResolvedValueOnce({
            data: {
                sendSecureChatMessage: {
                    id: 'msg-retry-1',
                    orderId: 'order-123',
                    senderId: 'driver-456',
                    senderRole: 'DRIVER',
                    content: 'encrypted-Reintento',
                    iv: 'mock-iv',
                    createdAt: '2026-05-16T10:03:00Z',
                },
            },
        });

        await retryFailedMessage('order-123', 'temp-err', 'driver-456', 'Reintento');
        await new Promise(process.nextTick);

        expect(useChatStore.getState().updateMessageStatus).toHaveBeenCalledWith(
            'order-123',
            'temp-err',
            'PENDING',
            0
        );
    });
});
