import React, { useState, useEffect } from 'react';
import { Image, ImageProps, ActivityIndicator, View, Text, StyleSheet } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getUrl } from 'aws-amplify/storage';

interface S3ImageProps extends Omit<ImageProps, 'source'> {
  path: string;
  fallbackInitials?: string;
}

// Caché en memoria para evitar regenerar URLs firmadas innecesariamente en la misma sesión
const urlCache = new Map<string, { url: string; expiresAt: number }>();
const CACHE_TTL_MS = 45 * 60 * 1000; // 45 minutos (S3 suele durar 60 min por defecto)
const CACHE_KEY_S3 = 's3_image_urls_cache';
let diskCacheLoaded = false;

const loadDiskCache = async () => {
  if (diskCacheLoaded) return;
  try {
    const data = await AsyncStorage.getItem(CACHE_KEY_S3);
    if (data) {
      const parsed = JSON.parse(data) as Record<string, { url: string; expiresAt: number }>;
      const now = Date.now();
      for (const [key, val] of Object.entries(parsed)) {
        if (val.expiresAt > now) {
          urlCache.set(key, val);
        }
      }
    }
  } catch (e) {
    console.warn('[S3Image] Error loading disk cache:', e);
  } finally {
    diskCacheLoaded = true;
  }
};

const saveDiskCache = async () => {
  try {
    const obj: Record<string, { url: string; expiresAt: number }> = {};
    const now = Date.now();
    for (const [key, val] of urlCache.entries()) {
      if (val.expiresAt > now) {
        obj[key] = val;
      }
    }
    await AsyncStorage.setItem(CACHE_KEY_S3, JSON.stringify(obj));
  } catch (e) {
    console.warn('[S3Image] Error saving disk cache:', e);
  }
};

/**
 * Componente para renderizar imágenes almacenadas en S3 mediante una URL firmada.
 * Incluye un sistema de caché en memoria para mejorar el rendimiento.
 */
export const S3Image: React.FC<S3ImageProps> = ({ path, style, fallbackInitials, ...props }) => {
  // Obtener valor inicial de caché síncronamente para evitar parpadeos en el montaje
  const getInitialState = () => {
    if (!path) return { initialUri: null, initialLoading: false };
    
    if (path.startsWith('http') || path.startsWith('file://') || path.startsWith('content://')) {
      return { initialUri: path, initialLoading: false };
    }
    
    const cached = urlCache.get(path);
    const now = Date.now();
    if (cached && cached.expiresAt > now) {
      if (cached.url === 'FAILED') {
        return { initialUri: null, initialLoading: false };
      }
      return { initialUri: cached.url, initialLoading: false };
    }
    
    return { initialUri: null, initialLoading: true };
  };

  const { initialUri, initialLoading } = getInitialState();
  const [uri, setUri] = useState<string | null>(initialUri);
  const [loading, setLoading] = useState(initialLoading);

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

      // 1. Si es una URL externa o local, usarla directamente
      if (path.startsWith('http') || path.startsWith('file://') || path.startsWith('content://')) {
        if (isMounted) {
          setUri(path);
          setLoading(false);
        }
        return;
      }

      // 2. Si el caché de disco no se ha cargado, cargarlo de inmediato
      if (!diskCacheLoaded) {
        await loadDiskCache();
      }

      // 3. Revisar si la tenemos en el caché y si aún es válida
      const cached = urlCache.get(path);
      const now = Date.now();
      if (cached && cached.expiresAt > now) {
        if (isMounted) {
          setUri(cached.url === 'FAILED' ? null : cached.url);
          setLoading(false);
        }
        return;
      }

      // 4. Si no está en caché o expiró, pedir una nueva firma a AWS usando la API nativa de path de Amplify v6
      try {
        if (isMounted) setLoading(true);
        console.log('[S3Image] Intentando getUrl con path:', path);

        // En Amplify v6 con configuración Gen 1 (amplifyconfiguration.json),
        // se debe usar "key" con "accessLevel: 'guest'" en lugar de "path".
        // Removemos el prefijo "public/" si existe, ya que "accessLevel: 'guest'" lo añade automáticamente.
        const cleanKey = path.startsWith('public/') ? path.substring(7) : path;

        const result = await getUrl({
          key: cleanKey,
          options: {
            accessLevel: 'guest',
            expiresIn: 3600, // 1 hora
          },
        } as any);

        console.log('[S3Image] getUrl ÉXITO:', result.url.toString());
        const newUrl = result.url.toString();

        // Guardar en el caché global de memoria
        urlCache.set(path, {
          url: newUrl,
          expiresAt: now + CACHE_TTL_MS,
        });

        // Guardar en la caché de disco persistentemente
        void saveDiskCache();

        if (isMounted) {
          setUri(newUrl);
        }
      } catch (error) {
        console.error(`[S3Image] ERROR crítico al obtener imagen: ${path}`, error);
        if (isMounted) setUri(null);
        
        // Cachear el fallo durante 5 minutos para evitar llamadas repetidas
        urlCache.set(path, {
          url: 'FAILED',
          expiresAt: now + 300000,
        });
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    resolvePath();

    return () => {
      isMounted = false;
    };
  }, [path]);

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
        {fallbackInitials ? (
          <Text style={styles.fallbackText}>{fallbackInitials}</Text>
        ) : null}
      </View>
    );
  }

  return (
    <Image
      {...props}
      source={{
        uri,
      }}
      style={style}
      onError={(e) => {
        console.warn('[S3Image] Error al cargar imagen en Image nativo:', e.nativeEvent.error);
        setUri(null);
        // También marcar como fallido en la caché para evitar reintento inmediato
        urlCache.set(path, {
          url: 'FAILED',
          expiresAt: Date.now() + 300000,
        });
      }}
    />
  );
};

const styles = StyleSheet.create({
  loaderContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#1E1E1E', // Color oscuro acorde al tema de la app
  },
  errorPlaceholder: {
    backgroundColor: '#2C2C2E',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fallbackText: {
    color: '#FFFFFF',
    fontSize: 26,
    fontWeight: '700',
  },
});
