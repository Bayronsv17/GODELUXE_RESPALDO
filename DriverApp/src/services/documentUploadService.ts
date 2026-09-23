import { downloadData, uploadData } from 'aws-amplify/storage';
import { Image as ImageCompressor } from 'react-native-compressor';
import { AuthSessionUser } from '../types/auth';
import { DriverAccount, DriverDocumentKey } from '../types/driver';

const DOCUMENT_FIELDS: DriverDocumentKey[] = [
  'profilePhotoUri',
  'licensePhotoUri',
  'inePhotoUri',
  'ineBackPhotoUri',
  'circulationCardPhotoUri',
];

const JPEG_CONTENT_TYPE = 'image/jpeg';
const JPEG_HEADER_LENGTH = 3;

const mapFieldToPrefix = (field: DriverDocumentKey): string => {
  switch (field) {
    case 'profilePhotoUri': return 'profile';
    case 'licensePhotoUri': return 'license';
    case 'inePhotoUri': return 'ine';
    case 'ineBackPhotoUri': return 'ine-back';
    case 'circulationCardPhotoUri': return 'circulation';
    default: return 'doc';
  }
};

const isLocalAssetUri = (value: string) => {
  const clean = value.trim();
  if (!clean) return false;
  return !clean.startsWith('http://') && !clean.startsWith('https://');
};

const isStoredKeyReference = (value: string, userId: string) =>
  value.includes(`providers/${userId}/`);

const base64ToUint8Array = (value: string): Uint8Array => {
  const base64 = value
    .replace(/^data:[^;]+;base64,/, '')
    .replace(/\s/g, '');

  if (!base64 || !/^[A-Za-z0-9+/]*={0,2}$/.test(base64) || base64.length % 4 === 1) {
    throw new Error('Datos de imagen no válidos.');
  }

  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const lookup = new Uint8Array(256);
  for (let index = 0; index < alphabet.length; index += 1) {
    lookup[alphabet.charCodeAt(index)] = index;
  }

  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  const bytes = new Uint8Array((base64.length * 3) / 4 - padding);
  let byteIndex = 0;

  for (let index = 0; index < base64.length; index += 4) {
    const first = lookup[base64.charCodeAt(index)];
    const second = lookup[base64.charCodeAt(index + 1)];
    const third = lookup[base64.charCodeAt(index + 2)] || 0;
    const fourth = lookup[base64.charCodeAt(index + 3)] || 0;

    bytes[byteIndex++] = first * 4 + Math.floor(second / 16);
    if (byteIndex < bytes.length) {
      bytes[byteIndex++] = (second % 16) * 16 + Math.floor(third / 4);
    }
    if (byteIndex < bytes.length) {
      bytes[byteIndex++] = (third % 4) * 64 + fourth;
    }
  }

  return bytes;
};

const readBlobHeader = (blob: Blob): Promise<Uint8Array> => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onerror = () => reject(reader.error ?? new Error('No se pudo leer la imagen.'));
  reader.onload = () => {
    if (!(reader.result instanceof ArrayBuffer)) {
      reject(new Error('No se pudo leer la imagen.'));
      return;
    }
    resolve(new Uint8Array(reader.result));
  };
  reader.readAsArrayBuffer(blob.slice(0, JPEG_HEADER_LENGTH));
});

const isJpegBlob = async (blob: Blob): Promise<boolean> => {
  if (blob.size < JPEG_HEADER_LENGTH) return false;

  const bytes = await readBlobHeader(blob);
  return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
};

const createCompressedJpegData = async (assetUri: string): Promise<Uint8Array> => {
  let compressedBase64: string;

  try {
    compressedBase64 = await ImageCompressor.compress(assetUri, {
      compressionMethod: 'manual',
      quality: 0.7,
      maxWidth: 1280,
      maxHeight: 1280,
      output: 'jpg',
      returnableOutputType: 'base64',
    });
  } catch {
    throw new Error('No se pudo preparar la imagen. Selecciona de nuevo la foto del documento.');
  }

  try {
    const data = base64ToUint8Array(compressedBase64);

    if (data.length < JPEG_HEADER_LENGTH || data[0] !== 0xff || data[1] !== 0xd8 || data[2] !== 0xff) {
      throw new Error('La imagen seleccionada no es un JPEG válido. Selecciona de nuevo la foto del documento.');
    }

    return data;
  } catch (error) {
    if (error instanceof Error && error.message.includes('JPEG válido')) {
      throw error;
    }
    throw new Error('No se pudo leer la imagen. Selecciona de nuevo la foto del documento.');
  }
};

const verifyUploadedJpeg = async (path: string): Promise<void> => {
  try {
    const downloadOperation = downloadData({
      path,
      options: {
        bytesRange: { start: 0, end: JPEG_HEADER_LENGTH - 1 },
      },
    } as any);
    const result = await downloadOperation.result;
    const headerBlob = await result.body.blob();

    if (!(await isJpegBlob(headerBlob))) {
      throw new Error('La imagen almacenada no es válida.');
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes('no es válida')) {
      throw error;
    }
    throw new Error('No se pudo validar la imagen subida. Selecciona de nuevo la foto e inténtalo otra vez.');
  }
};

export type ProviderDocumentUploadProgress = {
  completed: number;
  total: number;
  field?: DriverDocumentKey;
};

export type ProviderDocumentUploadOptions = {
  onProgress?: (progress: ProviderDocumentUploadProgress) => void;
};

const uploadLocalAssetToS3 = async (
  sessionUser: AuthSessionUser,
  field: DriverDocumentKey,
  assetUri: string,
): Promise<string> => {
  const data = await createCompressedJpegData(assetUri);
  const timestamp = Date.now();
  const s3Key = `providers/${sessionUser.userId}/${mapFieldToPrefix(field)}-${timestamp}.jpg`;
  const accessLevel = field === 'profilePhotoUri' ? 'protected' : 'private';
  const pathResolver = ({ identityId }: { identityId?: string }) => {
    if (!identityId) throw new Error('No se pudo resolver la identidad segura para el documento.');
    return `${accessLevel}/${identityId}/${s3Key}`;
  };

  const uploadOperation = uploadData({
    path: pathResolver,
    data,
    options: {
      checksumAlgorithm: 'crc-32',
      contentType: JPEG_CONTENT_TYPE,
    },
  } as any);

  const result = await uploadOperation.result as { path?: string };
  if (!result.path || !result.path.includes(`/${s3Key}`)) {
    throw new Error('S3 no devolvio una referencia segura para el documento.');
  }
  await verifyUploadedJpeg(result.path);
  return result.path;
};

export const uploadProviderDocumentsIfNeeded = async (
  sessionUser: AuthSessionUser,
  account: DriverAccount,
  options?: ProviderDocumentUploadOptions,
): Promise<DriverAccount> => {
  const updatedDocuments: DriverAccount['documents'] = {
    ...account.documents,
  };

  const uploadTasks = DOCUMENT_FIELDS.flatMap((field) => {
    const currentValue = account.documents?.[field]?.trim() || '';
    if (!currentValue || isStoredKeyReference(currentValue, sessionUser.userId) || !isLocalAssetUri(currentValue)) {
      return [];
    }

    return [{
      field,
      upload: async () => uploadLocalAssetToS3(sessionUser, field, currentValue),
    }];
  });

  let completed = 0;
  const total = uploadTasks.length;
  options?.onProgress?.({ completed, total });

  await Promise.all(uploadTasks.map(async ({ field, upload }) => {
    const uploadedPath = await upload();
    updatedDocuments[field] = uploadedPath;
    completed += 1;
    options?.onProgress?.({ completed, total, field });
  }));

  return {
    ...account,
    documents: updatedDocuments,
  };
};

export const hasProviderDocumentsNeedingUpload = (
  sessionUser: AuthSessionUser,
  account: DriverAccount,
): boolean => DOCUMENT_FIELDS.some((field) => {
  const currentValue = account.documents?.[field]?.trim() || '';
  return Boolean(
    currentValue &&
    !isStoredKeyReference(currentValue, sessionUser.userId) &&
    isLocalAssetUri(currentValue),
  );
});
