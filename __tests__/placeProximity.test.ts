import {
  anchorCellKey,
  buildAutocompleteBody,
  buildLocationBias,
  haversineKm,
  isValidAnchor,
  rankRecentsByProximity,
  resolveSearchAnchor,
} from '../src/utils/placeProximity';

// Tepic, Nayarit (~ fallback histórico de la app) y Guadalajara.
const TEPIC = { latitude: 21.5, longitude: -104.9 };
const GDL = { latitude: 20.6597, longitude: -103.3496 };

describe('placeProximity', () => {
  it('valida anclas y rechaza (0,0) e inválidas', () => {
    expect(isValidAnchor(TEPIC)).toBe(true);
    expect(isValidAnchor({ latitude: 0, longitude: 0 })).toBe(false);
    expect(isValidAnchor(null)).toBe(false);
    expect(isValidAnchor({ latitude: NaN, longitude: -100 })).toBe(false);
    expect(isValidAnchor({ latitude: 91, longitude: 0 })).toBe(false);
  });

  it('resuelve el ancla por prioridad: origen > GPS > null', () => {
    expect(resolveSearchAnchor(TEPIC, GDL)).toEqual(TEPIC);
    expect(resolveSearchAnchor(null, GDL)).toEqual(GDL);
    expect(resolveSearchAnchor(null, undefined)).toBeNull();
  });

  it('particiona la caché por celda: ciudades distintas, claves distintas', () => {
    expect(anchorCellKey(TEPIC)).not.toBe(anchorCellKey(GDL));
    expect(anchorCellKey(null)).toBe('global');
    // Misma zona (~1 km) comparte celda.
    expect(anchorCellKey(TEPIC)).toBe(anchorCellKey({ latitude: 21.501, longitude: -104.901 }));
  });

  it('genera locationBias + origin solo cuando hay ancla', () => {
    const withAnchor = buildAutocompleteBody('tacos', { sessionToken: 's1', anchor: TEPIC });
    expect(withAnchor.locationBias).toEqual(buildLocationBias(TEPIC));
    expect(withAnchor.origin).toEqual({ latitude: 21.5, longitude: -104.9 });

    const global = buildAutocompleteBody('tacos', { sessionToken: 's1', anchor: null });
    expect(global.locationBias).toBeUndefined();
    expect(global.origin).toBeUndefined();
  });

  it('haversine: Tepic–GDL ≈ 200 km', () => {
    const km = haversineKm(TEPIC.latitude, TEPIC.longitude, GDL.latitude, GDL.longitude);
    expect(km).toBeGreaterThan(150);
    expect(km).toBeLessThan(260);
  });

  it('rankea recientes: cercanos primero, lejanos conservan recencia', () => {
    const items = [
      { id: 'gdl', destCoords: { ...GDL } },
      { id: 'tepic-cerca', destCoords: { latitude: 21.51, longitude: -104.91 } },
      { id: 'sin-coords', destCoords: null },
    ];
    const ranked = rankRecentsByProximity(items, TEPIC, (it) => it.destCoords);
    expect(ranked.map((it) => it.id)).toEqual(['tepic-cerca', 'gdl', 'sin-coords']);
  });

  it('sin ancla devuelve la lista intacta', () => {
    const items = [{ id: 'a' }, { id: 'b' }];
    expect(rankRecentsByProximity(items, null, () => null)).toBe(items);
  });
});
