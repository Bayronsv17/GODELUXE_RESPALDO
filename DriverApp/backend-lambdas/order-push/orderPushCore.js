const NOTIFICATION_TITLE = "Nuevo viaje disponible";
const NOTIFICATION_BODY = "Toca para revisar la solicitud";
const PUSH_TTL_SECONDS = 60;
const PUSH_TTL_MS = PUSH_TTL_SECONDS * 1000;
export const REOFFER_DELAY_SECONDS = 120;

const SERVICE_ALIASES = new Map([
  ["gotaxi", "Go Taxi"], ["taxi", "Go Taxi"], ["uberx", "Go Taxi"],
  ["lite", "Go Taxi"], ["golite", "Go Taxi"], ["moto", "Go Taxi"], ["gomoto", "Go Taxi"],
  ["goselect", "Go Select"], ["select", "Go Select"], ["comfort", "Go Select"], ["gocomfort", "Go Select"],
  ["godeluxe", "Go Deluxe"], ["deluxe", "Go Deluxe"], ["black", "Go Deluxe"],
  ["goblack", "Go Deluxe"], ["golux", "Go Deluxe"], ["lux", "Go Deluxe"], ["viajedeluxe", "Go Deluxe"],
  ["gocrew", "Go Crew"], ["crew", "Go Crew"], ["xl", "Go Crew"], ["goxl", "Go Crew"], ["uberxl", "Go Crew"],
  ["gogreen", "Go Green"], ["green", "Go Green"],
]);

export function normalizeServiceType(value) {
  const key = String(value || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
  return SERVICE_ALIASES.get(key) || null;
}

export function parseOrderStreamEvent(record, now = Date.now()) {
  const newOrder = record?.dynamodb?.NewImage;
  if (!newOrder) return null;

  const orderId = newOrder.id?.S;
  const orderType = newOrder.type?.S;
  if (!orderId || !normalizeServiceType(orderType)) return null;

  if (record.eventName === "INSERT") {
    const status = newOrder.status?.S;
    if (status !== "PENDING") return null;

    const createdAt = newOrder.createdAt?.S;
    const createdAtMs = Date.parse(createdAt || "");
    if (!Number.isFinite(createdAtMs) || now - createdAtMs > PUSH_TTL_MS || createdAtMs - now > 60_000) {
      return null;
    }

    return {
      type: "NEW_ORDER",
      record,
      eventId: record.eventID || `${orderId}:NEW_ORDER`,
      offerId: record.eventID || `${orderId}:NEW_ORDER`,
      offerKind: "INITIAL",
      orderId,
      orderType,
      createdAt,
      expiresAt: new Date(createdAtMs + PUSH_TTL_MS).toISOString(),
      originAddress: newOrder.originAddress?.S || "",
      destAddress: newOrder.destAddress?.S || "",
      fareTotal: newOrder.fareTotal?.N || "",
      distance: newOrder.distance?.N || "",
    };
  }

  if (record.eventName === "MODIFY") {
    const previousStatus = record.dynamodb?.OldImage?.status?.S;
    const nextStatus = newOrder.status?.S;
    if (previousStatus !== "PENDING" || !nextStatus || nextStatus === "PENDING") return null;

    const createdAt = new Date(now).toISOString();
    return {
      type: "ORDER_UNAVAILABLE",
      record,
      eventId: record.eventID || `${orderId}:ORDER_UNAVAILABLE:${nextStatus}`,
      offerId: record.eventID || `${orderId}:ORDER_UNAVAILABLE:${nextStatus}`,
      offerKind: "INITIAL",
      orderId,
      orderType,
      createdAt,
      expiresAt: new Date(now + PUSH_TTL_MS).toISOString(),
      status: nextStatus,
    };
  }

  return null;
}

export function parseDeclineStreamEvent(record) {
  if (record?.eventName !== "INSERT") return null;
  const image = record?.dynamodb?.NewImage;
  const declineId = image?.id?.S;
  const orderId = image?.orderId?.S;
  const driverUserId = image?.driverUserId?.S;
  const declinedAt = image?.declinedAt?.S;
  const declinedAtMs = Date.parse(declinedAt || "");
  if (!declineId || !orderId || !driverUserId || !Number.isFinite(declinedAtMs)) return null;
  return {
    declineId,
    offerId: declineId,
    orderId,
    driverUserId,
    declinedAt,
    eventId: record.eventID || declineId,
    record,
  };
}

export function calculateReofferDelaySeconds(declinedAt, now = Date.now()) {
  const declinedAtMs = Date.parse(String(declinedAt || ""));
  if (!Number.isFinite(declinedAtMs)) return null;
  const dueAt = declinedAtMs + REOFFER_DELAY_SECONDS * 1000;
  return Math.min(900, Math.max(0, Math.ceil((dueAt - now) / 1000)));
}

export function buildReofferPushEvent({ message, order, now = Date.now() }) {
  if (!message?.offerId || !message?.orderId || !message?.driverUserId || !order) return null;
  if (order.id !== message.orderId || order.status !== "PENDING" || order.carId) return null;
  const orderType = normalizeServiceType(order.type);
  if (!orderType) return null;
  const createdAt = new Date(now).toISOString();
  return {
    type: "NEW_ORDER",
    eventId: message.offerId,
    offerId: message.offerId,
    offerKind: "REOFFER",
    orderId: order.id,
    orderType,
    createdAt,
    expiresAt: new Date(now + PUSH_TTL_MS).toISOString(),
    originAddress: order.originAddress || "",
    destAddress: order.destAddress || "",
    fareTotal: order.fareTotal == null ? "" : String(order.fareTotal),
    distance: order.distance == null ? "" : String(order.distance),
  };
}

export function filterEligibleProviders({ providers, cars, orderType, requireAvailableCar = true }) {
  const canonicalOrderType = normalizeServiceType(orderType);
  if (!canonicalOrderType) return [];

  const eligibleUserIds = new Set(
    cars
      .filter((car) => car?.isActive === true)
      .filter((car) => normalizeServiceType(car.type) === canonicalOrderType)
      .filter((car) => !requireAvailableCar || car.orderID == null || car.orderID === "")
      .map((car) => car.userId)
      .filter(Boolean)
  );

  return providers.filter((provider) =>
    provider?.status === "APPROVED"
    && Boolean(provider.fcmToken)
    && Boolean(provider.activeSessionId)
    && eligibleUserIds.has(provider.userId)
    && normalizeServiceType(provider.vehicleTier) === canonicalOrderType
  );
}

export function buildFcmPayload(token, orderData) {
  const collapseKey = `order-${orderData.orderId}`;
  const expiresAtSeconds = Math.floor(Date.parse(orderData.expiresAt) / 1000);
  return {
    message: {
      token,
      data: {
        type: String(orderData.type),
        title: orderData.offerKind === "REOFFER" ? "Viaje disponible nuevamente" : NOTIFICATION_TITLE,
        body: NOTIFICATION_BODY,
        orderId: String(orderData.orderId),
        offerId: String(orderData.offerId || orderData.eventId || ""),
        offerKind: String(orderData.offerKind || "INITIAL"),
        orderType: String(orderData.orderType || ""),
        createdAt: String(orderData.createdAt || ""),
        expiresAt: String(orderData.expiresAt || ""),
        originAddress: String(orderData.originAddress || ""),
        destAddress: String(orderData.destAddress || ""),
        fareTotal: String(orderData.fareTotal || ""),
        distance: String(orderData.distance || ""),
        status: String(orderData.status || ""),
      },
      android: {
        priority: "HIGH",
        ttl: `${PUSH_TTL_SECONDS}s`,
        collapse_key: collapseKey,
      },
      apns: {
        headers: {
          "apns-collapse-id": collapseKey,
          "apns-expiration": String(expiresAtSeconds),
          "apns-priority": "5",
        },
        payload: { aps: { "content-available": 1 } },
      },
    },
  };
}
