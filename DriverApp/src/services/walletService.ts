/**
 * walletService.ts
 *
 * Servicio de Wallet (Stripe Connect) para conductores GO DELUXE.
 *
 * Arquitectura:
 *   DriverApp â†’ walletService â†’ Backend REST/Lambda (Stripe Connect Payouts)
 *
 * El backend maneja la creaciÃ³n de transfers automÃ¡ticamente despuÃ©s de que el pasajero paga.
 * La app del conductor consume:
 *   1. Verificar estado de cuenta Stripe Connect (vÃ­a GraphQL)
 *   2. Completar onboarding Stripe Connect (REST)
 *   3. Consultar saldo disponible (REST)
 *   4. Consultar historial de payouts (REST)
 *   5. Suscripciones a eventos de payout y estado Stripe (vÃ­a GraphQL)
 */

import { APP_CONFIG } from '../config/appConfig';
import { client } from './amplifyConfig';
import { onPayoutUpdated, onProviderStripeUpdated } from '../graphql/subscriptions';

// â”€â”€â”€ Tipos y Interfaces â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export type TransactionType = 'TRIP_EARNING' | 'PAYOUT' | 'BONUS' | 'ADJUSTMENT' | 'FEE';
export type TransactionStatus = 'COMPLETED' | 'PENDING' | 'FAILED' | 'PROCESSING';
export type PayoutStatus = 'PENDING' | 'PROCESSING' | 'PAID' | 'FAILED' | 'CANCELED';
export type AccountStatus = 'NOT_CONNECTED' | 'PENDING_VERIFICATION' | 'VERIFIED' | 'RESTRICTED' | 'ACTIVE';

export interface WalletBalance {
    available: number;     // Centavos MXN disponibles para retirar (Stripe balance)
    pending: number;       // Pendientes de liquidar
    currency: string;      // 'MXN'
    lastUpdated: string;   // ISO timestamp
    saldoTarjetaCents: number;
    comisionEfectivoPendienteCents: number;
    balanceGeneralCents: number;
    isBlocked: boolean;
    weekStart?: string | null;
    lastMovementAt?: string | null;
}

export interface WalletTransaction {
    id: string;
    type: TransactionType;
    status: TransactionStatus;
    amount: number;        // Centavos MXN (positivo = ingreso, negativo = egreso)
    net: number;           // DespuÃ©s de comisiÃ³n
    fee: number;           // ComisiÃ³n Stripe
    description: string;
    orderId?: string;      // Referencia al viaje en AppSync (para TRIP_EARNING)
    createdAt: string;     // ISO timestamp
    availableAt?: string;  // CuÃ¡ndo estarÃ¡ disponible
    paymentMethod?: 'CASH' | 'CARD' | 'PENDING'; // CASH = Efectivo, CARD = Tarjeta, PENDING = resolviendo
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

/**
 * Payout history belongs to the Connect account, not to its current ability to
 * receive new payouts. An account can retain valid historical payouts while
 * verification is pending or it is temporarily restricted.
 */
export const canLoadPayoutHistory = (account: StripeConnectAccount | null | undefined) =>
    Boolean(account?.accountId && account.status !== 'NOT_CONNECTED');

export interface WalletOnboardingLink {
    url: string;
    expiresAt: string;
}

export interface DriverBalance {
    id: string;
    providerUserId: string;
    weekStart: string;
    saldoTarjetaCents: number;
    comisionEfectivoPendienteCents: number;
    balanceGeneralCents: number;
    isBlocked: boolean;
    lastMovementAt?: string | null;
}

export interface DriverBalanceMovement {
    id: string;
    providerUserId: string;
    balanceId: string;
    orderId?: string | null;
    movementType: string;
    paymentMethod: 'CARD' | 'CASH' | 'PAYOUT' | 'ADJUSTMENT';
    grossCents: number;
    platformFeeCents: number;
    netCents: number;
    saldoTarjetaDeltaCents: number;
    comisionEfectivoDeltaCents: number;
    balanceGeneralDeltaCents: number;
    idempotencyKey: string;
    currency: string;
    occurredAt: string;
}

export interface WalletTripOrder {
    id: string;
    fareTotal?: number | null;
    createdAt?: string | null;
    originAddress?: string | null;
    destAddress?: string | null;
    status?: string | null;
    paymentIntentId?: string | null;
    paymentStatus?: string | null;
    paymentProvider?: string | null;
}

export interface WalletTripPage {
    items: WalletTripOrder[];
    nextToken: string | null;
    hasMore: boolean;
}

export interface WalletTransactionPage {
    items: WalletTransaction[];
    nextToken: string | null;
    hasMore: boolean;
}

export interface WalletSettleResponse {
    balance: DriverBalance;
    movement: DriverBalanceMovement;
    isBlocked: boolean;
}

const parseApiResponse = async (response: Response): Promise<any> => {
    const text = await response.text();
    if (!text) return {};

    try {
        return JSON.parse(text);
    } catch {
        return { message: text };
    }
};

const buildApiErrorMessage = (data: any, status: number, fallback: string): string => {
    const rawMessage = data?.error || data?.message || data?.details;
    if (typeof rawMessage === 'string' && rawMessage.trim()) {
        if (rawMessage.trim().toLowerCase() === 'internal server error') {
            return 'No se pudo iniciar la vinculación bancaria. Intenta de nuevo en unos minutos.';
        }
        return rawMessage.trim();
    }

    return status >= 500
        ? 'El servidor de pagos no pudo procesar la solicitud. Intenta de nuevo en unos minutos.'
        : fallback;
};

// â”€â”€â”€ Helper de DecodificaciÃ³n de JWT (React Native Safe) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/* eslint-disable no-bitwise, no-div-regex */
function b64Decode(input: string): string {
    const str = input.replace(/=+$/, '');
    let output = '';
    if (str.length % 4 === 1) {
        throw new Error("'atob' failed: The string to be decoded is not correctly encoded.");
    }
    for (
        let bc = 0, bs = 0, buffer, idx = 0;
        (buffer = str.charAt(idx++));
        ~buffer && ((bs = bc % 4 ? bs * 64 + buffer : buffer), bc++ % 4)
            ? (output += String.fromCharCode(255 & (bs >> ((-2 * bc) & 6))))
            : 0
    ) {
        buffer = chars.indexOf(buffer);
    }
    return output;
}
/* eslint-enable no-bitwise, no-div-regex */

export function getUserIdFromToken(token: string): string | null {
    try {
        const parts = token.split('.');
        if (parts.length !== 3) return null;
        const payloadB64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
        const decoded = b64Decode(payloadB64);
        const payload = JSON.parse(decoded);
        return payload.sub || null;
    } catch {
        return null;
    }
}

// â”€â”€â”€ API REST & GraphQL Stripe Connect â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

/**
 * 1. Verificar Estado de Cuenta Stripe (REST)
 * Consulta el estado actual de vinculaciÃ³n de Stripe Connect llamando directamente al backend REST.
 */
export async function fetchStripeAccount(
    driverToken: string,
    options: { signal?: AbortSignal } = {},
): Promise<StripeConnectAccount> {
    const endpoint = `${APP_CONFIG.REST_API.MAIN_BASE_URL}/wallet/account`;
    const response = await fetch(endpoint, {
        method: 'GET',
        headers: {
            'Authorization': `Bearer ${driverToken}`
        },
        signal: options.signal,
    });

    const data = await parseApiResponse(response);
    if (!response.ok) {
        throw new Error(buildApiErrorMessage(
            data,
            response.status,
            'No se pudo consultar el estado de Stripe Connect.',
        ));
    }

    const stripeAccountStatus = (data.status || 'NOT_CONNECTED') as AccountStatus;
    const stripeExternalAccountLast4 = data.bankLast4 || undefined;
    const stripeExternalAccountBank = data.bankName || (stripeExternalAccountLast4 ? 'Cuenta de débito' : undefined);

    return {
        status: stripeAccountStatus,
        accountId: data.accountId || undefined,
        chargesEnabled: stripeAccountStatus === 'ACTIVE',
        payoutsEnabled: stripeAccountStatus === 'ACTIVE',
        bankLast4: stripeExternalAccountLast4,
        bankName: stripeExternalAccountBank,
    };
}

/**
 * 2. Iniciar Onboarding de Stripe Connect (REST)
 * Genera el link de Stripe onboarding (KYC).
 */
export async function generateOnboardingLink(
    driverToken: string,
    returnUrl = 'godeluxe://stripe-onboarding/return',
    refreshUrl = 'godeluxe://stripe-onboarding/refresh'
): Promise<WalletOnboardingLink> {
    const endpoint = `${APP_CONFIG.REST_API.MAIN_BASE_URL}/wallet/onboard`;
    const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${driverToken}`
        },
        body: JSON.stringify({ returnUrl, refreshUrl })
    });

    const data = await parseApiResponse(response);

    if (!response.ok) {
        throw new Error(buildApiErrorMessage(
            data,
            response.status,
            `No se pudo generar el enlace de vinculación (HTTP ${response.status}).`,
        ));
    }

    const url = data.url;
    if (!url) {
        throw new Error('El servidor de pagos no devolvió una URL de vinculación.');
    }

    return {
        url,
        expiresAt: new Date(Date.now() + 5 * 60000).toISOString()
    };
}

/**
 * 3. Consultar Saldo Disponible (REST)
 * Consulta el saldo actual en Stripe del conductor.
 */
export async function fetchWalletBalance(
    driverToken: string,
    options: { signal?: AbortSignal } = {},
): Promise<WalletBalance> {
    const endpoint = `${APP_CONFIG.REST_API.MAIN_BASE_URL}/wallet/balance`;
    const response = await fetch(endpoint, {
        method: 'GET',
        headers: {
            'Authorization': `Bearer ${driverToken}`
        },
        signal: options.signal,
    });

    const data = await parseApiResponse(response);
    if (!response.ok) {
        throw new Error(data.error || 'No se pudo consultar el saldo en Stripe.');
    }

    return {
        available: data.available ?? 0,
        pending: data.pending ?? 0,
        currency: (data.currency || 'MXN').toUpperCase(),
        lastUpdated: new Date().toISOString(),
        saldoTarjetaCents: data.saldoTarjetaCents ?? 0,
        comisionEfectivoPendienteCents: data.comisionEfectivoPendienteCents ?? 0,
        balanceGeneralCents: data.balanceGeneralCents ?? 0,
        isBlocked: Boolean(data.isBlocked),
        weekStart: data.weekStart ?? null,
        lastMovementAt: data.lastMovementAt ?? null,
    };
}

export async function settleWalletTrip(
    driverToken: string,
    orderId: string
): Promise<WalletSettleResponse> {
    const endpoint = `${APP_CONFIG.REST_API.MAIN_BASE_URL}/wallet/trips/settle`;
    const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${driverToken}`
        },
        body: JSON.stringify({ orderId })
    });

    const data = await parseApiResponse(response);
    if (!response.ok) {
        throw new Error(buildApiErrorMessage(
            data,
            response.status,
            'No se pudo cerrar el movimiento financiero del viaje.',
        ));
    }

    return data as WalletSettleResponse;
}

export async function fetchWalletTripsPage(
    driverToken: string,
    opts: { limit?: number; nextToken?: string | null; fromDate?: string | null; signal?: AbortSignal } = {}
): Promise<WalletTripPage> {
    const params = new URLSearchParams();
    if (opts.limit) params.append('limit', String(opts.limit));
    if (opts.nextToken) params.append('nextToken', opts.nextToken);
    if (opts.fromDate) params.append('fromDate', opts.fromDate);

    const endpoint = `${APP_CONFIG.REST_API.MAIN_BASE_URL}/wallet/trips${params.toString() ? `?${params.toString()}` : ''}`;
    const response = await fetch(endpoint, {
        method: 'GET',
        headers: {
            'Authorization': `Bearer ${driverToken}`
        },
        signal: opts.signal,
    });

    const data = await parseApiResponse(response);
    if (!response.ok) {
        throw new Error(data.error || data.message || 'No se pudo consultar el historial de viajes.');
    }

    return {
        items: Array.isArray(data.items) ? data.items : [],
        nextToken: data.nextToken ?? null,
        hasMore: Boolean(data.hasMore),
    };
}

/**
 * 4. Historial de Payouts (REST)
 * Obtiene el historial de depÃ³sitos realizados a la cuenta bancaria.
 */
export async function fetchStripeTransactions(
    driverToken: string,
    opts: { limit?: number; startingAfter?: string | null; fromDate?: string | null; signal?: AbortSignal } = {}
): Promise<WalletTransactionPage> {
    const params: string[] = [];
    if (opts.limit) params.push(`limit=${encodeURIComponent(String(opts.limit))}`);
    if (opts.startingAfter) params.push(`startingAfter=${encodeURIComponent(opts.startingAfter)}`);
    if (opts.fromDate) params.push(`fromDate=${encodeURIComponent(opts.fromDate)}`);
    const qs = params.join('&');
    const endpoint = `${APP_CONFIG.REST_API.MAIN_BASE_URL}/wallet/transactions${qs ? `?${qs}` : ''}`;
    const response = await fetch(endpoint, {
        method: 'GET',
        headers: {
            'Authorization': `Bearer ${driverToken}`
        },
        signal: opts.signal,
    });

    const data = await parseApiResponse(response);
    if (!response.ok) {
        throw new Error(data.error || 'No se pudo consultar el historial de payouts.');
    }

    const rawItems = Array.isArray(data) ? data : (Array.isArray(data?.items) ? data.items : []);
    const items = rawItems.map((p: any) => {
        let status: TransactionStatus = 'PENDING';
        if (p.status === 'COMPLETED' || p.status === 'paid') {
            status = 'COMPLETED';
        } else if (p.status === 'FAILED') {
            status = 'FAILED';
        } else if (p.status === 'PENDING') {
            status = 'PENDING';
        }

        return {
            id: p.id,
            type: 'PAYOUT',
            status,
            amount: p.amount, // Ya viene negativo o positivo del backend
            net: p.net ?? p.amount,
            fee: p.fee ?? 0,
            description: p.description || 'Retiro bancario',
            createdAt: p.createdAt || new Date().toISOString(),
            availableAt: p.availableAt || p.createdAt
        };
    });

    return {
        items,
        nextToken: Array.isArray(data) ? null : (data?.nextToken ?? null),
        hasMore: Array.isArray(data) ? false : Boolean(data?.hasMore),
    };
}

/**
 * Los payouts manuales no estan disponibles para conductores.
 * El backend ejecuta depositos semanales automaticos.
 */
export async function requestPayout(_driverToken: string, _amountCents = 0): Promise<WalletPayout> {
    throw new Error('Los retiros manuales estan deshabilitados. Los depositos se ejecutan automaticamente cada semana.');
}

// â”€â”€â”€ Suscripciones en Tiempo Real (GraphQL) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export function subscribeToPayoutUpdates(
    providerUserId: string,
    onNext: (payout: any) => void,
    onError?: (err: any) => void
) {
    const sub = (client.graphql({
        query: onPayoutUpdated,
        variables: { providerUserId }
    }) as any).subscribe({
        next: ({ data }: any) => {
            const raw = data?.onUpdatePayout;
            if (raw) onNext(raw);
        },
        error: (err: any) => {
            if (onError) onError(err);
        }
    });
    return () => sub.unsubscribe();
}

export function subscribeToProviderStripeUpdates(
    userId: string,
    onNext: (provider: any) => void,
    onError?: (err: any) => void
) {
    const sub = (client.graphql({
        query: onProviderStripeUpdated,
        variables: { userId }
    }) as any).subscribe({
        next: ({ data }: any) => {
            const raw = data?.onUpdateProvider;
            if (raw) onNext(raw);
        },
        error: (err: any) => {
            if (onError) onError(err);
        }
    });
    return () => sub.unsubscribe();
}

// â”€â”€â”€ Conversor de Viajes a Transacciones â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const PLATFORM_FEE_RATE = 0.12;

const CARD_PAYMENT_STATUSES = new Set([
    'AUTHORIZED',
    'PENDING_CAPTURE',
    'CAPTURED',
    'SUCCEEDED',
    'PROCESSING',
    'REQUIRES_CAPTURE',
]);

const CASH_PAYMENT_STATUSES = new Set([
    'CASH',
    'CASH_CAPTURED',
]);

const normalizePaymentStatus = (status?: string | null) => (status ?? '').trim().toUpperCase();
const normalizePaymentProvider = (provider?: string | null) => (provider ?? '').trim().toUpperCase();

export function resolveWalletPaymentMethod(order: {
    paymentIntentId?: string | null;
    paymentStatus?: string | null;
    paymentProvider?: string | null;
    status?: string | null;
}): NonNullable<WalletTransaction['paymentMethod']> {
    if (order.paymentIntentId?.trim()) {
        return 'CARD';
    }

    const paymentProvider = normalizePaymentProvider(order.paymentProvider);
    if (paymentProvider === 'CASH') {
        return 'CASH';
    }

    const paymentStatus = normalizePaymentStatus(order.paymentStatus);
    if (CASH_PAYMENT_STATUSES.has(paymentStatus)) {
        return 'CASH';
    }

    if (paymentProvider === 'STRIPE' && CARD_PAYMENT_STATUSES.has(paymentStatus)) {
        return 'CARD';
    }

    if (CARD_PAYMENT_STATUSES.has(paymentStatus)) {
        return 'CARD';
    }

    return 'PENDING';
}

export function orderToWalletTransaction(order: {
    id: string;
    fareTotal?: number | null;
    createdAt?: string | null;
    originAddress?: string | null;
    destAddress?: string | null;
    status: string;
    paymentIntentId?: string | null;
    paymentStatus?: string | null;
    paymentProvider?: string | null;
}): WalletTransaction {
    const fareTotal = order.fareTotal ?? 0;
    const amountCents = Math.round(fareTotal * 100);
    const feeCents = Math.round(amountCents * PLATFORM_FEE_RATE);
    const netCents = amountCents - feeCents;

    const origin = order.originAddress ?? 'Origen';
    const dest = order.destAddress ?? 'Destino';
    const descLabel = origin !== 'Origen' || dest !== 'Destino'
        ? `${origin} -> ${dest}`
        : 'Viaje completado';

    // Un viaje solo es de tarjeta si tiene un ID de Stripe valido
    const paymentMethod = resolveWalletPaymentMethod(order);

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
        paymentMethod,
    };
}

