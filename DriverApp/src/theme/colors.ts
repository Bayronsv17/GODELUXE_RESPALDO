/**
 * GODELUX — Design Tokens
 * Paleta: Negro profundo + Amarillo Oro (premium / elegante)
 */

export const C = {
    // ─── Fondos ────────────────────────────────────────────
    bgPrimary: '#FFFFFF',           // Blanco (fondo global)
    bgSecondary: '#F9F9F9',         // Gris muy claro (cards secundarias)
    bgCard: '#FFFFFF',              // Card clara general
    bgCardLight: '#F3F4F6',         // Card con ligero lift
    bgOverlay: 'rgba(0,0,0,0.4)',   // Modal backdrop
    surface: '#FFFFFF',
    surfaceMuted: '#F2F2F7',

    // ─── Acentos (Client app usa negro/gris oscuro como acento) ────────────────────────────────────
    gold: '#1C1C1E',                // Acento principal (gris muy oscuro/negro)
    goldLight: '#3A3A3C',           // Hover / shine
    goldDark: '#000000',            // Pressed
    goldMuted: 'rgba(28,28,30,0.1)',// Fondo tenue
    goldGlow: 'rgba(28,28,30,0.2)', // Sombra/glow

    // ─── Texto ─────────────────────────────────────────────
    textPrimary: '#1C1C1E',         // Título principal
    textSecond: '#636366',          // Subtítulo / descripción
    textMuted: '#8E8E93',           // Placeholder / deshabilitado
    textOnGold: '#FFFFFF',          // Texto claro sobre botones oscuros

    // ─── Bordes ────────────────────────────────────────────
    border: '#E5E5EA',              // Borde claro
    borderMd: '#D1D1D6',            // Borde medio
    borderGold: '#1C1C1E',          // Borde de selección

    // ─── Estado ────────────────────────────────────────────
    success: '#34C759',             // Completado / OK (iOS green)
    error: '#FF3B30',               // Error / cancelado (iOS red)
    warning: '#FF9500',             // Advertencia (iOS orange)
    primary: '#1C1C1E',
    primaryPressed: '#000000',
    danger: '#FF3B30',
    dangerPressed: '#D70015',
    textOnDanger: '#FFFFFF',
} as const;

export type ColorKey = keyof typeof C;
