export class AppError extends Error {
  constructor(statusCode, code, message, details) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (code, message, details) => new AppError(400, code, message, details);
export const unauthorized = (code, message) => new AppError(401, code, message);
export const forbidden = (code, message) => new AppError(403, code, message);
export const notFound = (code, message) => new AppError(404, code, message);
export const conflict = (code, message, details) => new AppError(409, code, message, details);
export const unavailable = (code, message, details) => new AppError(503, code, message, details);

export function toHttpError(error, requestId) {
  const known = error instanceof AppError;
  const statusCode = known ? error.statusCode : 500;
  const code = known ? error.code : 'INTERNAL_ERROR';
  const message = known ? error.message : 'Unexpected server error';
  const body = { error: { code, message, requestId } };
  if (known && error.details !== undefined) body.error.details = error.details;
  return { statusCode, body };
}
