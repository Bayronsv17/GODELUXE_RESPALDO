import { withinPickupRadius } from '../pickup-radius.js';
import { buildOrderPushData, parsePendingOrderRecord } from './order-offer.js';

export class OrderPushDispatchError extends Error {
  constructor(failedCount) {
    super('One or more order notifications could not be dispatched');
    this.name = 'OrderPushDispatchError';
    this.code = 'FCM_DISPATCH_PARTIAL_FAILURE';
    this.failedCount = failedCount;
  }
}

export function createOrderPushDispatcher({ targetRepository, fcm, ttlSeconds = 60, cutoverAt, clock = () => Date.now() }) {
  return {
    async dispatchRecord(record) {
      const offer = parsePendingOrderRecord(record, { now: clock(), ttlSeconds, cutoverAt });
      if (!offer) return { ignored: true, sent: 0, failed: 0 };

      const targets = await targetRepository.listEligiblePushTargets(offer.orderType, offer.paymentProvider);
      const seenTokens = new Set();
      const uniqueTargets = (targets ?? []).filter(target => {
        const token = typeof target?.fcmToken === 'string' ? target.fcmToken.trim() : '';
        const pickup = record.dynamodb.NewImage;
        if (!withinPickupRadius(target.latitude, target.longitude,
          pickup.originLatitude?.N === undefined ? undefined : Number(pickup.originLatitude.N),
          pickup.originLongitude?.N === undefined ? undefined : Number(pickup.originLongitude.N))) return false;
        if (!token || seenTokens.has(token)) return false;
        seenTokens.add(token);
        return true;
      });
      const data = buildOrderPushData(offer);
      const results = await Promise.allSettled(uniqueTargets.map(target => fcm.send({
        token: target.fcmToken,
        data,
        ttlSeconds,
        collapseKey: `order-${offer.orderId}`,
      })));
      const failed = results.filter(result => result.status === 'rejected').length;
      if (failed) throw new OrderPushDispatchError(failed);
      return { ignored: false, sent: results.length, failed: 0, orderId: offer.orderId, offerId: offer.offerId };
    },
  };
}
