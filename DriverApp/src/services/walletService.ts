/**
 * walletService.ts
 *
 * Servicio de Wallet (Stripe Connect) para conductores GO DELUXE.
 *
 * Arquitectura:
 *   DriverApp → walletService → Backend REST/Lambda → Stripe Connect API
 *
 * El backend es quien tiene el Stripe Secret Key. La app solo
 * se comunica con endpoints propios de GO DELUXE que actúan como proxy
 * seguro hacia la Stripe API.
 *
 * Endpoints requeridos en tu backend (API Gateway + Lambda):
 *   GET  /wallet/balance      → saldo disponible del conductor en Stripe
 *   GET  /wallet/transactions → historial de payouts de Stripe
 *   POST /wallet/payout       → solicitar retiro al banco vinculado
 *   GET  /wallet/account      → estado de la cuenta Stripe Connect
 *   POST /wallet/onboard      → link de onboarding Stripe Connect Express
 *
 * ESTADO ACTUAL: El backend Stripe Connect aún no está implementado.
 * La pantalla WalletScreen muestra los viajes reales desde AppSync
 * y el módulo de Stripe en estado NOT_CONNECTED hasta que el backend exista.
 */

// ─── Tipos públicos ───────────────────────────────────────────────────────────

export type TransactionType = 'TRIP_EARNING' | 'PAYOUT' | 'BONUS' | 'ADJUSTMENT' | 'FEE';
export type TransactionStatus = 'COMPLETED' | 'PENDING' | 'FAILED' | 'PROCESSING';
export type PayoutStatus = 'PENDING' | 'PROCESSING' | 'PAID' | 'FAILED' | 'CANCELED';
export type AccountStatus = 'NOT_CONNECTED' | 'PENDING_VERIFICATION' | 'RESTRICTED' | 'ACTIVE';

export interface WalletBalance {
    available: number;     // Centavos MXN disponibles para retirar (Stripe balance)
    pending: number;       // Pendientes de liquidar
    currency: string;      // 'mxn'
    lastUpdated: string;   // ISO timestamp
}

export interface WalletTransaction {
    id: string;
    type: TransactionType;
    status: TransactionStatus;
    amount: number;        // Centavos MXN (positivo = ingreso, negativo = egreso)
    net: number;           // Después de comisión
    fee: number;           // Comisión Stripe
    description: string;
    orderId?: string;      // Referencia al viaje en AppSync (para TRIP_EARNING)
    createdAt: string;     // ISO timestamp
    availableAt?: string;  // Cuándo estará disponible
}

export interface WalletPayout {
    id: string;
    amount: number;
    status: PayoutStatus;
    arrivalDate: string;
    bankLast4?: string;
    createdAt: string;
}

export interface StripeConnectAccount {
    status: AccountStatus;
    accountId?: string;        // acct_xxxx
    chargesEnabled: boolean;
    payoutsEnabled: boolean;
    requirements?: string[];
    bankLast4?: string;
    bankName?: string;
}

export interface WalletOnboardingLink {
    url: string;
    expiresAt: string;
}

import { APP_CONFIG } from '../config/appConfig';

// ─── Configuración ────────────────────────────────────────────────────────────

const API_BASE_URL = APP_CONFIG.REST_API.MAIN_BASE_URL;
const WALLET_REQUEST_TIMEOUT_MS = 10_000;

// ─── Helper HTTP ──────────────────────────────────────────────────────────────

async function walletFetch<T>(
    path: string,
    options: RequestInit = {},
    driverToken: string,
): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), WALLET_REQUEST_TIMEOUT_MS);
    try {
        const response = await fetch(`${API_BASE_URL}${path}`, {
            ...options,
            signal: controller.signal,
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${driverToken}`,
                ...options.headers,
            },
        });
        if (!response.ok) {
            const body = await response.json().catch(() => ({})) as { message?: string; error?: string };
            throw new Error(body.error ?? body.message ?? `HTTP ${response.status}`);
        }
        return (await response.json()) as T;
    } finally {
        clearTimeout(timer);
    }
}

// ─── API Pública (requiere backend implementado) ──────────────────────────────

/** Saldo actual de la wallet Stripe del conductor. */
export async function fetchWalletBalance(driverToken: string): Promise<WalletBalance> {
    return walletFetch<WalletBalance>('/wallet/balance', { method: 'GET' }, driverToken);
}

/** Historial de payouts de Stripe (paginado). */
export async function fetchStripeTransactions(
    driverToken: string,
    opts: { limit?: number; startingAfter?: string } = {},
): Promise<WalletTransaction[]> {
    const params = new URLSearchParams();
    if (opts.limit) params.append('limit', String(opts.limit));
    if (opts.startingAfter) params.append('starting_after', opts.startingAfter);
    const query = params.toString() ? `?${params.toString()}` : '';
    return walletFetch<WalletTransaction[]>(`/wallet/transactions${query}`, { method: 'GET' }, driverToken);
}

/** Solicita un payout al banco vinculado. amount=0 retira todo el balance disponible. */
export async function requestPayout(driverToken: string, amountCents = 0): Promise<WalletPayout> {
    return walletFetch<WalletPayout>(
        '/wallet/payout',
        { method: 'POST', body: JSON.stringify({ amount: amountCents }) },
        driverToken,
    );
}

/** Estado actual de la cuenta Stripe Connect del conductor. */
export async function fetchStripeAccount(driverToken: string): Promise<StripeConnectAccount> {
    return walletFetch<StripeConnectAccount>('/wallet/account', { method: 'GET' }, driverToken);
}

/** Genera un link de onboarding Stripe Connect Express (para vincular banco). */
export async function generateOnboardingLink(
    driverToken: string,
    returnUrl = 'godeluxe://wallet',
    refreshUrl = 'godeluxe://wallet/refresh',
): Promise<WalletOnboardingLink> {
    return walletFetch<WalletOnboardingLink>(
        '/wallet/onboard',
        { method: 'POST', body: JSON.stringify({ return_url: returnUrl, refresh_url: refreshUrl }) },
        driverToken,
    );
}

// ─── Helpers de conversión (AppSync Order → WalletTransaction) ────────────────

/** Comisión de plataforma GO DELUXE (20%). Ajustar cuando esté definido por tier. */
const PLATFORM_FEE_RATE = 0.20;

/**
 * Convierte una Order completada de AppSync en un WalletTransaction local.
 * Se usa mientras el backend Stripe no esté disponible para mostrar
 * datos reales de viajes al conductor.
 */
export function orderToWalletTransaction(order: {
    id: string;
    fareTotal?: number | null;
    createdAt?: string | null;
    originAddress?: string | null;
    destAddress?: string | null;
    status: string;
}): WalletTransaction {
    const fareTotal = order.fareTotal ?? 0;
    // fareTotal viene en pesos; convertimos a centavos para consistencia con Stripe
    const amountCents = Math.round(fareTotal * 100);
    const feeCents = Math.round(amountCents * PLATFORM_FEE_RATE);
    const netCents = amountCents - feeCents;

    const origin = order.originAddress ?? 'Origen';
    const dest = order.destAddress ?? 'Destino';
    const descLabel = origin !== 'Origen' || dest !== 'Destino'
        ? `${origin} → ${dest}`
        : 'Viaje completado';

    return {
        id: order.id,
        type: 'TRIP_EARNING',
        status: 'COMPLETED',
        amount: amountCents,
        net: netCents,
        fee: feeCents,
        description: `Viaje · ${descLabel}`,
        orderId: order.id,
        createdAt: order.createdAt ?? new Date().toISOString(),
    };
}
