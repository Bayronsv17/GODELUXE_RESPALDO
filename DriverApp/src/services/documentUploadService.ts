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

const isLocalAssetUri = (value: string) => LOCAL_ASSET_URI_REGEX.test(value);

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
      console.warn(`[documentUpload] Archivo local inaccesible o borrado por caché para ${field}: ${assetUri}`, compressErr);
      return assetUri;
    }
  }

  const extension = getExtensionFromUri(assetUri);
  const contentType = MIME_BY_EXTENSION[extension] ?? 'image/jpeg';
  
  // Convertir Base64 a Uint8Array de forma segura
  const binaryString = atob(base64Data);
  const len = binaryString.length;
  const data = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    data[i] = binaryString.charCodeAt(i);
  }
  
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
    const currentValue = account.documents[field].trim();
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
