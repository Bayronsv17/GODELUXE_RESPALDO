import { buildClient, CommitmentPolicy, KmsKeyringNode } from '@aws-crypto/client-node';

/**
 * Desencripta el payload de un evento de Cognito trigger cuando el
 * User Pool tiene `LambdaConfig.KMSKeyID` configurado.
 *
 * Cognito usa el AWS Encryption SDK (no KMS Encrypt directo) con la
 * key indicada. El ciphertext llega como string base64. Lo
 * decodificamos a Buffer antes de pasarlo a decrypt (que en v5+ del
 * SDK solo acepta Buffer / Uint8Array).
 *
 * Commitment policy:
 *   Cognito cifra con un SDK antiguo que produce mensajes "no
 *   committed". El SDK v5+ rechaza esos mensajes por defecto
 *   (REQUIRE_ENCRYPT_REQUIRE_DECRYPT). Usamos
 *   FORBID_ENCRYPT_ALLOW_DECRYPT para poder leer los eventos viejos
 *   que Cognito sigue enviando. Esta Lambda nunca cifra, solo
 *   descifra, así que la policy de "forbid encrypt" no nos afecta.
 *
 * Si el evento NO está encriptado, la función devuelve el evento tal
 * cual, sin alterarlo.
 *
 * Specs:
 *   https://docs.aws.amazon.com/cognito/latest/developerguide/user-pool-lambda-custom-email-sender.html
 *   https://docs.aws.amazon.com/encryption-sdk/latest/developer-guide/troubleshooting-migration.html
 */
const { decrypt } = buildClient(
  CommitmentPolicy.FORBID_ENCRYPT_ALLOW_DECRYPT,
);

const looksLikeAwsEncryptionSdkPayload = (value: unknown): boolean => {
  if (typeof value !== 'string') return false;
  // El AWS Encryption SDK serializa con un prefijo versionado que en
  // base64 comienza con "AYAD" para mensajes KMS.
  return /^AYAD[A-Za-z0-9+/=]+$/.test(value);
};

const buildKeyring = (keyArn: string): KmsKeyringNode => {
  return new KmsKeyringNode({ generatorKeyId: keyArn });
};

const parseDecrypted = (raw: Uint8Array): unknown => {
  const text = Buffer.from(raw).toString('utf-8');
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

/**
 * Recorre `event.request` y reemplaza cualquier string que parezca
 * un ciphertext del AWS Encryption SDK por su versión desencriptada.
 *
 * Mutación intencional: la estructura del evento con KMS es dinámica
 * y no modelada por los tipos de `aws-lambda`, así que operamos
 * sobre un `Record<string, unknown>`.
 */
export const decryptCognitoEvent = async <T extends Record<string, unknown>>(
  event: T,
): Promise<T> => {
  const request = (event as { request?: unknown }).request;
  if (!request || typeof request !== 'object') {
    return event;
  }

  const requestRecord = request as Record<string, unknown>;
  const fieldsToDecrypt = Object.keys(requestRecord).filter((key) =>
    looksLikeAwsEncryptionSdkPayload(requestRecord[key]),
  );

  if (fieldsToDecrypt.length === 0) {
    return event;
  }

  const kmsKeyArn =
    process.env.COGNITO_KMS_KEY_ARN ||
    process.env.COGNITO_USER_POOL_KMS_KEY_ARN;

  if (!kmsKeyArn) {
    throw new Error(
      '[decryptCognitoEvent] El evento está encriptado pero COGNITO_KMS_KEY_ARN no está configurado en el Lambda',
    );
  }

  const keyring = buildKeyring(kmsKeyArn);

  for (const key of fieldsToDecrypt) {
    const ciphertext = requestRecord[key] as string;
    const ciphertextBuffer = Buffer.from(ciphertext, 'base64');

    try {
      const result = await decrypt(keyring, ciphertextBuffer);
      requestRecord[key] = parseDecrypted(result.plaintext);
      console.info('[decryptCognitoEvent] Event decrypted', {
        key,
        suiteId: result.messageHeader.suiteId,
      });
    } catch (error) {
      console.error(
        '[decryptCognitoEvent] Failed to decrypt event with key',
        kmsKeyArn,
        error,
      );
      throw error;
    }
  }

  return event;
};
