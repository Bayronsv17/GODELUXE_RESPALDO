import { AppError } from '../errors.js';
import { parseJsonBody } from '../contracts.js';
import { requireAdminIdentity } from './auth.js';
import { decisionBody, documentType, identifier, pageQuery } from './contracts.js';

export async function routeAdmin(event, service, config) {
  const identity = requireAdminIdentity(event, config);
  const path = event.rawPath;
  const method = event.requestContext.http.method;
  const query = event.queryStringParameters ?? {};
  let match;
  if (path === '/admin/drivers') {
    if (method === 'GET') return service.listDrivers(pageQuery(query, true));
  } else if ((match = path.match(/^\/admin\/drivers\/([^/]+)(?:\/(documents|audit|approve|reject|request-correction))?(?:\/([^/]+)\/url)?$/))) {
    let id;
    try { id = identifier(decodeURIComponent(match[1])); } catch { throw new AppError(400, 'INVALID_ID', 'Invalid driver ID'); }
    const action = match[2];
    if (match[3]) {
      if (action !== 'documents') throw new AppError(404, 'ROUTE_NOT_FOUND', 'Administrative route was not found');
      if (method === 'GET') {
        if (Object.keys(query).length) throw new AppError(400, 'UNEXPECTED_FIELDS', 'This route does not accept query parameters');
        return service.documentUrl(identity.sub, id, documentType(match[3]));
      }
    } else if (method === 'GET' && action === 'audit') return service.audit(id, pageQuery(query));
    else if (method === 'GET' && (!action || action === 'documents')) {
      if (Object.keys(query).length) throw new AppError(400, 'UNEXPECTED_FIELDS', 'This route does not accept query parameters');
      return action ? service.documents(id) : service.detail(id);
    } else if (method === 'POST' && ['approve', 'reject', 'request-correction'].includes(action)) {
      if (Object.keys(query).length) throw new AppError(400, 'UNEXPECTED_FIELDS', 'This route does not accept query parameters');
      return service.decide(identity.sub, id, action, decisionBody(parseJsonBody(event), action));
    }
  } else throw new AppError(404, 'ROUTE_NOT_FOUND', 'Administrative route was not found');
  throw new AppError(405, 'METHOD_NOT_ALLOWED', 'HTTP method is not allowed for this route');
}
