import ReactTestRenderer from 'react-test-renderer';
import { Image } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getUrl } from 'aws-amplify/storage';
import { S3Image } from '../src/components/S3Image';

const mockGetUrl = getUrl as jest.Mock;

const signedUrl = (id: string) => `https://example.test/${id}`;

describe('S3Image', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await AsyncStorage.clear();
  });

  it('does not reuse a signed URL that expires inside the safety window', async () => {
    mockGetUrl
      .mockResolvedValueOnce({
        url: { toString: () => signedUrl('near-expiry') },
        expiresAt: new Date(Date.now() + 30_000),
      })
      .mockResolvedValueOnce({
        url: { toString: () => signedUrl('fresh') },
        expiresAt: new Date(Date.now() + 15 * 60_000),
      });

    await ReactTestRenderer.act(async () => {
      ReactTestRenderer.create(<S3Image path="public/providers/expiry/profile.jpg" />);
      await Promise.resolve();
      await Promise.resolve();
    });

    await ReactTestRenderer.act(async () => {
      ReactTestRenderer.create(<S3Image path="public/providers/expiry/profile.jpg" />);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mockGetUrl).toHaveBeenCalledTimes(2);
    expect(mockGetUrl).toHaveBeenLastCalledWith(expect.objectContaining({
      path: 'public/providers/expiry/profile.jpg',
    }));
  });

  it('requests a fresh URL once when rendering the signed image fails', async () => {
    mockGetUrl
      .mockResolvedValueOnce({
        url: { toString: () => signedUrl('expired') },
        expiresAt: new Date(Date.now() + 15 * 60_000),
      })
      .mockResolvedValueOnce({
        url: { toString: () => signedUrl('renewed') },
        expiresAt: new Date(Date.now() + 15 * 60_000),
      });

    let renderer: ReactTestRenderer.ReactTestRenderer | undefined;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(<S3Image path="public/providers/retry/profile.jpg" />);
      await Promise.resolve();
      await Promise.resolve();
    });

    await ReactTestRenderer.act(async () => {
      renderer!.root.findByType(Image).props.onError({});
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mockGetUrl).toHaveBeenCalledTimes(2);
    expect(renderer!.root.findByType(Image).props.source.uri).toBe(signedUrl('renewed'));
  });
});
