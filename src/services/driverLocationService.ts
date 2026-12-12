import { DRIVER_LOCATION_UPDATE_ENDPOINT } from '../config/env';

export interface DriverLocationUpdatePayload {
  driverId: string;
  lat: number;
  lng: number;
}

export interface DriverLocationUpdateResponse {
  success: boolean;
  message: string;
}

export interface DriverLocationUpdateResult extends DriverLocationUpdateResponse {
  statusCode: number;
}

export interface ReportDriverLocationOptions {
  endpoint?: string;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 8_000;

const isRecord = (value: unknown): value is Record<string, unknown> => {
  return typeof value === 'object' && value !== null;
};

const isDriverLocationUpdateResponse = (
  value: unknown,
): value is DriverLocationUpdateResponse => {
  if (!isRecord(value)) return false;

  return typeof value.success === 'boolean' && typeof value.message === 'string';
};

const ensureValidPayload = ({ driverId, lat, lng }: DriverLocationUpdatePayload): void => {
  if (!driverId.trim()) {
    throw new Error('reportDriverLocation: driverId es obligatorio');
  }

  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    throw new Error('reportDriverLocation: lat fuera de rango');
  }

  if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
    throw new Error('reportDriverLocation: lng fuera de rango');
  }
};

const parseJsonResponse = async (response: Response): Promise<DriverLocationUpdateResponse> => {
  const rawBody = await response.text();

  if (!rawBody.trim()) {
    throw new Error('reportDriverLocation: respuesta vacía del servidor');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    throw new Error('reportDriverLocation: respuesta JSON inválida');
  }

  if (!isDriverLocationUpdateResponse(parsed)) {
    throw new Error('reportDriverLocation: contrato de respuesta inválido');
  }

  return parsed;
};

export const reportDriverLocation = async (
  payload: DriverLocationUpdatePayload,
  options: ReportDriverLocationOptions = {},
): Promise<DriverLocationUpdateResult> => {
  ensureValidPayload(payload);

  const endpoint = options.endpoint?.trim() || DRIVER_LOCATION_UPDATE_ENDPOINT?.trim();
  if (!endpoint) {
    throw new Error('reportDriverLocation: DRIVER_LOCATION_UPDATE_ENDPOINT no está configurado');
  }

  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const abortController = new AbortController();
  const relayAbort = () => abortController.abort();
  const timeoutId = setTimeout(() => abortController.abort(), timeoutMs);

  options.signal?.addEventListener('abort', relayAbort);

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers ?? {}),
      },
      body: JSON.stringify(payload),
      signal: abortController.signal,
    });

    const data = await parseJsonResponse(response);

    if (!response.ok || !data.success) {
      throw new Error(data.message || `Error HTTP ${response.status}`);
    }

    return {
      ...data,
      statusCode: response.status,
    };
  } catch (error: unknown) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('reportDriverLocation: timeout al actualizar ubicación');
    }

    throw error instanceof Error
      ? error
      : new Error('reportDriverLocation: error desconocido');
  } finally {
    clearTimeout(timeoutId);
    options.signal?.removeEventListener('abort', relayAbort);
  }
};

export default reportDriverLocation;