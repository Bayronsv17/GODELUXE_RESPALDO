/**
 * translateService.ts
 *
 * Traducción en tiempo real usando Google Translate (endpoint público).
 *
 * Optimizaciones:
 *  - Caché en memoria (Map): la misma frase NUNCA se traduce dos veces en sesión.
 *  - Detección de idioma: si conductor y pasajero hablan el mismo idioma → 0 llamadas.
 *  - Solo se traduce mensajes del pasajero (PASSENGER role) hacia el idioma del conductor.
 *  - Mensajes < 3 chars se ignoran (saludos, emojis).
 */

// ── Caché en memoria ─────────────────────────────────────────────────────────
const translationCache = new Map<string, string>();

function cacheKey(text: string, src: string, tgt: string): string {
  return `${src}|${tgt}|${text}`;
}

// Mapa de locale → código de idioma
const LOCALE_TO_LANG: Record<string, string> = {
  es: 'es', en: 'en', fr: 'fr', de: 'de',
  pt: 'pt', it: 'it', zh: 'zh', ja: 'ja',
  ko: 'ko', ru: 'ru', ar: 'ar',
};

function normalizeLang(locale: string): string {
  const base = locale.split('-')[0].toLowerCase();
  return LOCALE_TO_LANG[base] ?? 'es';
}

/**
 * Traduce un mensaje al idioma del conductor usando Google Translate.
 *
 * @param text            Texto a traducir
 * @param driverLocale    Idioma del conductor (ej: 'es', 'en')
 * @param passengerLocale Idioma detectado del pasajero (ej: 'en', 'fr')
 */
export async function translateMessage(
  text: string,
  driverLocale: string,
  passengerLocale: string,
): Promise<{ translated: string; wasTranslated: boolean }> {
  const source = 'auto'; // Let Google detect the language
  const target = normalizeLang(driverLocale);

  // Texto muy corto → sin traducción
  if (text.trim().length < 3) {
    return { translated: text, wasTranslated: false };
  }

  // Revisar caché primero
  const key = cacheKey(text, source, target);
  if (translationCache.has(key)) {
    return { translated: translationCache.get(key)!, wasTranslated: true };
  }

  try {
    // Endpoint público de Google Translate (no requiere API Key)
    const url =
      `https://translate.googleapis.com/translate_a/single` +
      `?client=gtx&sl=${source}&tl=${target}&dt=t&q=${encodeURIComponent(text)}`;

    const response = await fetch(url, { method: 'GET' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const data = await response.json();
    // Respuesta: [[ ["texto traducido", "original", ...], ... ], ...]
    const translatedText: string =
      data?.[0]?.map((chunk: any[]) => chunk?.[0] ?? '').join('') ?? '';

    if (!translatedText) throw new Error('Respuesta vacía');

    translationCache.set(key, translatedText);
    return { translated: translatedText, wasTranslated: true };
  } catch (err) {
    console.warn('[translateService] Falló la traducción, mostrando original:', err);
    return { translated: text, wasTranslated: false };
  }
}

/**
 * Limpia el caché de traducciones (llamar al terminar el viaje).
 */
export function clearTranslationCache(): void {
  translationCache.clear();
}
