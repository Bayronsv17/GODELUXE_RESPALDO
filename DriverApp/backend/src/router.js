import {
  parseActiveTripQuery, parseAvailabilityBody, parseClaimBody, parseDeclineBody, parseDriverCarProvisionBody, parseDriverCommandBody, parseDriverOnboardingBody, parseJsonBody,
  parseConnectSessionBody, parseDriverProfileBody, parseHistoryQuery, parseLocationBody, parseMessageBody, parseNearbyQuery, parseOffersQuery, parseOnboardingLinkBody, parsePageQuery, parsePassengerFeedbackBody,
  parseBackupMethodConfirmBody, parseBackupMethodLinkBody, parseBackupMethodSetupConfirmBody, parseBackupMethodSetupIntentBody,
  parseWalletQuery,
  parseBankAccountBody,
  parseIdentityDocumentBody,
  parseSessionBody, parseSOSBody, parseTransitionBody,
} from './contracts.js';
import { requireDriverIdentity, requirePassengerIdentity } from './auth.js';
import { AppError, toHttpError } from './errors.js';
import { routeAdmin } from './admin/router.js';

const json = (statusCode, body) => ({
  statusCode,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  body: JSON.stringify(body),
});
const redirect = location => ({
  statusCode: 302,
  headers: { location, 'cache-control': 'no-store' },
  body: '',
});
const routePatterns = [
  /^\/drivers\/nearby$/,
  /^\/driver\/wallet\/redirect$/,
  /^\/driver\/wallet\/backup-redirect$/,
  /^\/passenger\/trips\/[^/]+\/driver-rating$/,
  /^\/driver\/offers$/, /^\/driver\/offers\/[^/]+\/decline$/, /^\/driver\/trips\/active$/,
  /^\/driver\/trips\/[^/]+\/claim$/, /^\/driver\/trips\/[^/]+\/transition$/,
  /^\/driver\/trips\/[^/]+\/messages$/, /^\/driver\/trips\/[^/]+\/passenger-feedback$/,
  /^\/driver\/support\/messages$/,
  /^\/driver\/emergency\/sos$/,
  /^\/driver\/car$/,
  /^\/driver\/onboarding$/,
  /^\/driver\/profile$/,
  /^\/driver\/availability$/, /^\/driver\/location$/, /^\/driver\/wallet$/, /^\/driver\/wallet\/(connect-session|bank-account|identity|onboarding-link|backup-method-link|backup-method\/(confirm|setup-intent|setup-confirm))$/,
  /^\/driver\/trips\/history$/, /^\/driver\/payouts$/,
  /^\/driver\/session\/(claim|validate|heartbeat|fcm-token|release)$/,
];
const decodeId = value => {
  try { return decodeURIComponent(value); } catch { throw new AppError(400, 'INVALID_PATH', 'Path identifier is invalid'); }
};
const authorizationHeader = headers => {
  if (!headers || typeof headers !== 'object') return null;
  const value = headers.authorization ?? headers.Authorization;
  return typeof value === 'string' && value.trim() ? value.trim() : null;
};
const sessionCommand = (service, identity, event, parser, execute) => {
  const envelope = parseDriverCommandBody(parseJsonBody(event), parser);
  return service.executeWithDriverSession(identity.sub, envelope, execute);
};

export function createRouter({ service, authConfig, passengerAuthConfig, adminService, adminConfig }) {
  return async event => {
    const requestId = event?.requestContext?.requestId ?? 'unknown';
    try {
      const method = event?.requestContext?.http?.method;
      const path = event?.rawPath;
      if (typeof method !== 'string' || typeof path !== 'string' || path.includes('//') || (path.length > 1 && path.endsWith('/'))) {
        throw new AppError(400, 'INVALID_ROUTE', 'HTTP API v2 method and exact rawPath are required');
      }
      const query = event.queryStringParameters ?? {};
      if (path === '/admin' || path.startsWith('/admin/')) {
        return json(200, await routeAdmin(event, adminService, adminConfig));
      }
      if (method === 'GET' && path === '/driver/wallet/redirect') {
        const status = query.status === 'refresh' ? 'refresh' : query.status === 'success' ? 'success' : null;
        if (!status || Object.keys(query).some(key => key !== 'status')) {
          throw new AppError(400, 'INVALID_ONBOARDING_REDIRECT', 'A valid onboarding redirect status is required');
        }
        return redirect(`godeluxe://wallet/${status}`);
      }
      if (method === 'GET' && path === '/driver/wallet/backup-redirect') {
        const status = query.status === 'success' ? 'success' : query.status === 'cancel' ? 'cancel' : null;
        const sessionId = typeof query.session_id === 'string' && /^cs_(?:test_|live_)?[A-Za-z0-9_]+$/.test(query.session_id)
          ? query.session_id
          : null;
        const allowedKeys = status === 'success' ? ['status', 'session_id'] : ['status'];
        if (!status
          || status === 'success' && !sessionId
          || Object.keys(query).some(key => !allowedKeys.includes(key))) {
          throw new AppError(400, 'INVALID_BACKUP_REDIRECT', 'A valid backup card redirect is required');
        }
        return redirect(`godeluxe://wallet/backup/${status}${sessionId ? `?session_id=${encodeURIComponent(sessionId)}` : ''}`);
      }
      if (method === 'GET' && path === '/drivers/nearby') {
        return json(200, await service.listNearbyDrivers(parseNearbyQuery(query)));
      }
      let match;
      if ((match = path.match(/^\/passenger\/trips\/([^/]+)\/driver-rating$/))) {
        const passenger = requirePassengerIdentity(event, passengerAuthConfig);
        const orderId = decodeId(match[1]);
        if (method === 'GET') return json(200, await service.getPassengerDriverRating(passenger, orderId));
        throw new AppError(405, 'METHOD_NOT_ALLOWED', 'HTTP method is not allowed for this route');
      }
      const identity = requireDriverIdentity(event, authConfig);
      const bearerToken = authorizationHeader(event.headers);
      if (method === 'GET' && path === '/driver/offers') return json(200, await service.listOffers(identity.sub, parseOffersQuery(query)));
      if (method === 'GET' && path === '/driver/trips/active') return json(200, await service.getActiveTrip(identity.sub, parseActiveTripQuery(query).carId));
      if (method === 'GET' && path === '/driver/trips/history') return json(200, await service.getTripHistory(identity.sub, parseHistoryQuery(query)));
      if (method === 'GET' && path === '/driver/wallet') return json(200, await service.getWallet(identity.sub, parseWalletQuery(query)));
      if (method === 'GET' && path === '/driver/wallet/identity') return json(200, await service.getDriverIdentityStatus(identity.sub));
      if (method === 'POST' && path === '/driver/wallet/identity') return json(200, await sessionCommand(service, identity, event, parseIdentityDocumentBody, command => service.submitDriverIdentityDocument(identity.sub, command)));
      if (method === 'GET' && path === '/driver/payouts') return json(200, await service.getPayouts(identity.sub, parsePageQuery(query)));
      if (method === 'GET' && path === '/driver/profile') return json(200, await service.getDriverProfile(identity.sub));
      if (method === 'PUT' && path === '/driver/car') return json(200, await sessionCommand(service, identity, event, parseDriverCarProvisionBody, command => service.provisionDriverCar(identity.sub, command)));
      if (method === 'POST' && path === '/driver/onboarding') return json(200, await sessionCommand(service, identity, event, parseDriverOnboardingBody, command => service.completeDriverOnboarding(identity.sub, identity, command)));
      if (method === 'GET' && path === '/driver/support/messages') return json(200, await service.listSupportMessages(identity.sub, parsePageQuery(query)));
      if (method === 'POST' && path === '/driver/session/claim') return json(200, await service.claimDriverSession(identity.sub, parseSessionBody(parseJsonBody(event))));
      if (method === 'POST' && path === '/driver/session/validate') return json(200, await service.touchDriverSession(identity.sub, parseSessionBody(parseJsonBody(event)), { allowClaim: true }));
      if (method === 'POST' && path === '/driver/session/heartbeat') return json(200, await service.touchDriverSession(identity.sub, parseSessionBody(parseJsonBody(event)), { allowClaim: true }));
      if (method === 'POST' && path === '/driver/session/fcm-token') return json(200, await service.touchDriverSession(identity.sub, parseSessionBody(parseJsonBody(event)), { updateFcmToken: true, allowClaim: false }));
      if (method === 'POST' && path === '/driver/session/release') return json(200, await service.releaseDriverSession(identity.sub, parseSessionBody(parseJsonBody(event))));
      if (method === 'PUT' && path === '/driver/availability') return json(200, await sessionCommand(service, identity, event, parseAvailabilityBody, command => service.updateAvailability(identity.sub, command)));
      if (method === 'PUT' && path === '/driver/location') return json(200, await sessionCommand(service, identity, event, parseLocationBody, command => service.updateLocation(identity.sub, command)));
      if (method === 'PUT' && path === '/driver/profile') return json(200, await service.upsertDriverProfile(identity.sub, { ...parseDriverProfileBody(parseJsonBody(event)), clientIp: event.requestContext?.http?.sourceIp }));
      if (method === 'POST' && path === '/driver/wallet/connect-session') return json(200, await sessionCommand(service, identity, event, parseConnectSessionBody, command => service.createConnectSession(identity.sub, command)));
      if (method === 'POST' && path === '/driver/wallet/bank-account') return json(200, await sessionCommand(service, identity, event, parseBankAccountBody, command => service.attachBankAccount(identity.sub, { ...command, clientIp: event.requestContext?.http?.sourceIp })));
      if (method === 'POST' && path === '/driver/wallet/onboarding-link') return json(200, await sessionCommand(service, identity, event, parseOnboardingLinkBody, command => service.createOnboardingLink(identity.sub, command)));
      if (method === 'POST' && path === '/driver/wallet/backup-method/setup-intent') return json(200, await sessionCommand(service, identity, event, parseBackupMethodSetupIntentBody, command => service.createBackupMethodSetupIntent(identity.sub, command)));
      if (method === 'POST' && path === '/driver/wallet/backup-method/setup-confirm') return json(200, await sessionCommand(service, identity, event, parseBackupMethodSetupConfirmBody, command => service.confirmBackupMethodSetupIntent(identity.sub, command)));
      if (method === 'POST' && path === '/driver/wallet/backup-method-link') return json(200, await sessionCommand(service, identity, event, parseBackupMethodLinkBody, command => service.createBackupMethodLink(identity.sub, command)));
      if (method === 'POST' && path === '/driver/wallet/backup-method/confirm') return json(200, await sessionCommand(service, identity, event, parseBackupMethodConfirmBody, command => service.confirmBackupMethod(identity.sub, command)));
      if (method === 'POST' && path === '/driver/support/messages') return json(201, await sessionCommand(service, identity, event, parseMessageBody, command => service.sendSupportMessage(identity.sub, command, { bearerToken })));
      if (method === 'POST' && path === '/driver/emergency/sos') return json(201, await sessionCommand(service, identity, event, parseSOSBody, command => service.createSOSAlert(identity.sub, command)));
      if (method === 'POST' && (match = path.match(/^\/driver\/offers\/([^/]+)\/decline$/))) return json(200, await sessionCommand(service, identity, event, parseDeclineBody, command => service.declineOffer(identity.sub, decodeId(match[1]), command)));
      if (method === 'POST' && (match = path.match(/^\/driver\/trips\/([^/]+)\/claim$/))) return json(200, await sessionCommand(service, identity, event, parseClaimBody, command => service.claimTrip(identity.sub, decodeId(match[1]), command)));
      if (method === 'POST' && (match = path.match(/^\/driver\/trips\/([^/]+)\/transition$/))) return json(200, await sessionCommand(service, identity, event, parseTransitionBody, command => service.transitionTrip(identity.sub, decodeId(match[1]), command)));
      if (method === 'POST' && (match = path.match(/^\/driver\/trips\/([^/]+)\/messages$/))) return json(201, await sessionCommand(service, identity, event, parseMessageBody, command => service.sendMessage(identity.sub, decodeId(match[1]), command, { bearerToken })));
      if (method === 'GET' && (match = path.match(/^\/driver\/trips\/([^/]+)\/messages$/))) return json(200, await service.listMessages(identity.sub, decodeId(match[1]), parsePageQuery(query)));
      if (method === 'POST' && (match = path.match(/^\/driver\/trips\/([^/]+)\/passenger-feedback$/))) return json(200, await sessionCommand(service, identity, event, parsePassengerFeedbackBody, command => service.submitPassengerFeedback(identity.sub, decodeId(match[1]), command)));
      if (routePatterns.some(pattern => pattern.test(path))) throw new AppError(405, 'METHOD_NOT_ALLOWED', 'HTTP method is not allowed for this route');
      throw new AppError(404, 'ROUTE_NOT_FOUND', 'Driver route was not found');
    } catch (error) {
      const response = toHttpError(error, requestId);
      return json(response.statusCode, response.body);
    }
  };
}
