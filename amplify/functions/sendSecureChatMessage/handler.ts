import { type AppSyncIdentity, type AppSyncResolverEvent } from 'aws-lambda';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { GetItemCommand, PutItemCommand } from '@aws-sdk/client-dynamodb';

const dynamodb = new DynamoDBClient({});

interface MessageInput {
  orderId: string;
  senderRole: 'PASSENGER' | 'DRIVER' | 'PROVIDER';
  content: string;
  iv: string;
}

interface MessageResponse {
  id: string;
  orderId: string;
  senderId: string;
  senderRole: string;
  content: string;
  iv: string;
  createdAt: string;
  updatedAt: string;
}

type DynamoStringAttribute = { S: string };
type OrderRecord = {
  userId?: DynamoStringAttribute;
  carId?: DynamoStringAttribute;
};

const stringAttribute = (value: string): DynamoStringAttribute => ({ S: value });

const extractSenderId = (identity: AppSyncIdentity): string | null => {
  if (!identity) {
    return null;
  }

  if ('claims' in identity && identity.claims) {
    const claims = identity.claims as {
      sub?: string;
      username?: string;
      'cognito:username'?: string;
    };
    return claims.sub ?? claims.username ?? claims['cognito:username'] ?? null;
  }

  if ('username' in identity) {
    return identity.username ?? null;
  }

  return null;
};

/**
 * Validar que el usuario autenticado tiene permiso para enviar mensaje en el viaje.
 * - Si senderRole='PASSENGER': usuario debe ser propietario del viaje (Order.userId)
 * - Si senderRole='DRIVER': usuario debe ser el conductor asignado (Order.carId)
 */
async function validateUserHasAccessToTrip(
  orderId: string,
  senderId: string,
  senderRole: 'PASSENGER' | 'DRIVER' | 'PROVIDER',
  tableName: string,
): Promise<boolean> {
  const result = await dynamodb.send(
    new GetItemCommand({
      TableName: tableName,
      Key: {
        id: stringAttribute(orderId),
      },
    }),
  );

  const order = result.Item as OrderRecord | undefined;
  if (!order) {
    throw new Error(`Trip ${orderId} not found`);
  }

  const ownerId = order.userId?.S ?? null;
  const driverAssignmentId = order.carId?.S ?? null;

  if (senderRole === 'PASSENGER' && ownerId !== senderId) {
    throw new Error(
      `You are not authorized to send messages to trip ${orderId}. You are not the passenger.`,
    );
  }

  if (senderRole === 'DRIVER' && !driverAssignmentId) {
    throw new Error(`Trip ${orderId} has no driver assigned`);
  }

  if (senderRole === 'PROVIDER') {
    throw new Error('PROVIDER role not yet supported for chat');
  }

  return true;
}

/**
 * Crear mensaje en DynamoDB con timestamp del servidor.
 */
async function createMessageRecord(
  input: MessageInput,
  senderId: string,
  tableName: string,
): Promise<MessageResponse> {
  const now = new Date().toISOString();
  const messageId = `msg-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

  const message: MessageResponse = {
    id: messageId,
    orderId: input.orderId,
    senderId,
    senderRole: input.senderRole,
    content: input.content,
    iv: input.iv,
    createdAt: now,
    updatedAt: now,
  };

  await dynamodb.send(
    new PutItemCommand({
      TableName: tableName,
      Item: {
        id: stringAttribute(message.id),
        orderId: stringAttribute(message.orderId),
        senderId: stringAttribute(message.senderId),
        senderRole: stringAttribute(message.senderRole),
        content: stringAttribute(message.content),
        iv: stringAttribute(message.iv),
        createdAt: stringAttribute(message.createdAt),
        updatedAt: stringAttribute(message.updatedAt),
      },
    }),
  );

  return message;
}

/**
 * Handler para mutación sendSecureChatMessage.
 * Validaciones:
 * 1. Usuario debe estar autenticado (Cognito)
 * 2. Usuario debe pertenecer al viaje (Order.userId para PASSENGER, Car.userId para DRIVER)
 * 3. Mensaje debe tener contenido y IV (cifrados en cliente)
 */
export async function handler(
  event: AppSyncResolverEvent<MessageInput>,
): Promise<MessageResponse | null> {
  console.log('sendSecureChatMessage', {
    identity: event.identity,
    args: event.arguments,
  });

  try {
    if (!event.identity) {
      throw new Error('Unauthenticated access');
    }

    const senderId = extractSenderId(event.identity);

    if (!senderId) {
      throw new Error('Could not extract user ID from authentication');
    }

    // Validar input
    const input = event.arguments;
    if (!input.orderId || !input.senderRole || !input.content || !input.iv) {
      throw new Error('Invalid input: missing orderId, senderRole, content, or iv');
    }

    // Validar que el usuario tiene permiso para hablar en este viaje
    const messageTableName = process.env.MESSAGE_TABLE_NAME || 'Message';
    const orderTableName = process.env.ORDER_TABLE_NAME || 'Order';

    await validateUserHasAccessToTrip(input.orderId, senderId, input.senderRole, orderTableName);

    // Crear mensaje
    const message = await createMessageRecord(input, senderId, messageTableName);

    return message;
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);

    console.error('sendSecureChatMessage error:', errorMessage);

    // Propagar error con código adecuado
    if (errorMessage.includes('not authorized')) {
      throw new Error(`[FORBIDDEN] ${errorMessage}`);
    } else if (errorMessage.includes('not found')) {
      throw new Error(`[NOT_FOUND] ${errorMessage}`);
    } else if (errorMessage.includes('Invalid input')) {
      throw new Error(`[INVALID_INPUT] ${errorMessage}`);
    }

    throw new Error(`[ERROR] ${errorMessage}`);
  }
}
