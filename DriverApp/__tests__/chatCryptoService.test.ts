import CryptoJS from 'crypto-js';
import { CHAT_CRYPTO_SALT } from '../src/config/env';
import { decryptMessage, deriveKey, encryptMessage } from '../src/services/chatCryptoService';

describe('chat crypto passenger contract', () => {
  it('derives the key from the configured shared salt and order ID', () => {
    expect(deriveKey('order-1')).toBe(
      CryptoJS.SHA256(`${CHAT_CRYPTO_SALT}order-1`).toString(),
    );
  });

  it('round-trips a message with a base64 IV compatible with passenger', () => {
    const key = deriveKey('order-1');
    const encrypted = encryptMessage('Hola pasajero', key);
    expect(encrypted.iv).toMatch(/^[A-Za-z0-9+/]+=*$/);
    expect(decryptMessage(encrypted.ciphertext, encrypted.iv, key)).toBe('Hola pasajero');
  });

  it('reads legacy passenger messages whose IV was serialized as hex', () => {
    const key = deriveKey('order-legacy');
    const iv = CryptoJS.lib.WordArray.random(16);
    const encrypted = CryptoJS.AES.encrypt(
      'Mensaje anterior',
      CryptoJS.enc.Hex.parse(key),
      { iv, mode: CryptoJS.mode.CBC, padding: CryptoJS.pad.Pkcs7 },
    );

    expect(
      decryptMessage(
        encrypted.ciphertext.toString(CryptoJS.enc.Base64),
        iv.toString(CryptoJS.enc.Hex),
        key,
      ),
    ).toBe('Mensaje anterior');
  });
});
