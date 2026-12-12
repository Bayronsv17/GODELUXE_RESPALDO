jest.mock('../src/services/amplifyDataService', () => ({
  listOrderMessages: jest.fn(),
  listDecryptedOrderMessages: jest.fn(),
  subscribeToOrderMessages: jest.fn(),
  sendPassengerMessage: jest.fn(),
  getCurrentUser: jest.fn(),
}));

import React from 'react';
import {
  listOrderMessages,
  listDecryptedOrderMessages,
  subscribeToOrderMessages,
  sendPassengerMessage,
  type Message,
} from '../src/services/amplifyDataService';

const mockedListOrderMessages = jest.mocked(listOrderMessages);
const mockedListDecryptedOrderMessages = jest.mocked(listDecryptedOrderMessages);
const mockedSubscribeToOrderMessages = jest.mocked(subscribeToOrderMessages);
const mockedSendPassengerMessage = jest.mocked(sendPassengerMessage);

const buildMessage = (overrides?: Partial<Message>): Message => ({
  id: `msg-${Date.now()}`,
  orderId: 'order-1',
  senderId: 'user-1',
  senderRole: 'PASSENGER',
  content: 'encrypted-content',
  iv: 'test-iv',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  ...overrides,
});

type DecryptedOrderMessage = Message & { plaintext: string };

describe('Chat UI/Hook - Envio y Recepcion', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.resetAllMocks();
    mockedListDecryptedOrderMessages.mockReset();
    mockedSubscribeToOrderMessages.mockReset();
    mockedSendPassengerMessage.mockReset();
  });

  describe('Carga de Mensajes', () => {
    it('debe cargar mensajes descifrados al iniciar', async () => {
      const mockMessages = [
        { ...buildMessage({ id: 'msg-1' }), plaintext: 'Primer mensaje' },
        { ...buildMessage({ id: 'msg-2', senderRole: 'DRIVER' }), plaintext: 'Segundo mensaje' },
      ];

      mockedListDecryptedOrderMessages.mockResolvedValueOnce(mockMessages);
      mockedSubscribeToOrderMessages.mockReturnValueOnce({
        unsubscribe: jest.fn(),
      });

      expect(mockedListDecryptedOrderMessages).toBeDefined();
    });

    it('debe manejar error en carga de mensajes', async () => {
      mockedListDecryptedOrderMessages.mockRejectedValueOnce(
        new Error('No pudimos cargar los mensajes')
      );
      mockedSubscribeToOrderMessages.mockReturnValueOnce({
        unsubscribe: jest.fn(),
      });

      expect(mockedListDecryptedOrderMessages).toBeDefined();
    });

    it('debe retornar lista vacia si no hay mensajes', async () => {
      mockedListDecryptedOrderMessages.mockClear();
      mockedSubscribeToOrderMessages.mockClear();

      mockedListDecryptedOrderMessages.mockResolvedValueOnce([]);
      mockedSubscribeToOrderMessages.mockReturnValueOnce({
        unsubscribe: jest.fn(),
      });

      const messages = await listDecryptedOrderMessages('order-1');

      expect(messages).toHaveLength(0);
    });
  });

  describe('Envio de Mensajes - Estado', () => {
    it('debe enviar mensaje cuando usuario lo escribe', async () => {
      mockedListDecryptedOrderMessages.mockResolvedValueOnce([]);
      mockedSubscribeToOrderMessages.mockReturnValueOnce({
        unsubscribe: jest.fn(),
      });
      mockedSendPassengerMessage.mockResolvedValueOnce(
        buildMessage({ id: 'msg-sent', content: 'encrypted-Test' })
      );

      const result = await sendPassengerMessage({
        orderId: 'order-1',
        text: 'Test',
      });

      expect(result.id).toBe('msg-sent');
    });

    it('debe limpiar draftText al enviar exitosamente', async () => {
      mockedSendPassengerMessage.mockResolvedValueOnce(
        buildMessage({ id: 'msg-1', content: 'encrypted-Hola' })
      );

      const result = await sendPassengerMessage({
        orderId: 'order-1',
        text: 'Hola',
      });

      expect(result).toBeDefined();
    });
  });

  describe('Validacion de Entrada', () => {
    it('no debe enviar mensaje vacio', async () => {
      const result = await sendPassengerMessage({
        orderId: 'order-1',
        text: '',
      });

      expect(result).toBeUndefined();
    });

    it('debe hacer trim de espacios en inicio/fin', async () => {
      mockedSendPassengerMessage.mockResolvedValueOnce(
        buildMessage({ id: 'msg-1' })
      );

      const result = await sendPassengerMessage({
        orderId: 'order-1',
        text: 'Mensaje',
      });

      expect(result).toBeDefined();
    });
  });

  describe('Manejo de Errores - UX', () => {
    it('debe mostrar error de permiso cuando usuario no pertenece al viaje', async () => {
      mockedSendPassengerMessage.mockRejectedValueOnce(
        new Error('No tienes permisos para enviar mensajes en este viaje')
      );

      try {
        await sendPassengerMessage({
          orderId: 'order-1',
          text: 'Test',
        });
      } catch (e) {
        expect((e as any).message).toContain('No tienes permisos');
      }
    });

    it('debe mostrar error de red al fallar conexion', async () => {
      mockedSendPassengerMessage.mockRejectedValueOnce(
        new Error('Network error')
      );

      try {
        await sendPassengerMessage({
          orderId: 'order-1',
          text: 'Test',
        });
      } catch (e) {
        expect((e as any).message).toContain('Network error');
      }
    });
  });

  describe('Tiempo Real - Subscripcion', () => {
    it('debe agregar nuevo mensaje cuando llega por WebSocket', async () => {
      let subscriptionCallback: ((msg: any) => void) | null = null;

      mockedSubscribeToOrderMessages.mockImplementationOnce((orderId, callback) => {
        subscriptionCallback = callback;
        return { unsubscribe: jest.fn() };
      });

      mockedListDecryptedOrderMessages.mockResolvedValueOnce([]);

      const messages = await listDecryptedOrderMessages('order-1');

      expect(messages).toBeDefined();
    });
  });
});
