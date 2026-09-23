import { downloadData, uploadData } from 'aws-amplify/storage';
import { Image as ImageCompressor } from 'react-native-compressor';
import {
  hasProviderDocumentsNeedingUpload,
  uploadProviderDocumentsIfNeeded,
} from '../src/services/documentUploadService';
import { AuthSessionUser, DriverAccount } from '../src/types';

const mockDownloadData = downloadData as jest.Mock;
const mockUploadData = uploadData as jest.Mock;
const mockCompress = ImageCompressor.compress as jest.Mock;

const sessionUser: AuthSessionUser = {
  userId: 'driver-user-1',
  email: 'driver@example.com',
  username: 'Driver',
};

const createAccount = (documents: DriverAccount['documents']): DriverAccount => ({
  userId: sessionUser.userId,
  phone: '+521234567890',
  firstName: 'Ada',
  lastName: 'Lovelace',
  city: 'CDMX',
  curp: 'LOAA000101HDFABC09',
  serviceType: 'AUTO',
  vehicleBrand: 'Tesla',
  vehicleModel: 'Model 3',
  vehicleYear: '2024',
  vehiclePlate: 'ABC1234',
  vehicleTier: 'Go Deluxe',
  earningsMultiplier: 1.3,
  documents,
  createdAt: '2026-07-06T00:00:00.000Z',
  status: 'PENDING_APPROVAL',
});

const localDocuments: DriverAccount['documents'] = {
  profilePhotoUri: 'file:///profile.jpg',
  licensePhotoUri: 'file:///license.jpg',
  inePhotoUri: 'file:///ine.jpg',
  circulationCardPhotoUri: 'file:///circulation.jpg',
};

const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const invalidBytes = new Uint8Array([0x3f, 0x3f, 0x3f, 0xe0]);
const jpegBase64 = '/9j/4AAQSkZJRg==';

const createBlob = (bytes: Uint8Array) => ({
  size: bytes.byteLength,
  slice: () => ({ __bytes: bytes }),
}) as unknown as Blob;

class MockFileReader {
  result: ArrayBuffer | null = null;
  error: Error | null = null;
  onerror: (() => void) | null = null;
  onload: (() => void) | null = null;

  readAsArrayBuffer(blob: { __bytes: Uint8Array }) {
    this.result = blob.__bytes.buffer.slice(
      blob.__bytes.byteOffset,
      blob.__bytes.byteOffset + blob.__bytes.byteLength,
    );
    this.onload?.();
  }
}

describe('documentUploadService', () => {
  const originalFetch = global.fetch;
  const originalFileReader = global.FileReader;

  beforeEach(() => {
    jest.clearAllMocks();
    Object.defineProperty(global, 'FileReader', { configurable: true, value: MockFileReader });
    global.fetch = jest.fn() as any;
    mockCompress.mockResolvedValue(jpegBase64);
    mockUploadData.mockImplementation(({ path }) => {
      const resolvedPath = typeof path === 'function'
        ? path({ identityId: 'us-east-1:identity-1' })
        : path;
      return { result: Promise.resolve({ path: resolvedPath }) };
    });
    mockDownloadData.mockImplementation(() => ({
      result: Promise.resolve({ body: { blob: async () => createBlob(jpegBytes) } }),
    }));
  });

  afterAll(() => {
    Object.defineProperty(global, 'FileReader', { configurable: true, value: originalFileReader });
    global.fetch = originalFetch;
  });

  it('uploads real JPEG blobs, verifies them in S3, and preserves each document field', async () => {
    const progress: Array<{ completed: number; total: number }> = [];
    const result = await uploadProviderDocumentsIfNeeded(
      sessionUser,
      createAccount(localDocuments),
      { onProgress: ({ completed, total }) => progress.push({ completed, total }) },
    );

    expect(mockCompress).toHaveBeenCalledTimes(4);
    expect(global.fetch).not.toHaveBeenCalled();
    expect(mockUploadData).toHaveBeenCalledTimes(4);
    expect(mockDownloadData).toHaveBeenCalledTimes(4);
    expect(result.documents.profilePhotoUri).toContain('/profile-');
    expect(result.documents.licensePhotoUri).toContain('/license-');
    expect(result.documents.inePhotoUri).toContain('/ine-');
    expect(result.documents.circulationCardPhotoUri).toContain('/circulation-');
    expect(result.documents.profilePhotoUri).toMatch(/^protected\/us-east-1:identity-1\/providers\/driver-user-1\//);
    expect(result.documents.licensePhotoUri).toMatch(/^private\/us-east-1:identity-1\/providers\/driver-user-1\//);
    expect(result.documents.inePhotoUri).toMatch(/^private\/us-east-1:identity-1\/providers\/driver-user-1\//);
    expect(result.documents.circulationCardPhotoUri).toMatch(/^private\/us-east-1:identity-1\/providers\/driver-user-1\//);
    expect(mockUploadData).toHaveBeenCalledWith(expect.objectContaining({
      path: expect.any(Function),
      options: expect.objectContaining({
        checksumAlgorithm: 'crc-32',
        contentType: 'image/jpeg',
      }),
    }));
    expect(progress[0]).toEqual({ completed: 0, total: 4 });
    expect(progress[progress.length - 1]).toEqual({ completed: 4, total: 4 });
  });

  it('stores the INE reverse as a separate private JPEG', async () => {
    const result = await uploadProviderDocumentsIfNeeded(sessionUser, createAccount({
      ...localDocuments,
      ineBackPhotoUri: 'file:///ine-back.jpg',
    }));

    expect(mockUploadData).toHaveBeenCalledTimes(5);
    expect(result.documents.ineBackPhotoUri).toMatch(/^private\/us-east-1:identity-1\/providers\/driver-user-1\/ine-back-/);
    expect(result.documents.ineBackPhotoUri).not.toEqual(result.documents.inePhotoUri);
  });

  it('rejects the registration when S3 returns an invalid JPEG header', async () => {
    mockDownloadData.mockImplementation(() => ({
      result: Promise.resolve({ body: { blob: async () => createBlob(invalidBytes) } }),
    }));

    await expect(uploadProviderDocumentsIfNeeded(sessionUser, createAccount(localDocuments)))
      .rejects.toThrow('La imagen almacenada no es válida.');
  });

  it('skips documents that already point to stored provider keys', async () => {
    const storedDocuments: DriverAccount['documents'] = {
      profilePhotoUri: 'protected/identity/providers/driver-user-1/profile-1.jpg',
      licensePhotoUri: 'private/identity/providers/driver-user-1/license-1.jpg',
      inePhotoUri: 'private/identity/providers/driver-user-1/ine-1.jpg',
      circulationCardPhotoUri: 'private/identity/providers/driver-user-1/circulation-1.jpg',
    };

    const account = createAccount(storedDocuments);
    const result = await uploadProviderDocumentsIfNeeded(sessionUser, account);

    expect(mockUploadData).not.toHaveBeenCalled();
    expect(result.documents).toEqual(storedDocuments);
    expect(hasProviderDocumentsNeedingUpload(sessionUser, account)).toBe(false);
  });
});
