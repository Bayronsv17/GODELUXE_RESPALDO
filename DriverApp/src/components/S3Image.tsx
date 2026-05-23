import React, { useState, useEffect } from 'react';
import { Image, ImageProps, ActivityIndicator, View, Text, StyleSheet } from 'react-native';
import { getUrl } from 'aws-amplify/storage';

interface S3ImageProps extends Omit<ImageProps, 'source'> {
  path: string;
  fallbackInitials?: string;
}

// Caché en memoria para evitar regenerar URLs firmadas innecesariamente en la misma sesión
const urlCache = new Map<string, { url: string; expiresAt: number }>();
const CACHE_TTL_MS = 45 * 60 * 1000; // 45 minutos (S3 suele durar 60 min por defecto)

/**
 * Componente para renderizar imágenes almacenadas en S3 mediante una URL firmada.
 * Incluye un sistema de caché en memoria para mejorar el rendimiento.
 */
export const S3Image: React.FC<S3ImageProps> = ({ path, style, fallbackInitials, ...props }) => {
  const [uri, setUri] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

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

      // 2. Revisar si la tenemos en el caché de memoria y si aún es válida
      const cached = urlCache.get(path);
      const now = Date.now();
      if (cached && cached.expiresAt > now) {
        if (isMounted) {
          setUri(cached.url);
          setLoading(false);
        }
        return;
      }

      // 3. Si no está en caché o expiró, pedir una nueva firma a AWS
      try {
        if (isMounted) setLoading(true);
        console.log('[S3Image] Intentando getUrl con path:', path);

        const result = await getUrl({
          key: path.replace(/^public\//, ''),
          options: {
            accessLevel: 'guest',
            expiresIn: 3600, // 1 hora
          },
        });

        console.log('[S3Image] getUrl ÉXITO:', result.url.toString());
        const newUrl = result.url.toString().replace(/\+/g, '%2B');

        // Guardar en el caché global
        urlCache.set(path, {
          url: newUrl,
          expiresAt: now + CACHE_TTL_MS,
        });

        if (isMounted) {
          setUri(newUrl);
        }
      } catch (error) {
        console.error(`[S3Image] ERROR crítico al obtener imagen: ${path}`, error);
        if (isMounted) setUri(null);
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
        // En React Native estándar, esto ayuda un poco con el caché
        headers: { Pragma: 'no-cache' } // Opcional, dependiendo de la plataforma
      }}
      style={style}
      onError={(e) => {
        console.warn('[S3Image] Error 404 al cargar imagen en Image nativo:', e.nativeEvent.error);
        setUri(null);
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
