let signerModules;
const loadSigner = () => signerModules ??= Promise.all([
  import('@aws-sdk/credential-provider-node'), import('@smithy/signature-v4'),
  import('@smithy/protocol-http'), import('@aws-crypto/sha256-js'),
]);

async function signedGraphqlRequest(config, query, variables, { preferApiKey = false, bearerToken } = {}) {
  const body = JSON.stringify({ query, variables });
  let headers;
  const normalizedBearer = typeof bearerToken === 'string'
    ? bearerToken.replace(/^Bearer\s+/i, '').trim()
    : '';
  if (normalizedBearer) {
    // Message is authenticated-only in the passenger contract. Forward the
    // already API-Gateway-validated Cognito token so AppSync evaluates that
    // rule with userPool auth; the backend never manufactures a driver ID.
    headers = {
      'content-type': 'application/json',
      Authorization: normalizedBearer,
    };
  } else if (preferApiKey && config.appsyncApiKey) {
    // This credential is intentionally read only by backend Lambdas. It is
    // never included in the DriverApp bundle.
    headers = {
      'content-type': 'application/json',
      'x-api-key': config.appsyncApiKey,
    };
  } else {
    const [{ defaultProvider }, { SignatureV4 }, { HttpRequest }, { Sha256 }] = await loadSigner();
    const endpoint = new URL(config.appsyncGraphqlUrl);
    const signer = new SignatureV4({ credentials: defaultProvider(), region: config.region, service: 'appsync', sha256: Sha256 });
    const request = await signer.sign(new HttpRequest({
      method: 'POST', protocol: endpoint.protocol, hostname: endpoint.hostname, port: endpoint.port,
      path: endpoint.pathname, headers: { host: endpoint.host, 'content-type': 'application/json' }, body,
    }));
    headers = request.headers;
  }
  const response = await fetch(config.appsyncGraphqlUrl, { method: 'POST', headers, body });
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload?.errors?.length) {
    const error = new Error('AppSync rejected the authoritative projection');
    error.code = 'APPSYNC_PROJECTION_FAILED'; error.details = payload?.errors ?? { status: response.status };
    throw error;
  }
  return payload.data;
}

const isConditionalProjectionError = error =>
  /ConditionalCheckFailed|condition/i.test(JSON.stringify(error?.details ?? error?.message ?? error));

export function createAppSyncMessagePublisher(config) {
  return {
    async publish(message, { bearerToken } = {}) {
      if (!bearerToken) throw new Error('APPSYNC_MESSAGE_AUTH_TOKEN_REQUIRED');
      // AppSync generates createdAt/updatedAt. They are response fields, not
      // fields of the passenger API's CreateMessageInput.
      const { id, orderId, senderId, senderRole, content, iv } = message;
      const input = { id, orderId, senderId, senderRole, content, iv };
      try {
        const data = await signedGraphqlRequest(config, `mutation DriverCreateMessage($input: CreateMessageInput!) {
          createMessage(input: $input) { id orderId senderId senderRole content iv createdAt }
        }`, { input }, { bearerToken });
        if (!data?.createMessage?.id) throw new Error('APPSYNC_MESSAGE_RESPONSE_INVALID');
        return data.createMessage;
      } catch (createError) {
        const data = await signedGraphqlRequest(config, `query DriverGetMessage($id: ID!) {
          getMessage(id: $id) { id orderId senderId senderRole content iv createdAt }
        }`, { id: message.id }, { bearerToken });
        const existing = data?.getMessage;
        if (existing && existing.orderId === message.orderId && existing.senderId === message.senderId && existing.content === message.content && existing.iv === message.iv) return existing;
        throw createError;
      }
    },
  };
}

export async function publishTripProjection(config, trip) {
  if (!trip?.orderId || !trip?.status || typeof trip.updatedAt !== 'string'
    || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(trip.updatedAt)
    || !Number.isFinite(Date.parse(trip.updatedAt))) {
    throw new Error('TRIP_PROJECTION_REVISION_REQUIRED');
  }
  try {
    const data = await signedGraphqlRequest(config, `mutation DriverProjectTrip($input: UpdateOrderInput!, $condition: ModelOrderConditionInput) {
      updateOrder(input: $input, condition: $condition) {
        id userId status type fareTotal distance
        originLatitude originLongitude destLatitude destLongitude
        originAddress destAddress preferences scheduledFor carId
        providerRating providerComment providerReviewedAt
        createdAt updatedAt paymentIntentId paymentStatus currency tipAmount
        passengerRating passengerComment passengerReviewedAt
      }
    }`, {
      input: {
        id: trip.orderId,
        carId: trip.carId,
        status: trip.status,
      },
      // AppSync reads the SAME Order table written by the Driver transaction.
      // Publish the already committed revision to subscriptions; lt would
      // reject that revision because its timestamp is equal. Never overwrite
      // a different state, assignment or revision with an old outbox event.
      condition: {
        updatedAt: { eq: trip.updatedAt },
        status: { eq: trip.status },
        carId: { eq: trip.carId ?? null },
      },
    }, { preferApiKey: true });
    if (!data?.updateOrder?.id) throw new Error('APPSYNC_TRIP_PROJECTION_RESPONSE_INVALID');
    return data.updateOrder;
  } catch (error) {
    if (Array.isArray(error.details) && error.details.length > 0
      && error.details.every(detail => /(?:^|:)ConditionalCheckFailedException$/.test(detail.errorType ?? ''))) {
      return { id: trip.orderId, status: trip.status, stale: true };
    }
    throw error;
  }
}

export async function publishCarProjection(config, projection) {
  const input = {
    id: projection.carId,
    ...(Number.isFinite(projection.latitude) ? { latitude: projection.latitude } : {}),
    ...(Number.isFinite(projection.longitude) ? { longitude: projection.longitude } : {}),
    ...(Number.isFinite(projection.heading) ? { heading: projection.heading } : {}),
    ...(typeof projection.carIsActive === 'boolean' ? { isActive: projection.carIsActive } : {}),
    ...(Object.prototype.hasOwnProperty.call(projection, 'orderID') ? { orderID: projection.orderID } : {}),
  };
  try {
    const data = await signedGraphqlRequest(config, `mutation DriverProjectCar($input: UpdateCarInput!, $condition: ModelCarConditionInput) {
      updateCar(input: $input, condition: $condition) { id latitude longitude heading isActive orderID updatedAt }
    }`, {
      input,
      condition: { updatedAt: { eq: projection.occurredAt } },
    }, { preferApiKey: true });
    if (!data?.updateCar?.id) throw new Error('APPSYNC_CAR_PROJECTION_RESPONSE_INVALID');
    return data.updateCar;
  } catch (error) {
    if (isConditionalProjectionError(error)) {
      return { id: projection.carId, stale: true };
    }
    throw error;
  }
}
