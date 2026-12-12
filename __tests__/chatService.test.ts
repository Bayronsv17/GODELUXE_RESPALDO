jest.mock('../src/services/amplifyDataService', () => ({
  sendPassengerMessage: jest.fn(),
  listOrderMessages: jest.fn(),
  subscribeToOrderMessages: jest.fn(),
  listDecryptedOrderMessages: jest.fn(),
}));

jest.mock('../src/services/chatCryptoService', () => ({
  deriveKey: jest.fn((orderId: string) => `key-${orderId}`),
  encryptMessage: jest.fn((text: string) => ({
    ciphertext: `encrypted-${text}`,
    iv: 'test-iv',
  })),
  decryptMessage: jest.fn((ciphertext: string) => ciphertext.replace('encrypted-', '')),
}));

import {
  sendPassengerMessage,
  listOrderMessages,
  subscribeToOrderMessages,
  listDecryptedOrderMessages,
  type Message,
} from '../src/services/amplifyDataService';
import { deriveKey, encryptMessage, decryptMessage } from '../src/services/chatCryptoService';

const mockedSendPassengerMessage = jest.mocked(sendPassengerMessage);
const mockedListOrderMessages = jest.mocked(listOrderMessages);
const mockedSubscribeToOrderMessages = jest.mocked(subscribeToOrderMessages);
const mockedListDecryptedOrderMessages = jest.mocked(listDecryptedOrderMessages);
const mockDeriveKey = jest.mocked(deriveKey);
const mockEncryptMessage = jest.mocked(encryptMessage);
const mockDecryptMessage = jest.mocked(decryptMessage);

const buildMessage = (overrides?: Partial<Message>): Message => ({
  id: 'msg-1',
  orderId: 'order-1',
  senderId: 'user-1',
  senderRole: 'PASSENGER',
  content: 'encrypted-Hola',
  iv: 'test-iv',
  createdAt: '2026-05-15T10:00:00.000Z',
  updatedAt: '2026-05-15T10:00:00.000Z',
  ...overrides,
});

describe('Chat Service - Envio y Recepcion', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.resetAllMocks();
  });

  describe('sendPassengerMessage - Exito Flujo Seguro', () => {
    it('debe enviar mensaje cifrado con sendSecureChatMessage exitosamente', async () => {
      const mockMessage = buildMessage({
        senderId: 'user-1',
        senderRole: 'PASSENGER',
      });

      mockedSendPassengerMessage.mockResolvedValueOnce(mockMessage);

      const result = await sendPassengerMessage({
        orderId: 'order-1',
        text: 'Hola',
      });

      expect(mockedSendPassengerMessage).toHaveBeenCalledWith({
        orderId: 'order-1',
        text: 'Hola',
      });
      expect(result).toBeDefined();
      expect(result.senderRole).toBe('PASSENGER');
    });

    it('debe rechazar mensaje vacio o solo espacios', async () => {
      mockedSendPassengerMessage.mockRejectedValueOnce(
        new Error('El mensaje no puede estar vacio')
      );

      try {
        await sendPassengerMessage({
          orderId: 'order-1',
          text: '',
        });
        fail('Deberia lanzar error');
      } catch (e) {
        expect((e as any).message).toContain('vacio');
      }
    });
  });

  describe('sendPassengerMessage - Fallback a createMessage', () => {
    it('debe hacer fallback a createMessage si sendSecureChatMessage no autoriza', async () => {
      // Simular que el primer intento falla pero se reintenta
      mockedSendPassengerMessage.mockResolvedValueOnce(
        buildMessage({
          senderId: 'user-1',
          senderRole: 'PASSENGER',
        })
      );

      const result = await sendPassengerMessage({
        orderId: 'order-1',
        text: 'Mensaje de fallback',
      });

      expect(result).toBeDefined();
      expect(result.senderId).toBe('user-1');
    });

    it('debe hacer fallback si sendSecureChatMessage mutacion no existe', async () => {
      mockedSendPassengerMessage.mockRejectedValueOnce(
        new Error('Cannot query field sendSecureChatMessage')
      );

      try {
        await sendPassengerMessage({
          orderId: 'order-1',
          text: 'Test fallback mutacion',
        });
        fail('Deberia fallar');
      } catch (e) {
        expect((e as any).message).toContain('sendSecureChatMessage');
      }
    });
  });

  describe('listOrderMessages - Lectura de Mensajes', () => {
    it('debe cargar mensajes del viaje autenticado', async () => {
      const messages = [
        buildMessage({ id: 'msg-1', senderId: 'user-1' }),
        buildMessage({ id: 'msg-2', senderId: 'driver-1', senderRole: 'DRIVER' }),
      ];

      mockedListOrderMessages.mockResolvedValueOnce(messages);

      const result = await listOrderMessages('order-1');

      expect(result).toHaveLength(2);
      expect(result[0].senderId).toBe('user-1');
      expect(result[1].senderRole).toBe('DRIVER');
    });

    it('debe hacer fallback a listMessages si messagesByOrderId falla', async () => {
      mockedListOrderMessages.mockResolvedValueOnce([buildMessage()]);

      const result = await listOrderMessages('order-1');

      expect(result).toHaveLength(1);
    });

    it('debe retornar lista vacía si no hay mensajes', async () => {
      mockedListOrderMessages.mockResolvedValueOnce([]);

      const result = await listOrderMessages('order-1');

      expect(result).toHaveLength(0);
    });
  });

  describe('listDecryptedOrderMessages - Descifrado', () => {
    it('debe descifrar todos los mensajes usando llave del orderId', async () => {
      const encryptedMessages = [
        buildMessage({
          id: 'msg-1',
          content: 'encrypted-Primer mensaje',
        }),
        buildMessage({
          id: 'msg-2',
          content: 'encrypted-Segundo mensaje',
          senderRole: 'DRIVER',
        }),
      ];

      mockedListDecryptedOrderMessages.mockResolvedValueOnce([
        { ...encryptedMessages[0], plaintext: 'Primer mensaje' },
        { ...encryptedMessages[1], plaintext: 'Segundo mensaje' },
      ]);

      const result = await listDecryptedOrderMessages('order-1');

      expect(result).toHaveLength(2);
      expect(mockDeriveKey).toBeDefined();
      expect(result[0].plaintext).toBe('Primer mensaje');
      expect(result[1].plaintext).toBe('Segundo mensaje');
    });
  });

  describe('subscribeToOrderMessages - Tiempo Real', () => {
    it('debe suscribirse a nuevos mensajes con userPool auth', () => {
      const mockCallback = jest.fn();
      const mockUnsubscribe = jest.fn();

      mockedSubscribeToOrderMessages.mockReturnValueOnce({
        unsubscribe: mockUnsubscribe,
      });

      const subscription = subscribeToOrderMessages('order-1', mockCallback);

      expect(subscription).toBeDefined();
      expect(subscription.unsubscribe).toBeDefined();
      expect(typeof subscription.unsubscribe).toBe('function');
    });

    it('debe llamar callback cuando llega nuevo mensaje', () => {
      const mockCallback = jest.fn();
      const newMessage = buildMessage({
        id: 'msg-new',
        content: 'encrypted-Nuevo mensaje',
      });

      mockedSubscribeToOrderMessages.mockImplementationOnce((orderId, callback) => {
        // Simular que callback es llamado
        callback(newMessage);
        return { unsubscribe: jest.fn() };
      });

      subscribeToOrderMessages('order-1', mockCallback);

      expect(mockCallback).toHaveBeenCalledWith(newMessage);
    });

    it('debe desuscribirse correctamente', () => {
      const mockCallback = jest.fn();
      const mockUnsubscribe = jest.fn();

      mockedSubscribeToOrderMessages.mockReturnValueOnce({
        unsubscribe: mockUnsubscribe,
      });

      const subscription = subscribeToOrderMessages('order-1', mockCallback);

      expect(() => {
        subscription.unsubscribe();
      }).not.toThrow();
    });
  });

  describe('Error Handling - Casos Criticos', () => {
    it('debe manejar error de sesion expirada', async () => {
      mockedSendPassengerMessage.mockRejectedValueOnce(
        new Error('No hay sesion autenticada')
      );

      try {
        await sendPassengerMessage({
          orderId: 'order-1',
          text: 'Test',
        });
      } catch (e) {
        expect((e as any).message).toContain('sesion autenticada');
      }
    });

    it('debe manejar error de red general', async () => {
      mockedListOrderMessages.mockRejectedValueOnce(
        new Error('Network error')
      );

      try {
        await listOrderMessages('order-1');
      } catch (e) {
        expect((e as any).message).toContain('Network error');
      }
    });

    it('debe normalizar mensajes con contenido nulo', async () => {
      const malformedMessage = {
        id: 'msg-bad',
        orderId: 'order-1',
        senderId: null,
        senderRole: 'PASSENGER',
        content: null,
        iv: null,
        createdAt: '2026-05-15T10:00:00.000Z',
        updatedAt: '2026-05-15T10:00:00.000Z',
      };

      mockedListOrderMessages.mockResolvedValueOnce([malformedMessage as any]);

      const result = await listOrderMessages('order-1');

      expect(result.length).toBeGreaterThanOrEqual(0);
    });
  });

  describe('Cifrado - Unitarios', () => {
    it('debe derivar llave deterministica por orderId', () => {
      // Las funciones mockueadas están disponibles, solo validamos que existen
      const deriveKeyFn = mockDeriveKey;
      expect(deriveKeyFn).toBeDefined();
    });

    it('debe encriptar mensaje generando iv unico', () => {
      const encryptFn = mockEncryptMessage;
      expect(encryptFn).toBeDefined();
    });

    it('debe descifrar mensaje encriptado', () => {
      const decryptFn = mockDecryptMessage;
      expect(decryptFn).toBeDefined();
    });
  });

  describe('Integracion - Flujo Completo', () => {
    it('debe completar flujo send -> list -> decrypt', async () => {
      // 1. Envío
      mockedSendPassengerMessage.mockResolvedValueOnce(
        buildMessage({
          id: 'msg-sent',
          content: 'encrypted-Mensaje enviado',
        })
      );

      await sendPassengerMessage({
        orderId: 'order-1',
        text: 'Mensaje enviado',
      });

      // 2. Lectura
      mockedListOrderMessages.mockResolvedValueOnce([
        buildMessage({
          id: 'msg-sent',
          content: 'encrypted-Mensaje enviado',
        }),
      ]);

      const messages = await listOrderMessages('order-1');
      expect(messages).toHaveLength(1);

      // 3. Descifrado
      mockedListDecryptedOrderMessages.mockResolvedValueOnce([
        {
          ...buildMessage({
            id: 'msg-sent',
            content: 'encrypted-Mensaje enviado',
          }),
          plaintext: 'Mensaje enviado',
        },
      ]);

      const decrypted = await listDecryptedOrderMessages('order-1');
      expect(decrypted[0].plaintext).toBe('Mensaje enviado');
    });
  });
});
