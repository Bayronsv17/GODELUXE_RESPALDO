/**
 * paymentService.ts
 *
 * Capa de integraciÃ³n para interactuar con la funciÃ³n Lambda de pagos de Stripe de GO DELUXE.
 * Este servicio proporciona la lÃ³gica para capturar PaymentIntents creados previamente
 * en el flujo de viaje.
 */

import { fetchAuthSession } from 'aws-amplify/auth';
import { APP_CONFIG } from '../config/appConfig';

interface CaptureResponse {
    paymentIntentId: string;
    status: string;
    amountCapturedCents?: number | null;
    currency?: string | null;
    error?: string;
    details?: string;
}

/**
 * Realiza la captura de un Stripe PaymentIntent a travÃ©s del proxy seguro (Lambda).
 *
 * @param paymentIntentId Identificador del PaymentIntent de Stripe (e.g. pi_xxx)
 * @param amountToCaptureCents (Opcional) Monto en centavos a cobrar. Si no se pasa, captura el total.
 * @returns Un objeto con el resultado de la transacciÃ³n.
 */
export async function capturePaymentIntent(
    paymentIntentId: string,
    amountToCaptureCents?: number,
    orderId?: string
): Promise<{
    success: boolean;
    status: string;
    amountCapturedCents?: number;
    currency?: string;
    error?: string;
}> {
    if (!paymentIntentId) {
        return {
            success: false,
            status: 'FAILED',
            error: 'No paymentIntentId provided'
        };
    }

    try {
        // 1. Obtener la sesiÃ³n activa de Cognito del conductor
        const session = await fetchAuthSession();
        const token = session.tokens?.idToken?.toString() || session.tokens?.accessToken?.toString();

        if (!token) {
            console.error('[paymentService] No Cognito token found. Conductor no autenticado.');
            return {
                success: false,
                status: 'AUTH_FAILED',
                error: 'Cognito authentication credentials missing'
            };
        }

        // 2. Construir endpoint de pagos hacia el nuevo manejador integrado en stripe-wallet
        const endpoint = `${APP_CONFIG.REST_API.MAIN_BASE_URL}/wallet/capture`;

        // 3. Realizar la peticiÃ³n POST
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), APP_CONFIG.REST_API.TIMEOUT_MS);

        const response = await fetch(endpoint, {
            method: 'POST',
            signal: controller.signal,
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({
                action: 'capture',
                paymentIntentId: paymentIntentId,
                amountToCaptureCents: amountToCaptureCents ? Math.round(amountToCaptureCents) : undefined,
                orderId
            })
        });

        clearTimeout(timeoutId);

        const data = await response.json().catch(() => ({})) as CaptureResponse;

        if (!response.ok) {
            console.error('[paymentService] Stripe capture failed:', response.status, data);
            return {
                success: false,
                status: data.status || 'FAILED_CAPTURE',
                error: data.error || data.details || `HTTP error ${response.status}`
            };
        }

        return {
            success: true,
            status: data.status,
            amountCapturedCents: data.amountCapturedCents ?? undefined,
            currency: data.currency ?? undefined
        };

    } catch (err: any) {
        const isAbort = err.name === 'AbortError';
        console.error('[paymentService] Capture connection error:', err);
        return {
            success: false,
            status: 'NETWORK_TIMEOUT',
            error: isAbort ? 'Request timed out' : err.message || 'Connection failed'
        };
    }
}
