declare const process: any;
import { fetchAuthSession, getCurrentUser } from 'aws-amplify/auth';
import {
    fetchOrderMessages,
    sendDriverMessage,
    enqueueDriverMessage,
    resetChatMessagingQueue,
    retryFailedMessage,
} from '../chatMessagingService';
import { listDriverMessages, sendDriverSupportMessage, sendDriverTripMessage } from '../driverApiService';
import { useChatStore } from '../../store/useChatStore';

jest.mock('aws-amplify/auth', () => ({
    fetchAuthSession: jest.fn(),
    getCurrentUser: jest.fn(),
}));

jest.mock('../driverApiService', () => ({
    sendDriverTripMessage: jest.fn(),
    sendDriverSupportMessage: jest.fn(),
    listDriverMessages: jest.fn(),
}));

jest.mock('../chatCryptoService', () => ({
    deriveKey: jest.fn(() => 'mock-aes-key'),
    encryptMessage: jest.fn((text: string) => ({ ciphertext: `encrypted-${text}`, iv: 'mock-iv' })),
    decryptMessage: jest.fn((ciphertext: string) => ciphertext.replace('encrypted-', '')),
}));

jest.mock('../../store/useChatStore', () => {
    const actualStore = {
        messagesByOrder: {},
        updateMessageId: jest.fn(),
        updateMessageStatus: jest.fn(),
    };
    return {
        useChatStore: {
            getState: () => actualStore,
        },
    };
});

describe('chatMessagingService - sendDriverMessage y cola offline', () => {
    const defaultParams = {
        orderId: 'order-123',
        senderId: 'driver-456',
        text: 'Hola pasajero',
    };

    const setAuthenticatedOwner = (ownerSub: string, sessionId: string) => {
        (getCurrentUser as jest.Mock).mockResolvedValue({
            userId: ownerSub,
            username: ownerSub,
        });
        (fetchAuthSession as jest.Mock).mockResolvedValue({
            tokens: {
                accessToken: {
                    payload: { sub: ownerSub, origin_jti: sessionId },
                },
            },
        });
    };

    const flushQueueMicrotasks = async () => {
        for (let index = 0; index < 8; index += 1) {
            await Promise.resolve();
        }
    };

    beforeEach(() => {
        resetChatMessagingQueue();
        jest.useRealTimers();
        jest.clearAllMocks();
        setAuthenticatedOwner('driver-456', 'session-a');
    });

    afterEach(() => {
        resetChatMessagingQueue();
        jest.useRealTimers();
    });

    it('envia por el backend autoritativo y retorna estado SENT', async () => {
        (sendDriverTripMessage as jest.Mock).mockResolvedValueOnce({
            id: 'msg-1',
            orderId: 'order-123',
            senderId: 'driver-456',
            senderRole: 'DRIVER',
            content: 'encrypted-Hola pasajero',
            iv: 'mock-iv',
            createdAt: '2026-05-16T10:00:00Z',
        });

        const result = await sendDriverMessage(defaultParams);

        expect(sendDriverTripMessage).toHaveBeenCalledWith(expect.objectContaining({
            orderId: 'order-123',
            content: 'encrypted-Hola pasajero',
            iv: 'mock-iv',
            clientMessageId: expect.any(String),
            idempotencyKey: expect.any(String),
        }));
        expect(result).toEqual({
            id: 'msg-1',
            senderId: 'driver-456',
            senderRole: 'DRIVER',
            plainText: 'Hola pasajero',
            createdAt: '2026-05-16T10:00:00Z',
            status: 'SENT',
        });
    });

    it('devuelve un error de red si el comando del backend no esta disponible', async () => {
        (sendDriverTripMessage as jest.Mock).mockRejectedValueOnce(
            new Error('Driver API unavailable')
        );

        await expect(sendDriverMessage(defaultParams)).rejects.toThrow(
            'NETWORK_ERROR: No pudimos enviar tu mensaje. Intenta nuevamente.'
        );

        expect(sendDriverTripMessage).toHaveBeenCalledTimes(1);
    });

    it('envia el canal de soporte por su endpoint autenticado dedicado', async () => {
        (sendDriverSupportMessage as jest.Mock).mockResolvedValueOnce({
            id: 'support-msg-1',
            orderId: 'support-driver-456',
            senderId: 'driver-456',
            senderRole: 'DRIVER',
            content: 'encrypted-Ayuda',
            iv: 'mock-iv',
            createdAt: '2026-05-16T10:01:00Z',
        });

        await expect(sendDriverMessage({
            orderId: 'support-driver-456', senderId: 'driver-456', text: 'Ayuda',
        })).resolves.toMatchObject({ id: 'support-msg-1', status: 'SENT' });
        expect(sendDriverSupportMessage).toHaveBeenCalledWith(expect.objectContaining({
            content: 'encrypted-Ayuda', iv: 'mock-iv',
        }));
        expect(sendDriverTripMessage).not.toHaveBeenCalled();
    });

    it('debe lanzar FORBIDDEN si falla por no autorizado (ajeno al viaje)', async () => {
        (sendDriverTripMessage as jest.Mock).mockRejectedValueOnce(new Error('FORBIDDEN: Not Authorized to access order'));

        await expect(sendDriverMessage(defaultParams)).rejects.toThrow(
            'FORBIDDEN: No tienes permisos para enviar mensajes en este viaje.'
        );
        expect(sendDriverTripMessage).toHaveBeenCalledTimes(1);
    });

    it('debe lanzar error final si el envio seguro falla por red', async () => {
        (sendDriverTripMessage as jest.Mock).mockRejectedValueOnce(new Error('Network error'));

        await expect(sendDriverMessage(defaultParams)).rejects.toThrow(
            'NETWORK_ERROR: No pudimos enviar tu mensaje. Intenta nuevamente.'
        );
    });

    it('debe encolar y procesar exitosamente un mensaje en offlineQueue', async () => {
        (sendDriverTripMessage as jest.Mock).mockResolvedValueOnce({
            id: 'msg-queued-1',
            orderId: 'order-123',
            senderId: 'driver-456',
            senderRole: 'DRIVER',
            content: 'encrypted-Hola',
            iv: 'mock-iv',
            createdAt: '2026-05-16T10:02:00Z',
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

    it('rechaza encolar un mensaje cuyo sender no es el sub autenticado', async () => {
        await expect(enqueueDriverMessage({
            orderId: 'order-123',
            senderId: 'driver-anterior',
            text: 'No debe salir',
            messageId: 'temp-owner-mismatch',
        })).rejects.toThrow('CHAT_IDENTITY_CHANGED');

        expect(sendDriverTripMessage).not.toHaveBeenCalled();
    });

    it('descarta el item si la identidad cambia entre encolarlo y procesarlo', async () => {
        (getCurrentUser as jest.Mock)
            .mockResolvedValueOnce({ userId: 'driver-456', username: 'driver-456' })
            .mockResolvedValue({ userId: 'driver-789', username: 'driver-789' });
        (fetchAuthSession as jest.Mock)
            .mockResolvedValueOnce({
                tokens: { accessToken: { payload: { sub: 'driver-456', origin_jti: 'session-a' } } },
            })
            .mockResolvedValue({
                tokens: { accessToken: { payload: { sub: 'driver-789', origin_jti: 'session-b' } } },
            });

        await enqueueDriverMessage({
            orderId: 'order-123',
            senderId: 'driver-456',
            text: 'Mensaje de la cuenta anterior',
            messageId: 'temp-stale-owner',
        });
        await flushQueueMicrotasks();

        expect(sendDriverTripMessage).not.toHaveBeenCalled();
        expect(useChatStore.getState().updateMessageId).not.toHaveBeenCalled();
        expect(useChatStore.getState().updateMessageStatus).not.toHaveBeenCalled();
    });

    it('no reintenta con una nueva sesion aunque conserve el mismo sub', async () => {
        jest.useFakeTimers();
        (sendDriverTripMessage as jest.Mock).mockRejectedValueOnce(new Error('Network error'));

        await enqueueDriverMessage({
            orderId: 'order-123',
            senderId: 'driver-456',
            text: 'Pendiente de red',
            messageId: 'temp-session-change',
        });
        await flushQueueMicrotasks();

        expect(sendDriverTripMessage).toHaveBeenCalledTimes(1);
        expect(useChatStore.getState().updateMessageStatus).toHaveBeenCalledWith(
            'order-123',
            'temp-session-change',
            'PENDING',
            1,
        );

        setAuthenticatedOwner('driver-456', 'session-b');
        await jest.advanceTimersByTimeAsync(2000);
        await flushQueueMicrotasks();

        expect(sendDriverTripMessage).toHaveBeenCalledTimes(1);
        expect(useChatStore.getState().updateMessageId).not.toHaveBeenCalled();
    });

    it('resetChatMessagingQueue cancela el timer y purga el mensaje al cerrar sesion', async () => {
        jest.useFakeTimers();
        (sendDriverTripMessage as jest.Mock).mockRejectedValueOnce(new Error('Network error'));

        await enqueueDriverMessage({
            orderId: 'order-123',
            senderId: 'driver-456',
            text: 'Pendiente antes del logout',
            messageId: 'temp-before-logout',
        });
        await flushQueueMicrotasks();

        expect(sendDriverTripMessage).toHaveBeenCalledTimes(1);
        expect(resetChatMessagingQueue()).toBe(1);
        setAuthenticatedOwner('driver-789', 'session-b');

        await jest.advanceTimersByTimeAsync(60000);
        await flushQueueMicrotasks();

        expect(sendDriverTripMessage).toHaveBeenCalledTimes(1);
    });

    it('debe invocar retryFailedMessage correctamente', async () => {
        (sendDriverTripMessage as jest.Mock).mockResolvedValueOnce({
            id: 'msg-retry-1',
            orderId: 'order-123',
            senderId: 'driver-456',
            senderRole: 'DRIVER',
            content: 'encrypted-Reintento',
            iv: 'mock-iv',
            createdAt: '2026-05-16T10:03:00Z',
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

    it('no cambia a PENDING ni reintenta un mensaje de otra identidad', async () => {
        await expect(retryFailedMessage(
            'order-123',
            'temp-foreign-retry',
            'driver-anterior',
            'Reintento ajeno',
        )).rejects.toThrow('CHAT_IDENTITY_CHANGED');

        expect(useChatStore.getState().updateMessageStatus).not.toHaveBeenCalled();
        expect(sendDriverTripMessage).not.toHaveBeenCalled();
    });

    it('rechaza un canal de soporte perteneciente a otro sub', async () => {
        await expect(sendDriverMessage({
            orderId: 'support-driver-789',
            senderId: 'driver-456',
            text: 'Canal ajeno',
        })).rejects.toThrow('CHAT_CHANNEL_OWNER_MISMATCH');

        expect(sendDriverSupportMessage).not.toHaveBeenCalled();
    });

    it('rechaza una respuesta emitida para otra identidad o canal', async () => {
        (sendDriverTripMessage as jest.Mock).mockResolvedValueOnce({
            id: 'msg-wrong-owner',
            orderId: 'order-123',
            senderId: 'driver-789',
            senderRole: 'DRIVER',
            content: 'encrypted-No debe aceptarse',
            iv: 'mock-iv',
            createdAt: '2026-05-16T10:04:00Z',
        });

        await expect(sendDriverMessage({
            orderId: 'order-123',
            senderId: 'driver-456',
            text: 'No debe aceptarse',
        })).rejects.toThrow('CHAT_IDENTITY_CHANGED');
    });

    it('reads chat through the participant-checked driver API and sorts it', async () => {
        (listDriverMessages as jest.Mock).mockResolvedValueOnce({
            items: [
                { id: 'm-2', orderId: 'order-123', senderId: 'passenger', senderRole: 'PASSENGER', content: 'encrypted-Dos', iv: 'iv', createdAt: '2026-01-02T00:00:00Z' },
                { id: 'm-1', orderId: 'order-123', senderId: 'driver', senderRole: 'DRIVER', content: 'encrypted-Uno', iv: 'iv', createdAt: '2026-01-01T00:00:00Z' },
            ],
            nextToken: null,
        });

        await expect(fetchOrderMessages({ orderId: 'order-123' })).resolves.toMatchObject([
            { id: 'm-1', plainText: 'Uno' },
            { id: 'm-2', plainText: 'Dos' },
        ]);
        expect(listDriverMessages).toHaveBeenCalledWith({ orderId: 'order-123', limit: 50, nextToken: null });
    });
});
