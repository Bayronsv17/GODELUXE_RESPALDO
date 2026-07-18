import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand, ScanCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { SQSClient, SendMessageCommand } from "@aws-sdk/client-sqs";
import crypto from "crypto";
import https from "https";
import {
  buildFcmPayload,
  buildReofferPushEvent,
  calculateReofferDelaySeconds,
  filterEligibleProviders,
  normalizeServiceType,
  parseDeclineStreamEvent,
  parseOrderStreamEvent,
} from "./orderPushCore.js";

export {
  buildFcmPayload,
  buildReofferPushEvent,
  calculateReofferDelaySeconds,
  filterEligibleProviders,
  normalizeServiceType,
  parseDeclineStreamEvent,
  parseOrderStreamEvent,
} from "./orderPushCore.js";

const REGION = process.env.AWS_REGION || "us-east-1";
const PROVIDER_TABLE = process.env.PROVIDER_TABLE || "Provider-ighbnatywjdc3jucff2n4suz7u-dev";
const CAR_TABLE = process.env.CAR_TABLE || "Car-ighbnatywjdc3jucff2n4suz7u-dev";
const ORDER_TABLE = process.env.ORDER_TABLE || "Order-ighbnatywjdc3jucff2n4suz7u-dev";
const DECLINE_TABLE = process.env.DECLINE_TABLE || "";
const REOFFER_QUEUE_URL = process.env.REOFFER_QUEUE_URL || "";
const ddbClient = new DynamoDBClient({ region: REGION });
const docClient = DynamoDBDocumentClient.from(ddbClient);
const sqsClient = new SQSClient({ region: REGION });

function logMetric(metric, fields = {}) {
  console.log(JSON.stringify({ component: "order-push", metric, ...fields }));
}

function getServiceAccount() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;

  if (!raw) {
    throw new Error("Missing FIREBASE_SERVICE_ACCOUNT_JSON env var");
  }

  const serviceAccount = JSON.parse(raw);

  if (serviceAccount.private_key) {
    serviceAccount.private_key = serviceAccount.private_key.replace(/\\n/g, "\n");
  }

  if (serviceAccount.project_id !== "godeluxe-65576") {
    throw new Error(`Wrong Firebase project_id: ${serviceAccount.project_id}`);
  }

  return serviceAccount;
}

export const handler = async (event) => {
  const records = event?.Records || [];
  if (records.some((record) => record.eventSource === "aws:sqs")) {
    return processReofferQueueRecords(records);
  }

  logMetric("stream_received", { records: records.length });
  const declineRecords = records.filter((record) => tableNameFromStreamArn(record.eventSourceARN) === DECLINE_TABLE);
  const orderRecords = records.filter((record) => tableNameFromStreamArn(record.eventSourceARN) !== DECLINE_TABLE);

  let queued = 0;
  for (const record of declineRecords) {
    const decline = parseDeclineStreamEvent(record);
    if (!decline) continue;
    logMetric("decline_received");
    await enqueueReoffer(decline);
    queued += 1;
  }

  const pushEvents = orderRecords.map((record) => parseOrderStreamEvent(record)).filter(Boolean);
  if (pushEvents.length > 0) {
    await dispatchOrderStreamPushes(pushEvents);
  } else if (queued === 0) {
    logMetric("stream_ignored", { reason: "not_fresh_pending", records: records.length });
  }

  const result = { ok: true, processed: pushEvents.length + queued };
  return queued > 0 ? { ...result, queued } : result;
};

async function dispatchOrderStreamPushes(pushEvents) {
  const { serviceAccount, accessToken } = await getFirebaseContext();
  for (const pushEvent of pushEvents) {
    try {
      if (pushEvent.type === "NEW_ORDER" && !(await isOrderCurrentlyAvailable(pushEvent))) {
        logMetric("push_cancelled", { reason: "order_no_longer_pending" });
        continue;
      }
      const providers = await getProvidersForOrder(pushEvent.orderType, {
        requireAvailableCar: pushEvent.type === "NEW_ORDER",
      });
      if (providers.length === 0) {
        logMetric("push_ignored", { type: pushEvent.type, reason: "no_eligible_provider" });
        continue;
      }
      const claimed = await claimStreamDispatch(pushEvent);
      if (!claimed) {
        logMetric("push_duplicate", { type: pushEvent.type });
        continue;
      }
      logMetric("push_sent", { type: pushEvent.type, recipients: providers.length });
      await sendPushNotificationV1(accessToken, serviceAccount.project_id, providers, pushEvent);
    } catch (err) {
      logPushError("push_error", err);
    }
  }
}

async function enqueueReoffer(decline) {
  if (!REOFFER_QUEUE_URL || !DECLINE_TABLE) throw new Error("Missing reoffer queue configuration");
  const delaySeconds = calculateReofferDelaySeconds(decline.declinedAt);
  if (delaySeconds == null) throw new Error("Invalid decline timestamp");
  await sqsClient.send(new SendMessageCommand({
    QueueUrl: REOFFER_QUEUE_URL,
    DelaySeconds: delaySeconds,
    MessageBody: JSON.stringify({
      declineId: decline.declineId,
      offerId: decline.offerId,
      orderId: decline.orderId,
      driverUserId: decline.driverUserId,
      declinedAt: decline.declinedAt,
    }),
  }));
  await setDeclineDispatchState(decline.declineId, "QUEUED");
  logMetric("reoffer_queued", { delaySeconds });
}

async function processReofferQueueRecords(records) {
  const { serviceAccount, accessToken } = await getFirebaseContext();
  let processed = 0;
  for (const record of records) {
    const message = parseSqsBody(record.body);
    if (!message) {
      logMetric("reoffer_skipped", { reason: "invalid_message" });
      continue;
    }
    const claimed = await claimDeclineForProcessing(message.declineId, message.offerId);
    if (!claimed) {
      logMetric("reoffer_skipped", { reason: "duplicate_or_finished" });
      continue;
    }
    try {
      const order = await getOrderById(message.orderId);
      const pushEvent = buildReofferPushEvent({ message, order });
      if (!pushEvent) {
        await setDeclineDispatchState(message.declineId, "SKIPPED", "order_unavailable");
        logMetric("reoffer_skipped", { reason: "order_unavailable" });
        continue;
      }
      const provider = await getEligibleProviderForDriver(message.driverUserId, pushEvent.orderType);
      if (!provider) {
        await setDeclineDispatchState(message.declineId, "SKIPPED", "driver_ineligible");
        logMetric("reoffer_skipped", { reason: "driver_ineligible" });
        continue;
      }
      await sendPushNotificationV1(accessToken, serviceAccount.project_id, [provider], pushEvent);
      await setDeclineDispatchState(message.declineId, "SENT");
      logMetric("reoffer_push_sent", { recipients: 1 });
      processed += 1;
    } catch (error) {
      await setDeclineDispatchState(message.declineId, "QUEUED", "retryable_error");
      logPushError("reoffer_error", error);
      throw error;
    }
  }
  return { ok: true, processed };
}

async function getFirebaseContext() {
  const serviceAccount = getServiceAccount();
  const accessToken = await getAccessToken(serviceAccount);
  if (!accessToken) throw new Error("NO_FIREBASE_ACCESS_TOKEN");
  return { serviceAccount, accessToken };
}

function parseSqsBody(body) {
  try {
    const value = JSON.parse(body || "{}");
    return value.declineId && value.offerId && value.orderId && value.driverUserId ? value : null;
  } catch {
    return null;
  }
}

function logPushError(metric, error) {
  console.error(JSON.stringify({
    component: "order-push",
    metric,
    error: error instanceof Error ? error.message : "unknown",
  }));
}

async function isOrderCurrentlyAvailable(pushEvent) {
  const tableName = tableNameFromStreamArn(pushEvent.record?.eventSourceARN);
  if (!tableName) return false;

  const response = await docClient.send(new GetCommand({
    TableName: tableName,
    Key: { id: pushEvent.orderId },
    ConsistentRead: true,
  }));
  const current = response.Item;
  return Boolean(
    current
    && current.status === "PENDING"
    && !current.carId
    && normalizeServiceType(current.type) === normalizeServiceType(pushEvent.orderType)
  );
}

async function getOrderById(orderId) {
  const response = await docClient.send(new GetCommand({
    TableName: ORDER_TABLE,
    Key: { id: orderId },
    ConsistentRead: true,
  }));
  return response.Item || null;
}

async function getEligibleProviderForDriver(driverUserId, orderType) {
  const cars = await scanAll({
    TableName: CAR_TABLE,
    FilterExpression: "userId = :userId AND isActive = :active AND (attribute_not_exists(orderID) OR orderID = :empty OR attribute_type(orderID, :nullType))",
    ExpressionAttributeValues: {
      ":userId": driverUserId,
      ":active": true,
      ":empty": "",
      ":nullType": "NULL",
    },
  });
  const providers = await scanAll({
    TableName: PROVIDER_TABLE,
    FilterExpression: "userId = :userId AND #status = :approved AND attribute_exists(fcmToken) AND attribute_exists(activeSessionId)",
    ExpressionAttributeNames: { "#status": "status" },
    ExpressionAttributeValues: { ":userId": driverUserId, ":approved": "APPROVED" },
  });
  return filterEligibleProviders({ providers, cars, orderType, requireAvailableCar: true })[0] || null;
}

async function claimDeclineForProcessing(declineId, offerId) {
  if (!DECLINE_TABLE) throw new Error("Missing DECLINE_TABLE");
  const nowSeconds = Math.floor(Date.now() / 1000);
  try {
    await docClient.send(new UpdateCommand({
      TableName: DECLINE_TABLE,
      Key: { id: declineId },
      UpdateExpression: "SET #state = :processing, #offer = :offer, #lease = :lease, #updated = :updated",
      ConditionExpression: "attribute_exists(id) AND (attribute_not_exists(#state) OR #state = :queued OR (#state = :processing AND #lease < :now))",
      ExpressionAttributeNames: {
        "#state": "_reofferStatus",
        "#offer": "_reofferOfferId",
        "#lease": "_reofferLeaseUntil",
        "#updated": "_reofferUpdatedAt",
      },
      ExpressionAttributeValues: {
        ":processing": "PROCESSING",
        ":queued": "QUEUED",
        ":offer": offerId,
        ":lease": nowSeconds + 30,
        ":now": nowSeconds,
        ":updated": new Date().toISOString(),
      },
    }));
    return true;
  } catch (error) {
    if (error?.name !== "ConditionalCheckFailedException") throw error;
    const current = await docClient.send(new GetCommand({
      TableName: DECLINE_TABLE,
      Key: { id: declineId },
      ConsistentRead: true,
    }));
    const state = current.Item?._reofferStatus;
    const leaseUntil = Number(current.Item?._reofferLeaseUntil || 0);
    if (state === "PROCESSING" && leaseUntil >= nowSeconds) {
      throw new Error("REOFFER_PROCESSING_LEASE_ACTIVE");
    }
    return false;
  }
}

async function setDeclineDispatchState(declineId, state, reason = "") {
  if (!DECLINE_TABLE) throw new Error("Missing DECLINE_TABLE");
  await docClient.send(new UpdateCommand({
    TableName: DECLINE_TABLE,
    Key: { id: declineId },
    UpdateExpression: "SET #state = :state, #reason = :reason, #updated = :updated REMOVE #lease",
    ConditionExpression: "attribute_exists(id)",
    ExpressionAttributeNames: {
      "#state": "_reofferStatus",
      "#reason": "_reofferReason",
      "#updated": "_reofferUpdatedAt",
      "#lease": "_reofferLeaseUntil",
    },
    ExpressionAttributeValues: {
      ":state": state,
      ":reason": reason,
      ":updated": new Date().toISOString(),
    },
  }));
}

async function getProvidersForOrder(orderType, { requireAvailableCar }) {
  const canonicalOrderType = normalizeServiceType(orderType);
  if (!canonicalOrderType) return [];

  const carFilter = requireAvailableCar
    ? "isActive = :active AND (attribute_not_exists(orderID) OR orderID = :empty OR attribute_type(orderID, :nullType))"
    : "isActive = :active";
  const expressionValues = requireAvailableCar
    ? { ":active": true, ":empty": "", ":nullType": "NULL" }
    : { ":active": true };
  const activeCars = await scanAll({
    TableName: CAR_TABLE,
    FilterExpression: carFilter,
    ExpressionAttributeValues: expressionValues,
  });

  if (activeCars.length === 0) {
    return [];
  }

  const providers = await scanAll({
    TableName: PROVIDER_TABLE,
    // A driver remains eligible while their current device session exists.
    // Session replacement removes/replaces this state; it is no longer a
    // short-lived lease that expires while the app is idle.
    FilterExpression: "#status = :approved AND attribute_exists(fcmToken) AND attribute_exists(activeSessionId)",
    ExpressionAttributeNames: {
      "#status": "status",
    },
    ExpressionAttributeValues: {
      ":approved": "APPROVED",
    },
  });

  return filterEligibleProviders({ providers, cars: activeCars, orderType, requireAvailableCar });
}

async function claimStreamDispatch(pushEvent) {
  const tableName = tableNameFromStreamArn(pushEvent.record?.eventSourceARN);
  if (!tableName) {
    logMetric("push_dedupe_skipped", { reason: "stream_table_unavailable" });
    return true;
  }

  const attributeName = pushEvent.type === "NEW_ORDER"
    ? "_orderPushNewEventId"
    : "_orderPushUnavailableEventId";

  try {
    await docClient.send(new UpdateCommand({
      TableName: tableName,
      Key: { id: pushEvent.orderId },
      UpdateExpression: "SET #claim = :eventId",
      ConditionExpression: "attribute_not_exists(#claim)",
      ExpressionAttributeNames: { "#claim": attributeName },
      ExpressionAttributeValues: { ":eventId": pushEvent.eventId },
    }));
    return true;
  } catch (error) {
    if (error?.name === "ConditionalCheckFailedException") return false;
    throw error;
  }
}

function tableNameFromStreamArn(arn) {
  const match = String(arn || "").match(/:table\/([^/]+)\/stream\//);
  return match?.[1] || null;
}

async function scanAll(params) {
  const items = [];
  let ExclusiveStartKey;

  do {
    const response = await docClient.send(new ScanCommand({ ...params, ExclusiveStartKey }));
    items.push(...(response.Items || []));
    ExclusiveStartKey = response.LastEvaluatedKey;
  } while (ExclusiveStartKey);

  return items;
}

function getAccessToken(serviceAccount) {
  return new Promise((resolve, reject) => {
    try {
      const jwtHeader = Buffer.from(
        JSON.stringify({ alg: "RS256", typ: "JWT" })
      ).toString("base64url");

      const now = Math.floor(Date.now() / 1000);

      const jwtClaimSet = Buffer.from(
        JSON.stringify({
          iss: serviceAccount.client_email,
          scope: "https://www.googleapis.com/auth/firebase.messaging",
          aud: "https://oauth2.googleapis.com/token",
          exp: now + 3600,
          iat: now,
        })
      ).toString("base64url");

      const signatureInput = `${jwtHeader}.${jwtClaimSet}`;

      const sign = crypto.createSign("RSA-SHA256");
      sign.update(signatureInput);

      const signature = sign.sign(serviceAccount.private_key, "base64url");
      const jwt = `${signatureInput}.${signature}`;

      const postData =
        `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${jwt}`;

      const options = {
        hostname: "oauth2.googleapis.com",
        path: "/token",
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
      };

      const req = https.request(options, (res) => {
        let data = "";

        res.on("data", (chunk) => {
          data += chunk;
        });

        res.on("end", () => {
          try {
            const resJson = JSON.parse(data);

            if (resJson.error) {
              console.error("OAuth error:", resJson);
              resolve(null);
              return;
            }

            resolve(resJson.access_token || null);
          } catch (err) {
            console.error("Error parseando OAuth response:", data);
            reject(err);
          }
        });
      });

      req.on("error", reject);
      req.write(postData);
      req.end();
    } catch (err) {
      reject(err);
    }
  });
}

function sendPushNotificationV1(accessToken, projectId, providers, orderData) {
  const uniqueProviders = dedupeProvidersByToken(providers);

  const promises = uniqueProviders.map((provider) => {
    return new Promise((resolve) => {
      const payload = JSON.stringify(buildFcmPayload(provider.fcmToken, orderData));

      const options = {
        hostname: "fcm.googleapis.com",
        path: `/v1/projects/${projectId}/messages:send`,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
      };

      const req = https.request(options, (res) => {
        let responseData = "";

        res.on("data", (chunk) => {
          responseData += chunk;
        });

        res.on("end", async () => {
          logMetric("fcm_delivery_result", { statusCode: res.statusCode || 0 });

          if (isInvalidFcmTokenResponse(res.statusCode, responseData)) {
            await clearProviderFcmToken(provider);
          }

          resolve(responseData);
        });
      });

      req.on("error", (err) => {
        console.error(JSON.stringify({
          component: "order-push",
          metric: "fcm_send_error",
          error: err instanceof Error ? err.message : "unknown",
        }));
        resolve(null);
      });

      req.write(payload);
      req.end();
    });
  });

  return Promise.all(promises);
}

function dedupeProvidersByToken(providers) {
  const seen = new Set();
  const unique = [];

  for (const provider of providers) {
    if (!provider.fcmToken || seen.has(provider.fcmToken)) continue;
    seen.add(provider.fcmToken);
    unique.push(provider);
  }

  return unique;
}

function isInvalidFcmTokenResponse(statusCode, responseData) {
  if (!statusCode || statusCode < 400) return false;

  try {
    const parsed = JSON.parse(responseData);
    const status = parsed?.error?.status;
    const details = parsed?.error?.details || [];
    return (
      status === "NOT_FOUND" ||
      details.some((detail) => detail?.errorCode === "UNREGISTERED" || detail?.errorCode === "INVALID_ARGUMENT")
    );
  } catch {
    return false;
  }
}

async function clearProviderFcmToken(provider) {
  if (!provider.id) return;

  try {
    await docClient.send(new UpdateCommand({
      TableName: PROVIDER_TABLE,
      Key: { id: provider.id },
      UpdateExpression: "REMOVE fcmToken",
    }));
    logMetric("invalid_fcm_token_cleared");
  } catch (err) {
    console.error(JSON.stringify({
      component: "order-push",
      metric: "invalid_fcm_token_clear_error",
      error: err instanceof Error ? err.message : "unknown",
    }));
  }
}
