/**
 * GODELUX — Design Tokens
 * Paleta: Negro profundo + Amarillo Oro (premium / elegante)
 */

export const C = {
    // ─── Fondos ────────────────────────────────────────────
    bgPrimary: '#0A0A0A',           // Negro profundo (fondo global)
    bgSecondary: '#111111',           // Negro suave (cards secundarias)
    bgCard: '#1A1A1A',           // Card oscura general
    bgCardLight: '#222222',           // Card con ligero lift
    bgOverlay: 'rgba(0,0,0,0.82)',  // Modal backdrop

    // ─── Amarillo / Oro ────────────────────────────────────
    gold: '#F5C518',           // Acento principal (IMDb gold)
    goldLight: '#FFD94A',           // Hover / shine
    goldDark: '#C9A000',           // Pressed / borde dorado
    goldMuted: 'rgba(245,197,24,0.14)', // Fondo tenue dorado (tier cards)
    goldGlow: 'rgba(245,197,24,0.30)', // Sombra/glow dorado

    // ─── Texto ─────────────────────────────────────────────
    textPrimary: '#FFFFFF',           // Título principal
    textSecond: '#C4C4C4',           // Subtítulo / descripción
    textMuted: '#6B6B6B',           // Placeholder / deshabilitado
    textOnGold: '#0A0A0A',           // Texto oscuro sobre botones dorados

    // ─── Bordes ────────────────────────────────────────────
    border: '#2A2A2A',           // Borde oscuro
    borderMd: '#333333',           // Borde medio
    borderGold: '#F5C518',           // Borde dorado (selección)

    // ─── Estado ────────────────────────────────────────────
    success: '#22c55e',           // Completado / OK
    error: '#ef4444',           // Error / cancelado
    warning: '#f59e0b',           // Advertencia
} as const;

export type ColorKey = keyof typeof C;
