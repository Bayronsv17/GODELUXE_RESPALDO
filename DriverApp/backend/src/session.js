import crypto from 'node:crypto';

export const hashSessionToken = (sessionToken) =>
  crypto.createHash('sha256').update(String(sessionToken ?? ''), 'utf8').digest('hex');

export const sessionResponse = (session) => ({
  activeSessionId: session?.sessionId ?? null,
  activeSessionStartedAt: session?.startedAt ?? null,
  activeSessionLastSeenAt: session?.lastSeenAt ?? null,
  activeSessionExpiresAt: null,
});

