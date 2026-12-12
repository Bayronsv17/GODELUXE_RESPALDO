/**
 * S3Image — Resuelve una ruta de Amplify Storage en una URL firmada temporal y la
 * muestra en un <Image>. Equivalente al componente de DriverApp.
 *
 *  - Cache en memoria: evita re-firmar la misma ruta mientras no expire.
 *  - Refetch automático antes del expiry para evitar parpadeos.
 *  - Fallback controlado: si la ruta es null/vacía o falla, renderiza el `fallback`
 *    pasado como children (típicamente el avatar con la inicial del nombre).
 *  - Cleanup del timer de refetch en unmount.
 *  - Si la ruta llega SIN el prefijo `public/`, intenta primero con `public/` y
 *    luego sin él, para tolerar ambos formatos.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Image, ImageStyle, StyleProp } from 'react-native';
import { getUrl } from 'aws-amplify/storage';

interface S3ImageProps {
  /** Ruta S3 (no URL) tipo `public/providers/{userId}/profile-xxx.jpg` */
  path: string | null | undefined;
  /** Segundos de validez de la URL firmada. Default: 3600 (1h). */
  expiresIn?: number;
  /** Margen en segundos para refetch antes del expiry. Default: 300 (5min). */
  refreshBufferSec?: number;
  style?: StyleProp<ImageStyle>;
  /** Qué renderizar si no hay path, está cargando o falla la firma. */
  fallback: React.ReactNode;
  /** accessibilityLabel del Image cuando se renderiza. */
  accessibilityLabel?: string;
}

interface CacheEntry {
  url: string;
  expiresAtMs: number;
  inFlight?: Promise<string | null>;
}

const cache = new Map<string, CacheEntry>();

const signPath = async (path: string, expiresIn: number): Promise<string | null> => {
  try {
    if (__DEV__) console.log('[S3Image] getUrl →', { path, expiresIn });
    const result = await getUrl({
      path,
      options: { expiresIn },
    });
    if (!result?.url) {
      if (__DEV__) console.warn('[S3Image] getUrl devolvió respuesta sin url', { path, result });
      return null;
    }
    const urlString = result.url.toString();
    if (__DEV__) console.log('[S3Image] getUrl OK', { path, urlPrefix: urlString.slice(0, 80) });
    return urlString;
  } catch (err) {
    if (__DEV__) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn('[S3Image] getUrl FALLÓ', { path, message, err });
    }
    return null;
  }
};

/**
 * Verifica con un HEAD request si la URL firmada realmente responde 200.
 * Si responde 200 OK → la URL es válida y el IAM del usuario puede leer.
 * Si responde 403 → bucket policy o IAM role no autoriza.
 * Si no responde → timeout/red/bucket inaccesible.
 */
const probeUrl = async (url: string): Promise<void> => {
  if (!__DEV__) return;
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8_000);
    const res = await fetch(url, { method: 'HEAD', signal: controller.signal } as RequestInit);
    clearTimeout(timeoutId);
    console.log('[S3Image] HEAD probe →', {
      status: res.status,
      ok: res.ok,
      contentType: res.headers.get('content-type'),
      contentLength: res.headers.get('content-length'),
      etag: res.headers.get('etag'),
      corsAllowOrigin: res.headers.get('access-control-allow-origin'),
      corsExposeHeaders: res.headers.get('access-control-expose-headers'),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn('[S3Image] HEAD probe FALLÓ', { message });
  }
};

const signPathWithFallback = async (
  path: string,
  expiresIn: number,
): Promise<string | null> => {
  // Intento 1: con el path tal cual (asumiendo 'public/' incluido).
  const primary = await signPath(path, expiresIn);
  if (primary) return primary;

  // Intento 2: si el path no empieza con 'public/', agregarlo.
  if (!path.startsWith('public/')) {
    const withPrefix = `public/${path.replace(/^\/+/, '')}`;
    if (__DEV__) console.log('[S3Image] reintentando con prefijo public/', { withPrefix });
    return signPath(withPrefix, expiresIn);
  }

  // Intento 3: si el path SÍ empieza con 'public/', intentar sin él.
  if (path.startsWith('public/')) {
    const withoutPrefix = path.replace(/^public\//, '');
    if (__DEV__) console.log('[S3Image] reintentando sin prefijo public/', { withoutPrefix });
    return signPath(withoutPrefix, expiresIn);
  }

  return null;
};

const getCachedOrSign = async (
  path: string,
  expiresIn: number,
  refreshBufferSec: number,
): Promise<string | null> => {
  const now = Date.now();
  const existing = cache.get(path);
  if (existing && existing.expiresAtMs - refreshBufferSec * 1000 > now && existing.url) {
    return existing.url;
  }
  if (existing?.inFlight) {
    return existing.inFlight;
  }
  const inFlight = (async () => {
    const url = await signPathWithFallback(path, expiresIn);
    if (url) {
      cache.set(path, { url, expiresAtMs: now + expiresIn * 1000 });
    } else {
      cache.delete(path);
    }
    return url;
  })();
  cache.set(path, { url: existing?.url ?? '', expiresAtMs: existing?.expiresAtMs ?? 0, inFlight });
  const url = await inFlight;
  return url;
};

const S3Image: React.FC<S3ImageProps> = ({
  path,
  expiresIn = 3600,
  refreshBufferSec = 300,
  style,
  fallback,
  accessibilityLabel,
}) => {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelledRef = useRef(false);

  useEffect(() => {
    cancelledRef.current = false;
    setFailed(false);
    setUrl(null);

    if (!path) {
      return;
    }

    const scheduleRefresh = (expiresAtMs: number) => {
      if (refreshTimerRef.current) {
        clearTimeout(refreshTimerRef.current);
      }
      const refreshIn = Math.max(0, expiresAtMs - refreshBufferSec * 1000 - Date.now());
      refreshTimerRef.current = setTimeout(() => {
        if (cancelledRef.current) return;
        void resolve();
      }, refreshIn);
    };

    const resolve = async () => {
      const signed = await getCachedOrSign(path, expiresIn, refreshBufferSec);
      if (cancelledRef.current) return;
      if (signed) {
        if (__DEV__) {
          console.log('[S3Image] setUrl → url firmada lista, longitud=', signed.length);
          void probeUrl(signed);
        }
        setUrl(signed);
        const entry = cache.get(path);
        if (entry?.expiresAtMs) scheduleRefresh(entry.expiresAtMs);
      } else {
        if (__DEV__) console.log('[S3Image] setFailed (getUrl no devolvió URL)');
        setFailed(true);
      }
    };

    void resolve();

    return () => {
      cancelledRef.current = true;
      if (refreshTimerRef.current) {
        clearTimeout(refreshTimerRef.current);
        refreshTimerRef.current = null;
      }
    };
  }, [path, expiresIn, refreshBufferSec]);

  if (!path || failed || !url) {
    if (__DEV__) {
      console.log('[S3Image] render fallback', { hasPath: !!path, failed, hasUrl: !!url });
    }
    return <>{fallback}</>;
  }

  if (__DEV__) console.log('[S3Image] render Image con url firmada, longitud=', url.length);

  return (
    <Image
      source={{ uri: url }}
      style={style}
      accessibilityLabel={accessibilityLabel}
      onLoadStart={() => {
        if (__DEV__) console.log('[S3Image] <Image onLoadStart>', { path });
      }}
      onLoad={() => {
        if (__DEV__) console.log('[S3Image] <Image onLoad> foto cargada ✓', { path });
      }}
      onError={(e) => {
        if (__DEV__) {
          console.warn('[S3Image] <Image onError>', { path, urlPrefix: url.slice(0, 80), nativeEvent: e.nativeEvent });
        }
        cache.delete(path);
        setFailed(true);
      }}
    />
  );
};

export default S3Image;
