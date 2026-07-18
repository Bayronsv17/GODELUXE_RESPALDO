import test from "node:test";
import assert from "node:assert/strict";
import {
  buildFcmPayload,
  buildReofferPushEvent,
  calculateReofferDelaySeconds,
  filterEligibleProviders,
  normalizeServiceType,
  parseDeclineStreamEvent,
  parseOrderStreamEvent,
} from "./orderPushCore.js";

const NOW = Date.parse("2026-07-16T12:57:35.000Z");

function streamRecord({
  eventName = "INSERT",
  id = "order-1",
  type = "Go Deluxe",
  status = "PENDING",
  oldStatus,
  createdAt = new Date(NOW - 1_000).toISOString(),
} = {}) {
  return {
    eventID: `event-${eventName}-${status}`,
    eventName,
    eventSourceARN: "arn:aws:dynamodb:us-east-1:123:table/Order-dev/stream/2026-01-01T00:00:00.000",
    dynamodb: {
      NewImage: {
        id: { S: id },
        type: { S: type },
        status: status == null ? undefined : { S: status },
        createdAt: { S: createdAt },
      },
      OldImage: oldStatus == null ? undefined : {
        id: { S: id },
        type: { S: type },
        status: { S: oldStatus },
      },
    },
  };
}

test("creates a 60-second NEW_ORDER event only for a fresh PENDING order", () => {
  const parsed = parseOrderStreamEvent(streamRecord(), NOW);

  assert.equal(parsed.type, "NEW_ORDER");
  assert.equal(parsed.orderId, "order-1");
  assert.equal(parsed.offerKind, "INITIAL");
  assert.equal(parsed.offerId, parsed.eventId);
  assert.equal(
    Date.parse(parsed.expiresAt) - Date.parse(parsed.createdAt),
    60_000,
  );
});

test("parses a driver decline and schedules it at the 120-second boundary", () => {
  const declinedAt = new Date(NOW).toISOString();
  const record = {
    eventID: "decline-stream-event",
    eventName: "INSERT",
    dynamodb: {
      NewImage: {
        id: { S: "decline-1" },
        orderId: { S: "order-1" },
        driverUserId: { S: "driver-1" },
        declinedAt: { S: declinedAt },
      },
    },
  };
  const parsed = parseDeclineStreamEvent(record);
  assert.equal(parsed.offerId, "decline-1");
  assert.equal(parsed.driverUserId, "driver-1");
  assert.equal(calculateReofferDelaySeconds(declinedAt, NOW), 120);
  assert.equal(calculateReofferDelaySeconds(declinedAt, NOW + 119_999), 1);
  assert.equal(calculateReofferDelaySeconds(declinedAt, NOW + 120_000), 0);
});

test("builds a fresh verified REOFFER only for an available order", () => {
  const message = { offerId: "decline-1", orderId: "order-1", driverUserId: "driver-1" };
  const order = {
    id: "order-1",
    type: "Go Deluxe",
    status: "PENDING",
    carId: null,
    originAddress: "Centro",
  };
  const reoffer = buildReofferPushEvent({ message, order, now: NOW });
  assert.equal(reoffer.offerKind, "REOFFER");
  assert.equal(reoffer.offerId, "decline-1");
  assert.equal(Date.parse(reoffer.expiresAt) - Date.parse(reoffer.createdAt), 60_000);
  assert.equal(buildReofferPushEvent({ message, order: { ...order, status: "COMPLETED" }, now: NOW }), null);
  assert.equal(buildReofferPushEvent({ message, order: { ...order, carId: "car-1" }, now: NOW }), null);
});

test("omits missing, non-pending, and stale INSERT states", () => {
  assert.equal(parseOrderStreamEvent(streamRecord({ status: null }), NOW), null);
  assert.equal(parseOrderStreamEvent(streamRecord({ status: "COMPLETED" }), NOW), null);
  assert.equal(parseOrderStreamEvent(streamRecord({
    id: "ea82ed11-ab9e-4828-bd41-31130a9cb8b8",
    createdAt: new Date(NOW - 5 * 60_000).toISOString(),
  }), NOW), null);
});

test("turns a PENDING transition into ORDER_UNAVAILABLE", () => {
  const parsed = parseOrderStreamEvent(streamRecord({
    eventName: "MODIFY",
    oldStatus: "PENDING",
    status: "COMPLETED",
  }), NOW);

  assert.equal(parsed.type, "ORDER_UNAVAILABLE");
  assert.equal(parsed.status, "COMPLETED");
  assert.equal(parsed.orderId, "order-1");
});

test("filters providers by approval, active session, available car, and exact service", () => {
  const providers = [
    { id: "p1", userId: "u1", status: "APPROVED", activeSessionId: "s1", fcmToken: "t1", vehicleTier: "BLACK" },
    { id: "p2", userId: "u2", status: "APPROVED", activeSessionId: "s2", fcmToken: "t2", vehicleTier: "Go Taxi" },
    { id: "p3", userId: "u3", status: "PENDING", activeSessionId: "s3", fcmToken: "t3", vehicleTier: "Go Deluxe" },
    { id: "p4", userId: "u4", status: "APPROVED", activeSessionId: null, fcmToken: "t4", vehicleTier: "Go Deluxe" },
  ];
  const cars = [
    { userId: "u1", type: "Go Deluxe", isActive: true, orderID: null },
    { userId: "u2", type: "Go Taxi", isActive: true, orderID: null },
    { userId: "u3", type: "Go Deluxe", isActive: true, orderID: null },
    { userId: "u4", type: "Go Deluxe", isActive: true, orderID: "another-order" },
  ];

  const eligible = filterEligibleProviders({
    providers,
    cars,
    orderType: "Go Deluxe",
    requireAvailableCar: true,
  });

  assert.deepEqual(eligible.map((provider) => provider.id), ["p1"]);
  assert.equal(normalizeServiceType("BLACK"), "Go Deluxe");
});

test("builds a data-only high-priority FCM payload with TTL and collapse id", () => {
  const createdAt = new Date(NOW).toISOString();
  const order = {
    type: "NEW_ORDER",
    orderId: "order-1",
    orderType: "Go Deluxe",
    createdAt,
    expiresAt: new Date(NOW + 60_000).toISOString(),
  };

  const payload = buildFcmPayload("fcm-token", order);

  assert.equal(payload.message.notification, undefined);
  assert.equal(payload.message.data.orderId, "order-1");
  assert.equal(payload.message.data.offerKind, "INITIAL");
  assert.equal(payload.message.android.priority, "HIGH");
  assert.equal(payload.message.android.ttl, "60s");
  assert.equal(payload.message.android.collapse_key, "order-order-1");
  assert.equal(payload.message.apns.headers["apns-collapse-id"], "order-order-1");
});

test("includes a unique reoffer contract in the FCM data payload", () => {
  const payload = buildFcmPayload("fcm-token", {
    type: "NEW_ORDER",
    orderId: "order-1",
    orderType: "Go Deluxe",
    offerId: "decline-1",
    offerKind: "REOFFER",
    createdAt: new Date(NOW).toISOString(),
    expiresAt: new Date(NOW + 60_000).toISOString(),
  });
  assert.equal(payload.message.data.offerId, "decline-1");
  assert.equal(payload.message.data.offerKind, "REOFFER");
  assert.equal(payload.message.data.title, "Viaje disponible nuevamente");
});
