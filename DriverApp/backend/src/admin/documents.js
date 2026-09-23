import { S3Client, HeadObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { AppError, conflict, notFound } from '../errors.js';
import { DOCUMENT_FIELDS } from './contracts.js';

export function ownedDocumentKey(profile, type) {
  const path = profile?.documents?.[DOCUMENT_FIELDS[type]];
  if (!path) throw notFound('DOCUMENT_NOT_FOUND', 'The private profile has no document of this type');
  const parts = path.split('/');
  const access = type === 'profilePhoto' ? 'protected' : 'private';
  if (parts.length !== 5 || parts[0] !== access || !/^[a-z0-9-]+:[a-f0-9-]{36}$/.test(parts[1])
    || parts[2] !== 'providers' || parts[3] !== profile.userId || !/^[A-Za-z0-9_-]+\.jpg$/.test(parts[4])) {
    throw conflict('DOCUMENT_NOT_OWNED', 'Document path does not belong to this driver and document access level');
  }
  return path;
}

function ownedIneBackKey(profile) {
  const path = profile?.documents?.ineBackPhotoUri;
  if (!path) throw conflict('IDENTITY_BACK_REQUIRED', 'Carga una foto del reverso de la INE para completar la verificación de Stripe.');
  const parts = path.split('/');
  if (parts.length !== 5 || parts[0] !== 'private' || !/^[a-z0-9-]+:[a-f0-9-]{36}$/.test(parts[1])
    || parts[2] !== 'providers' || parts[3] !== profile.userId || !/^ine-back-[A-Za-z0-9_-]+\.jpg$/.test(parts[4])) {
    throw conflict('DOCUMENT_NOT_OWNED', 'El reverso de la INE no pertenece a este conductor.');
  }
  return path;
}

export function createDocumentStore(config, injectedClient, presign = getSignedUrl) {
  const client = injectedClient ?? new S3Client({ region: config.region });
  const bucket = () => {
    if (!config.admin.documentsBucket) throw new AppError(503, 'DOCUMENT_STORAGE_NOT_CONFIGURED', 'Document storage is not configured');
    return config.admin.documentsBucket;
  };
  const metadata = async key => {
    let result;
    try { result = await client.send(new HeadObjectCommand({ Bucket: bucket(), Key: key })); }
    catch (error) {
      if (error.$metadata?.httpStatusCode === 404 || error.name === 'NotFound') throw notFound('DOCUMENT_NOT_FOUND', 'Document object was not found');
      throw error;
    }
    if (result.ContentType !== 'image/jpeg' || !result.ETag || result.ContentLength < 4 || result.ContentLength > 10 * 1024 * 1024) {
      throw new AppError(422, 'DOCUMENT_INVALID', 'Expected a JPEG document of at most 10 MiB');
    }
    return { etag: result.ETag, bytes: result.ContentLength, mimeType: result.ContentType, versionId: result.VersionId ?? null };
  };
  return {
    metadata,
    async readIdentityDocument(profile, side = 'front') {
      if (side !== 'front' && side !== 'back') throw conflict('IDENTITY_SIDE_INVALID', 'El lado de la INE no es válido.');
      const key = side === 'front' ? ownedDocumentKey(profile, 'ine') : ownedIneBackKey(profile);
      const snapshot = await metadata(key);
      const result = await client.send(new GetObjectCommand({ Bucket: bucket(), Key: key, IfMatch: snapshot.etag, ...(snapshot.versionId ? { VersionId: snapshot.versionId } : {}) }));
      const bytes = await result.Body.transformToByteArray();
      if (bytes.length !== snapshot.bytes || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff || bytes.at(-2) !== 0xff || bytes.at(-1) !== 0xd9) throw new AppError(422, 'DOCUMENT_INVALID', 'El documento de identidad no es un JPEG válido.');
      return bytes;
    },
    async preview(key, type) {
      const snapshot = await metadata(key);
      const header = await client.send(new GetObjectCommand({
        Bucket: bucket(), Key: key, Range: 'bytes=0-2', IfMatch: snapshot.etag,
        ...(snapshot.versionId ? { VersionId: snapshot.versionId } : {}),
      }));
      const bytes = await header.Body.transformToByteArray();
      if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) throw new AppError(422, 'DOCUMENT_INVALID', 'The stored object is not a JPEG');
      const url = await presign(client, new GetObjectCommand({
        Bucket: bucket(), Key: key, ...(snapshot.versionId ? { VersionId: snapshot.versionId } : {}),
        ResponseContentType: 'image/jpeg', ResponseCacheControl: 'private, no-store',
        ResponseContentDisposition: `inline; filename="${type}.jpg"`,
      }), { expiresIn: 300 });
      return { snapshot, url };
    },
  };
}
