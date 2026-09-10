import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Image, ImageProps, StyleSheet, Text, View } from 'react-native';
import { getUrl } from 'aws-amplify/storage';

interface S3ImageProps extends Omit<ImageProps, 'source'> {
  path: string;
  fallbackInitials?: string;
}

type CachedUrl = { url: string; expiresAt: number };

const urlCache = new Map<string, CachedUrl>();
const URL_EXPIRY_SAFETY_MS = 60 * 1000;

const isDirectUri = (path: string) =>
  path.startsWith('http://') || path.startsWith('https://') || path.startsWith('file://') || path.startsWith('content://');

const getValidCachedUrl = (path: string): string | null => {
  const cached = urlCache.get(path);
  return cached && cached.expiresAt > Date.now() ? cached.url : null;
};

/** Renders an S3 object through a fresh, short-lived URL signed by Cognito. */
export const S3Image: React.FC<S3ImageProps> = ({ path, style, fallbackInitials, ...props }) => {
  const initialCachedUrl = path && !isDirectUri(path) ? getValidCachedUrl(path) : null;
  const [uri, setUri] = useState<string | null>(path && isDirectUri(path) ? path : initialCachedUrl);
  const [loading, setLoading] = useState(Boolean(path) && !isDirectUri(path) && !initialCachedUrl);
  const [refreshToken, setRefreshToken] = useState(0);
  const [retriedPath, setRetriedPath] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;

    const resolvePath = async () => {
      if (!path) {
        if (isMounted) {
          setUri(null);
          setLoading(false);
        }
        return;
      }

      if (isDirectUri(path)) {
        if (isMounted) {
          setUri(path);
          setLoading(false);
        }
        return;
      }

      const cachedUrl = getValidCachedUrl(path);
      if (cachedUrl) {
        if (isMounted) {
          setUri(cachedUrl);
          setLoading(false);
        }
        return;
      }

      try {
        if (isMounted) {
          setUri(null);
          setLoading(true);
        }

        const result = await getUrl({
          path,
          options: { expiresIn: 3600 },
        } as any);
        const expiresAt = Math.max(Date.now(), result.expiresAt.getTime() - URL_EXPIRY_SAFETY_MS);
        const newUrl = result.url.toString();

        urlCache.set(path, { url: newUrl, expiresAt });

        if (isMounted) setUri(newUrl);
      } catch {
        if (isMounted) setUri(null);
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    void resolvePath();

    return () => {
      isMounted = false;
    };
  }, [path, refreshToken]);

  if (loading && !uri) {
    return (
      <View style={[style, styles.loaderContainer]}>
        <ActivityIndicator size="small" color="#666" />
      </View>
    );
  }

  if (!uri) {
    return (
      <View style={[style, styles.errorPlaceholder]}>
        {fallbackInitials ? <Text style={styles.fallbackText}>{fallbackInitials}</Text> : null}
      </View>
    );
  }

  return (
    <Image
      {...props}
      source={{ uri }}
      style={style}
      onError={(event) => {
        props.onError?.(event);

        if (!isDirectUri(path) && retriedPath !== path) {
          urlCache.delete(path);
          setRetriedPath(path);
          setUri(null);
          setLoading(true);
          setRefreshToken((value) => value + 1);
          return;
        }

        setUri(null);
        setLoading(false);
      }}
    />
  );
};

const styles = StyleSheet.create({
  loaderContainer: {
    alignItems: 'center',
    backgroundColor: '#1E1E1E',
    justifyContent: 'center',
  },
  errorPlaceholder: {
    alignItems: 'center',
    backgroundColor: '#2C2C2E',
    justifyContent: 'center',
  },
  fallbackText: {
    color: '#FFFFFF',
    fontSize: 26,
    fontWeight: '700',
  },
});
