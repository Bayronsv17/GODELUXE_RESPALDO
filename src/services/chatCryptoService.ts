import CryptoJS from 'crypto-js';
import { CHAT_CRYPTO_SALT } from '../config/env';

const APP_SALT = CHAT_CRYPTO_SALT;

/**
 * Genera una llave determinística basada en el OrderID.
 * Esto asegura que cada viaje tenga su propia sala cifrada.
 */
export const deriveKey = (orderId: string): string => {
  return CryptoJS.SHA256(APP_SALT + orderId).toString();
};

const isHexIv = (value: string): boolean => /^[0-9a-fA-F]{32}$/.test(value);

const decryptWithIv = (ciphertext: string, ivWordArray: CryptoJS.lib.WordArray, key: string): string => {
  const cipherParams = CryptoJS.lib.CipherParams.create({
    ciphertext: CryptoJS.enc.Base64.parse(ciphertext),
  });

  const decrypted = CryptoJS.AES.decrypt(cipherParams, CryptoJS.enc.Hex.parse(key), {
    iv: ivWordArray,
    mode: CryptoJS.mode.CBC,
    padding: CryptoJS.pad.Pkcs7,
  });

  return decrypted.toString(CryptoJS.enc.Utf8);
};

/** Cifra el texto plano */
export const encryptMessage = (
  text: string,
  key: string,
): { ciphertext: string; iv: string } => {
  const iv = CryptoJS.lib.WordArray.random(16);
  const encrypted = CryptoJS.AES.encrypt(text, CryptoJS.enc.Hex.parse(key), {
    iv,
    mode: CryptoJS.mode.CBC,
    padding: CryptoJS.pad.Pkcs7,
  });

  return {
    ciphertext: encrypted.ciphertext.toString(CryptoJS.enc.Base64),
    iv: iv.toString(CryptoJS.enc.Base64),
  };
};

/** Descifra el contenido */
export const decryptMessage = (ciphertext: string, iv: string, key: string): string => {
  try {
    const ivCandidates: CryptoJS.lib.WordArray[] = isHexIv(iv)
      ? [CryptoJS.enc.Hex.parse(iv)]
      : [CryptoJS.enc.Base64.parse(iv), CryptoJS.enc.Hex.parse(iv)];

    for (const ivCandidate of ivCandidates) {
      const text = decryptWithIv(ciphertext, ivCandidate, key);
      if (text && text.trim()) {
        return text;
      }
    }

    return '[mensaje no disponible]';
  } catch {
    return '[mensaje no disponible]';
  }
};
