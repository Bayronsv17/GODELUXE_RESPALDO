import { uploadData } from 'aws-amplify/storage';
import { Image as ImageCompressor } from 'react-native-compressor';

import { AuthSessionUser, DriverAccount } from '../types';
import { awsConfig } from '../../config/awsConfig';

type DriverDocumentKey = keyof DriverAccount['documents'];

const DOCUMENT_FIELDS: DriverDocumentKey[] = [
  'profilePhotoUri',
  'licensePhotoUri',
  'circulationCardPhotoUri',
];

const MIME_BY_EXTENSION: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  heic: 'image/heic',
  pdf: 'application/pdf',
};

const IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'heic']);

const LOCAL_ASSET_URI_REGEX = /^(file|content|ph|assets-library):\/\//i;

const isStoredKeyReference = (value: string, userId: string) => {
  if (value.startsWith(`providers/${userId}/`)) return true;
  if (value.startsWith('public/') || value.startsWith('protected/') || value.startsWith('private/')) return true;
  return false;
};

const isLocalAssetUri = (value: string) => LOCAL_ASSET_URI_REGEX.test(value);

const hasStorageConfigured = () => {
  const config = awsConfig as Record<string, unknown>;
  return Boolean(config?.aws_user_files_s3_bucket);
};

const getExtensionFromUri = (uri: string) => {
  const cleanUri = uri.split('?')[0].split('#')[0];
  const parts = cleanUri.split('.');
  if (parts.length < 2) return 'jpg';
  return parts[parts.length - 1].toLowerCase();
};

const mapFieldToPrefix = (field: DriverDocumentKey) => {
  if (field === 'profilePhotoUri') return 'profile';
  if (field === 'licensePhotoUri') return 'license';
  return 'circulation-card';
};

const compressImageIfNeeded = async (assetUri: string) => {
  const extension = getExtensionFromUri(assetUri);
  if (!IMAGE_EXTENSIONS.has(extension)) {
    return assetUri;
  }

  try {
    return await ImageCompressor.compress(assetUri, {
      compressionMethod: 'auto',
      quality: 0.7,
      maxWidth: 1280,
      maxHeight: 1280,
    });
  } catch {
    return assetUri;
  }
};

const uploadLocalAssetToS3 = async (
  sessionUser: AuthSessionUser,
  field: DriverDocumentKey,
  assetUri: string,
): Promise<string> => {
  const preparedUri = await compressImageIfNeeded(assetUri);

  const response = await fetch(preparedUri);
  if (!response.ok) {
    throw new Error(`No fue posible leer el archivo local (${field}).`);
  }

  const extension = getExtensionFromUri(preparedUri);
  const contentType = MIME_BY_EXTENSION[extension] ?? 'application/octet-stream';
  const data = await response.blob();
  const timestamp = Date.now();
  const path = `providers/${sessionUser.userId}/${mapFieldToPrefix(field)}-${timestamp}.${extension}`;

  await uploadData({
    path,
    data,
    options: {
      contentType,
    },
  }).result;

  return path;
};

export const uploadProviderDocumentsIfNeeded = async (
  sessionUser: AuthSessionUser,
  account: DriverAccount,
): Promise<DriverAccount> => {
  const hasLocalAssets = DOCUMENT_FIELDS.some((field) => {
    const value = account.documents[field].trim();
    return Boolean(value) && isLocalAssetUri(value);
  });

  if (!hasStorageConfigured()) {
    // S3 no configurado — guardar URIs locales directamente en DynamoDB.
    // Los documentos quedarán como paths del dispositivo hasta que se configure S3.
    console.warn('[documentUpload] S3 no configurado — usando URIs locales como referencia.');
    return account;
  }

  const updatedDocuments: DriverAccount['documents'] = {
    ...account.documents,
  };

  for (const field of DOCUMENT_FIELDS) {
    const currentValue = account.documents[field].trim();
    if (!currentValue) {
      continue;
    }

    if (isStoredKeyReference(currentValue, sessionUser.userId)) {
      updatedDocuments[field] = currentValue;
      continue;
    }

    if (!isLocalAssetUri(currentValue)) {
      throw new Error('Solo se aceptan imágenes seleccionadas desde la galería del dispositivo.');
    }

    const uploadedPath = await uploadLocalAssetToS3(sessionUser, field, currentValue);
    updatedDocuments[field] = uploadedPath;
  }

  return {
    ...account,
    documents: updatedDocuments,
  };
};
