import { APP_CONFIG } from '../config/appConfig';
import { getAuthBearerToken } from './authService';
import { getSecureData, removeSecureData, saveSecureData } from '../utils/secureStorage';

const SESSION_ID_KEY = '@godeluxe_driver_session_id';
const SESSION_TOKEN_KEY = '@godeluxe_driver_session_token';
const SESSION_REPLACED_CODE = 'SESSION_REPLACED';

export class DriverSessionError extends Error {
  code: string;
  status?: number;

  constructor(message: string, code: string, status?: number) {
    super(message);
    this.name = 'DriverSessionError';
    this.code = code;
    this.status = status;
  }
}

export const isDriverSessionReplaced = (error: unknown) =>
  error instanceof DriverSessionError && error.code === SESSION_REPLACED_CODE;

export const isDriverProviderMissing = (error: unknown) =>
  error instanceof DriverSessionError && error.code === 'PROVIDER_NOT_FOUND';

const randomHex = (bytes = 32) => {
  const values = new Uint8Array(bytes);
  const cryptoLike = (globalThis as any).crypto as { getRandomValues?: (array: Uint8Array) => Uint8Array } | undefined;
  if (cryptoLike?.getRandomValues) {
    cryptoLike.getRandomValues(values);
  } else {
    for (let i = 0; i < values.length; i += 1) {
      values[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(values, (value) => value.toString(16).padStart(2, '0')).join('');
};

const buildEndpoint = (path: string) =>
  `${APP_CONFIG.REST_API.DRIVER_BASE_URL.replace(/\/$/, '')}${path}`;

const parseApiResponse = async (response: Response) => {
  const text = await response.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { message: text };
  }
};

const requestDriverSession = async (
  path: string,
  payload: Record<string, string | null | undefined>,
): Promise<any> => {
  const authToken = await getAuthBearerToken();
  if (!authToken) {
    throw new DriverSessionError('No hay una sesion autenticada.', 'AUTH_TOKEN_MISSING');
  }

  const response = await fetch(buildEndpoint(path), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${authToken}`,
    },
    body: JSON.stringify(payload),
  });

  const data = await parseApiResponse(response);
  if (!response.ok || data?.ok === false) {
    const nested = data?.error && typeof data.error === 'object' ? data.error : null;
    throw new DriverSessionError(
      nested?.message || data?.message || (typeof data?.error === 'string' ? data.error : 'No se pudo validar la sesion.'),
      nested?.code || data?.code || 'DRIVER_SESSION_ERROR',
      response.status,
    );
  }

  return data;
};

export const getDriverCommandSession = async () => {
  const local = await getLocalDriverSession();
  if (!local) {
    throw new DriverSessionError('No hay una sesion activa del conductor.', 'DRIVER_SESSION_REQUIRED');
  }
  return local;
};

const saveLocalDriverSession = async (sessionId: string, sessionToken: string) => {
  await Promise.all([
    saveSecureData(SESSION_ID_KEY, sessionId),
    saveSecureData(SESSION_TOKEN_KEY, sessionToken),
  ]);
};

export const clearLocalDriverSession = async () => {
  await Promise.all([
    removeSecureData(SESSION_ID_KEY),
    removeSecureData(SESSION_TOKEN_KEY),
  ]);
};

export const getLocalDriverSession = async () => {
  const [sessionId, sessionToken] = await Promise.all([
    getSecureData(SESSION_ID_KEY),
    getSecureData(SESSION_TOKEN_KEY),
  ]);

  if (!sessionId || !sessionToken) return null;
  return { sessionId, sessionToken };
};

export const claimDriverSession = async (opts: { fcmToken?: string | null; reuseLocal?: boolean } = {}) => {
  const existing = opts.reuseLocal ? await getLocalDriverSession() : null;
  const sessionId = existing?.sessionId ?? randomHex(16);
  const sessionToken = existing?.sessionToken ?? randomHex(32);

  const result = await requestDriverSession('/driver/session/claim', {
    sessionId,
    sessionToken,
    fcmToken: opts.fcmToken || undefined,
  });

  await saveLocalDriverSession(sessionId, sessionToken);
  return { ...result, sessionId };
};

export const validateDriverSession = async () => {
  const local = await getLocalDriverSession();
  if (!local) {
    return claimDriverSession({ reuseLocal: false });
  }

  try {
    return await requestDriverSession('/driver/session/validate', local);
  } catch (error) {
    if (isDriverProviderMissing(error)) {
      return { ok: true, skipped: true, code: 'PROVIDER_NOT_FOUND' };
    }
    if (error instanceof DriverSessionError && error.code === 'SESSION_EXPIRED') {
      await clearLocalDriverSession();
      return claimDriverSession({ reuseLocal: false });
    }
    throw error;
  }
};

export const heartbeatDriverSession = async () => {
  const local = await getLocalDriverSession();
  if (!local) return null;
  try {
    return await requestDriverSession('/driver/session/heartbeat', local);
  } catch (error) {
    if (isDriverProviderMissing(error)) {
      return { ok: true, skipped: true, code: 'PROVIDER_NOT_FOUND' };
    }
    throw error;
  }
};

export const updateActiveSessionFcmToken = async (fcmToken: string) => {
  const local = await getLocalDriverSession();
  if (!local) {
    await claimDriverSession({ fcmToken });
    return;
  }

  await requestDriverSession('/driver/session/fcm-token', {
    ...local,
    fcmToken,
  });
};

export const clearDriverSessionFcmToken = async () => {
  const local = await getLocalDriverSession();
  if (!local) return;
  await requestDriverSession('/driver/session/fcm-token', {
    ...local,
    fcmToken: null,
  });
};

export const releaseDriverSession = async (carId?: string | null) => {
  const local = await getLocalDriverSession();
  if (!local) return;

  await requestDriverSession('/driver/session/release', {
    ...local,
    carId: carId || undefined,
  });
  await clearLocalDriverSession();
};
