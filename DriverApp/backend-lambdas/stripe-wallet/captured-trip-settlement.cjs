var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var stdin_exports = {};
__export(stdin_exports, {
  persistCapturedTrip: () => persistCapturedTrip,
  persistCapturedTripWithRepository: () => persistCapturedTripWithRepository,
  settlementCutover: () => settlementCutover
});
module.exports = __toCommonJS(stdin_exports);
const FEE_BPS = 1200;
const MAX_CENTS = 1e8;
const present = (value) => value !== null && value !== void 0;
const preCaptureStates = /* @__PURE__ */ new Set(["AUTHORIZED", "PENDING_CAPTURE", "CAPTURED", "SUCCEEDED", "PROCESSING", "REQUIRES_CAPTURE"]);
const settlementCutover = () => {
  const value = process.env.TRIP_SETTLEMENT_CUTOVER_AT;
  if (!value || !Number.isFinite(Date.parse(value))) throw new Error("TRIP_SETTLEMENT_CUTOVER_REQUIRED");
  return Date.parse(value);
};
async function persistCapturedTrip({
  orderId,
  intent,
  graphql,
  now = () => (/* @__PURE__ */ new Date()).toISOString()
}) {
  return persistCapturedTripWithRepository({
    orderId,
    intent,
    now,
    readOrder: async (id) => {
      const { getOrder } = await graphql(
        `query GetTripSettlement($id: ID!) {
          getOrder(id: $id) {
            id status createdAt updatedAt paymentIntentId paymentProvider paymentStatus currency
            amountCapturedCents platformFeeAmountCents providerEarningsAmountCents paymentCapturedAt
          }
        }`,
        { id }
      );
      return getOrder;
    },
    updateOrder: async (order, input) => {
      await graphql(`mutation SettleCapturedTrip($input: UpdateOrderInput!, $condition: ModelOrderConditionInput!) {
        updateOrder(input: $input, condition: $condition) { id }
      }`, { input, condition: {
        updatedAt: { eq: order.updatedAt },
        status: { eq: order.status },
        paymentIntentId: { eq: intent.id },
        paymentProvider: { eq: order.paymentProvider }
      } });
    }
  });
}
async function persistCapturedTripWithRepository({
  orderId,
  intent,
  readOrder,
  updateOrder,
  now = () => (/* @__PURE__ */ new Date()).toISOString()
}) {
  const cutover = settlementCutover();
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const order = await readOrder(orderId);
    if (!order || order.id !== orderId) throw new Error("TRIP_SETTLEMENT_ORDER_MISSING");
    if (!Number.isFinite(Date.parse(order.createdAt))) throw new Error("TRIP_SETTLEMENT_CREATED_AT_INVALID");
    if (Date.parse(order.createdAt) < cutover) return { managed: false, settled: false };
    if (intent.id !== order.paymentIntentId || intent.metadata?.orderId !== order.id || !["STRIPE", "CARD"].includes(order.paymentProvider ?? "")) {
      throw new Error("TRIP_SETTLEMENT_PAYMENT_MISMATCH");
    }
    if (intent.status !== "succeeded") throw new Error("TRIP_SETTLEMENT_NOT_CAPTURED");
    if (intent.currency?.toUpperCase() !== "MXN" || order.currency !== "MXN") {
      throw new Error("TRIP_SETTLEMENT_CURRENCY_MISMATCH");
    }
    const gross = intent.amount_received;
    if (!Number.isSafeInteger(gross) || gross <= 0 || gross > MAX_CENTS) {
      throw new Error("TRIP_SETTLEMENT_AMOUNT_INVALID");
    }
    if (!["PENDING", "ACCEPTED", "ARRIVED", "IN_PROGRESS", "COMPLETED"].includes(order.status) || present(order.paymentStatus) && !preCaptureStates.has(order.paymentStatus)) {
      return { managed: true, settled: false };
    }
    const amounts = [order.amountCapturedCents, order.platformFeeAmountCents, order.providerEarningsAmountCents];
    const coherent = amounts.every((value) => Number.isSafeInteger(value) && value >= 0 && value <= MAX_CENTS) && order.amountCapturedCents === gross && order.platformFeeAmountCents + order.providerEarningsAmountCents === gross;
    if (coherent && order.paymentStatus === "CAPTURED") return { managed: true, settled: true, replayed: true };
    const fee = coherent ? order.platformFeeAmountCents : Math.round(gross * FEE_BPS / 1e4);
    const net = gross - fee;
    const expected = [gross, fee, net];
    if (amounts.some((value, index) => present(value) && value !== expected[index])) {
      throw new Error("TRIP_SETTLEMENT_AMOUNTS_CONFLICT");
    }
    if (!Number.isFinite(Date.parse(order.updatedAt))) throw new Error("TRIP_SETTLEMENT_REVISION_MISSING");
    try {
      await updateOrder(order, {
        id: order.id,
        paymentStatus: "CAPTURED",
        amountCapturedCents: gross,
        platformFeeAmountCents: fee,
        providerEarningsAmountCents: net,
        paymentCapturedAt: order.paymentCapturedAt ?? now()
      });
      return { managed: true, settled: true, replayed: false };
    } catch (error) {
      if (!/ConditionalCheckFailed|conditional request failed/i.test(error instanceof Error ? error.message : String(error))) throw error;
      if (attempt === 2) throw new Error("TRIP_SETTLEMENT_CONCURRENT_UPDATE");
    }
  }
  throw new Error("TRIP_SETTLEMENT_CONCURRENT_UPDATE");
}
