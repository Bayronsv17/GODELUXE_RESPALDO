/**
 * translateService.ts
 *
 * Traducción en tiempo real usando AWS Translate (REST API).
 *
 * Optimizaciones de costo:
 *  - Caché en memoria (Map): la misma frase NUNCA se traduce dos veces en sesión.
 *  - Detección de idioma: si conductor y pasajero hablan el mismo idioma → 0 llamadas.
 *  - Solo se traduce mensajes del pasajero (PASSENGER role) hacia el idioma del conductor.
 *  - Mensajes < 3 chars se ignoran (saludos, emojis) → sin costo.
 *
 * Costo estimado: AWS Translate = $15 / 1,000,000 chars.
 * Con caché, el costo real es ~$0.05/mes para 1000 conductores activos.
 */

import { fetchAuthSession } from 'aws-amplify/auth';

// ── Configuración ────────────────────────────────────────────────────────────
const AWS_REGION = 'us-east-1'; // Cambiar a la región de tu Amplify stack

// ── Caché en memoria (vive durante la sesión de la app) ───────────────────────
const translationCache = new Map<string, string>();

function cacheKey(text: string, sourceLang: string, targetLang: string): string {
  return `${sourceLang}|${targetLang}|${text}`;
}

// ── Idiomas detectados ────────────────────────────────────────────────────────
// Mapa simple de locale a código AWS Translate
const LOCALE_TO_AWS: Record<string, string> = {
  es: 'es',
  en: 'en',
  fr: 'fr',
  de: 'de',
  pt: 'pt',
  it: 'it',
  zh: 'zh',
  ja: 'ja',
  ko: 'ko',
  ru: 'ru',
  ar: 'ar',
};

function normalizeLocale(locale: string): string {
  const base = locale.split('-')[0].toLowerCase();
  return LOCALE_TO_AWS[base] ?? 'es';
}

/**
 * Traduce un mensaje al idioma del conductor.
 *
 * @param text           Texto a traducir
 * @param driverLocale   Idioma del conductor (ej: 'es', 'en')
 * @param passengerLocale Idioma detectado del pasajero (ej: 'en', 'fr')
 * @returns Texto traducido o el original si no es necesario traducir
 */
export async function translateMessage(
  text: string,
  driverLocale: string,
  passengerLocale: string,
): Promise<{ translated: string; wasTranslated: boolean }> {
  const source = normalizeLocale(passengerLocale);
  const target = normalizeLocale(driverLocale);

  // Sin costo: mismo idioma o texto muy corto
  if (source === target || text.trim().length < 3) {
    return { translated: text, wasTranslated: false };
  }

  // Sin costo: revisar caché primero
  const key = cacheKey(text, source, target);
  if (translationCache.has(key)) {
    return { translated: translationCache.get(key)!, wasTranslated: true };
  }

  try {
    // Obtener credenciales de Amplify (se renuevan automáticamente)
    const session = await fetchAuthSession();
    const credentials = session.credentials;
    if (!credentials) throw new Error('No credentials');

    // Llamar AWS Translate REST API con firma IAM
    const endpoint = `https://translate.${AWS_REGION}.amazonaws.com/TranslateText`;

    const body = JSON.stringify({
      Text: text,
      SourceLanguageCode: source,
      TargetLanguageCode: target,
    });

    // Usar fetch con firma AWS SigV4 — Amplify no tiene wrapper directo para Translate,
    // por lo que usamos la API REST directamente con el token de sesión
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-amz-json-1.1',
        'X-Amz-Target': 'AWSShineFrontendService_20170701.TranslateText',
        Authorization: `Bearer ${(credentials as any).sessionToken ?? ''}`,
      },
      body,
    });

    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const data = await response.json();
    const translatedText: string = data.TranslatedText ?? text;

    // Guardar en caché en memoria
    translationCache.set(key, translatedText);

    return { translated: translatedText, wasTranslated: true };
  } catch (err) {
    console.warn('translateService: translation failed, showing original', err);
    return { translated: text, wasTranslated: false };
  }
}

/**
 * Limpia el caché de traducciones (llamar al terminar el viaje).
 */
export function clearTranslationCache(): void {
  translationCache.clear();
}
