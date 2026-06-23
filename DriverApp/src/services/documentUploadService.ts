import { uploadData } from 'aws-amplify/storage';
import { Image as ImageCompressor } from 'react-native-compressor';
import { AuthSessionUser } from '../types/auth';
import { DriverAccount, DriverDocumentKey } from '../types/driver';

const DOCUMENT_FIELDS: DriverDocumentKey[] = [
  'profilePhotoUri',
  'licensePhotoUri',
  'inePhotoUri',
  'circulationCardPhotoUri',
];

const LOCAL_ASSET_URI_REGEX = /^(file:\/\/|content:\/\/|ph:\/\/)/;

const MIME_BY_EXTENSION: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  pdf: 'application/pdf',
};

const mapFieldToPrefix = (field: DriverDocumentKey): string => {
  switch (field) {
    case 'profilePhotoUri': return 'profile';
    case 'licensePhotoUri': return 'license';
    case 'inePhotoUri': return 'ine';
    case 'circulationCardPhotoUri': return 'circulation';
    default: return 'doc';
  }
};

const isLocalAssetUri = (value: string) => {
  const clean = value.trim();
  if (!clean) return false;
  if (clean.startsWith('http://') || clean.startsWith('https://')) return false;
  return true;
};

const hasStorageConfigured = () => {
  return true;
};

const getExtensionFromUri = (uri: string) => {
  const parts = uri.split('.');
  return parts.length > 1 ? parts[parts.length - 1].toLowerCase() : 'jpg';
};

const isStoredKeyReference = (value: string, userId: string) => {
  return value.includes(`providers/${userId}/`);
};

const base64ToUint8Array = (base64: string): Uint8Array => {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const lookup = new Uint8Array(256);
  for (let i = 0; i < chars.length; i++) {
    lookup[chars.charCodeAt(i)] = i;
  }
  let bufferLength = base64.length * 0.75;
  if (base64[base64.length - 1] === '=') {
    bufferLength--;
    if (base64[base64.length - 2] === '=') {
      bufferLength--;
    }
  }
  const bytes = new Uint8Array(bufferLength);
  let p = 0;
  for (let i = 0; i < base64.length; i += 4) {
    const encoded1 = lookup[base64.charCodeAt(i)];
    const encoded2 = lookup[base64.charCodeAt(i + 1)];
    const encoded3 = lookup[base64.charCodeAt(i + 2)];
    const encoded4 = lookup[base64.charCodeAt(i + 3)];
    bytes[p++] = (encoded1 << 2) | (encoded2 >> 4);
    if (p < bufferLength) {
      bytes[p++] = ((encoded2 & 15) << 4) | (encoded3 >> 2);
    }
    if (p < bufferLength) {
      bytes[p++] = ((encoded3 & 3) << 6) | (encoded4 & 63);
    }
  }
  return bytes;
};

const uploadLocalAssetToS3 = async (
  sessionUser: AuthSessionUser,
  field: DriverDocumentKey,
  assetUri: string,
  prefetchedBase64?: string,
): Promise<string> => {
  let base64Data = prefetchedBase64;

  if (!base64Data) {
    try {
      base64Data = await ImageCompressor.compress(assetUri, {
        compressionMethod: 'manual',
        quality: 0.7,
        maxWidth: 1280,
        maxHeight: 1280,
        returnableOutputType: 'base64',
      });
    } catch (compressErr) {
      console.error(`[documentUpload] Error al procesar o comprimir archivo local para ${field}: ${assetUri}`, compressErr);
      throw new Error(`No se pudo leer el archivo de imagen para el campo "${mapFieldToPrefix(field)}". Por favor, vuelve a seleccionar o tomar la foto de este documento.`);
    }
  }

  const extension = getExtensionFromUri(assetUri);
  const contentType = MIME_BY_EXTENSION[extension] ?? 'image/jpeg';
  
  // Convertir Base64 a Uint8Array de forma segura sin depender de atob
  let cleanBase64 = base64Data;
  if (cleanBase64.includes(';base64,')) {
    cleanBase64 = cleanBase64.split(';base64,')[1];
  }
  const data = base64ToUint8Array(cleanBase64);
  
  const timestamp = Date.now();
  const s3Key = `providers/${sessionUser.userId}/${mapFieldToPrefix(field)}-${timestamp}.${extension}`;
  const fullPath = `public/${s3Key}`;

  try {
    const uploadOperation = uploadData({
      key: s3Key,
      data,
      options: {
        accessLevel: 'guest',
        contentType,
      },
    } as any);
    
    await uploadOperation.result;
    return fullPath;
  } catch (error: any) {
    console.error('[documentUpload] Error crítico S3:', error);
    throw error;
  }
};

export const uploadProviderDocumentsIfNeeded = async (
  sessionUser: AuthSessionUser,
  account: DriverAccount,
  base64Map?: Record<string, string>,
): Promise<DriverAccount> => {
  if (!hasStorageConfigured()) {
    return account;
  }

  const updatedDocuments: DriverAccount['documents'] = {
    ...account.documents,
  };

  for (const field of DOCUMENT_FIELDS) {
    const currentValue = account.documents?.[field]?.trim() || '';
    if (!currentValue || isStoredKeyReference(currentValue, sessionUser.userId)) {
      continue;
    }

    if (!isLocalAssetUri(currentValue)) {
      continue;
    }

    const prefetched = base64Map?.[field];
    const uploadedPath = await uploadLocalAssetToS3(sessionUser, field, currentValue, prefetched);
    updatedDocuments[field] = uploadedPath;
  }

  return {
    ...account,
    documents: updatedDocuments,
  };
};
