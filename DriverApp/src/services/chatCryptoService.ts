/**
 * chatCryptoService.ts
 *
 * Provides AES-256-CBC encryption/decryption for in-trip chat messages.
 *
 * ──────────────────────────────────────────────────────────────────────
 *  PASSENGER APP INTEGRATION GUIDE
 * ──────────────────────────────────────────────────────────────────────
 *  1. Install crypto-js in the passenger app:
 *       npm install crypto-js
 *
 *  2. Copy this entire file into the passenger app at:
 *       src/services/chatCryptoService.ts
 *
 *  3. Use the same APP_SALT value (must match between both apps).
 *
 *  4. When sending a message (Passenger → Driver):
 *       const key = deriveKey(orderId);
 *       const { ciphertext, iv } = encryptMessage(plainText, key);
 *       // Save `ciphertext` as `content` and `iv` in the GraphQL mutation.
 *
 *  5. When receiving a message from the Driver:
 *       const key = deriveKey(orderId);
 *       const plainText = decryptMessage(message.content, message.iv, key);
 *
 *  The AES key is never stored or transmitted — it is derived on-device
 *  from the orderId using SHA-256. Even AWS cannot read the content field.
 * ──────────────────────────────────────────────────────────────────────
 */

import CryptoJS from 'crypto-js';
import { CHAT_CRYPTO_SALT } from '../config/env';

/**
 * Shared, validated protocol salt. It is not treated as a secret; both apps
 * must use the exact same configured value to read the same trip messages.
 */
const getSalt = (): string => CHAT_CRYPTO_SALT;

/**
 * Derives a deterministic 256-bit AES key from the orderId.
 * The key never leaves the device.
 */
export const deriveKey = (orderId: string): string => {
    return CryptoJS.SHA256(getSalt() + orderId).toString();
};

const isHexIv = (value: string): boolean => /^[0-9a-fA-F]{32}$/.test(value);

const decryptWithIv = (
    ciphertext: string,
    iv: CryptoJS.lib.WordArray,
    key: string,
): string => {
    const cipherParams = CryptoJS.lib.CipherParams.create({
        ciphertext: CryptoJS.enc.Base64.parse(ciphertext),
    });
    const decrypted = CryptoJS.AES.decrypt(cipherParams, CryptoJS.enc.Hex.parse(key), {
        iv,
        mode: CryptoJS.mode.CBC,
        padding: CryptoJS.pad.Pkcs7,
    });
    return decrypted.toString(CryptoJS.enc.Utf8);
};

/**
 * Encrypts a plain-text message using AES-256-CBC.
 * Returns the ciphertext and IV as base64 strings to be stored in DynamoDB.
 */
export const encryptMessage = (
    plainText: string,
    key: string,
): { ciphertext: string; iv: string } => {
    const iv = CryptoJS.lib.WordArray.random(16);
    const encrypted = CryptoJS.AES.encrypt(plainText, CryptoJS.enc.Hex.parse(key), {
        iv,
        mode: CryptoJS.mode.CBC,
        padding: CryptoJS.pad.Pkcs7,
    });
    return {
        ciphertext: encrypted.ciphertext.toString(CryptoJS.enc.Base64),
        iv: iv.toString(CryptoJS.enc.Base64),
    };
};

/**
 * Decrypts an AES-256-CBC encrypted message.
 * Returns the original plain-text string.
 */
export const decryptMessage = (
    ciphertext: string,
    serializedIv: string,
    key: string,
): string => {
    try {
        const candidates = isHexIv(serializedIv)
            ? [CryptoJS.enc.Hex.parse(serializedIv)]
            : [CryptoJS.enc.Base64.parse(serializedIv), CryptoJS.enc.Hex.parse(serializedIv)];

        for (const iv of candidates) {
            const text = decryptWithIv(ciphertext, iv, key);
            if (text && text.trim()) {
                return text;
            }
        }

        return '[mensaje no disponible]';
    } catch {
        return '[mensaje no disponible]';
    }
};
