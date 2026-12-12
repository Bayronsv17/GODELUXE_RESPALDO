const GRAPHQL_ENDPOINT = process.env.GRAPHQL_ENDPOINT;
const GRAPHQL_API_KEY = process.env.GRAPHQL_API_KEY;

const gqlRequest = async (query, variables = {}) => {
  if (!GRAPHQL_ENDPOINT || !GRAPHQL_API_KEY) {
    throw new Error('Missing GRAPHQL_ENDPOINT or GRAPHQL_API_KEY env vars');
  }

  const response = await fetch(GRAPHQL_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': GRAPHQL_API_KEY,
    },
    body: JSON.stringify({ query, variables }),
  });

  const payload = await response.json();
  if (!response.ok || payload?.errors?.length) {
    const detail = payload?.errors?.map((item) => item?.message).join(' | ') || `HTTP ${response.status}`;
    throw new Error(`GraphQL request failed: ${detail}`);
  }

  return payload.data;
};

const getOrderScheduleField = async () => {
  const data = await gqlRequest(
    `query OrderFieldShape {
      __type(name: "Order") {
        fields {
          name
        }
      }
    }`,
  );

  const names = (data?.__type?.fields ?? []).map((field) => field?.name).filter(Boolean);
  if (names.includes('scheduledFor')) return 'scheduledFor';
  if (names.includes('lockedAt')) return 'lockedAt';
  return null;
};

const listScheduledOrders = async (scheduleField) => {
  const selectionField = scheduleField;
  const data = await gqlRequest(
    `query ListScheduledOrders($filter: ModelOrderFilterInput, $limit: Int) {
      listOrders(filter: $filter, limit: $limit) {
        items {
          id
          status
          ${selectionField}
        }
      }
    }`,
    {
      filter: {
        status: { eq: 'SCHEDULED' },
      },
      limit: 200,
    },
  );

  return data?.listOrders?.items ?? [];
};

const setOrderPending = async (orderId) => {
  await gqlRequest(
    `mutation UpdateOrder($input: UpdateOrderInput!) {
      updateOrder(input: $input) {
        id
        status
      }
    }`,
    {
      input: {
        id: orderId,
        status: 'PENDING',
      },
    },
  );
};

exports.handler = async () => {
  const scheduleField = await getOrderScheduleField();
  if (!scheduleField) {
    return {
      scanned: 0,
      activated: 0,
      reason: 'Order model has no schedule field (scheduledFor/lockedAt)',
    };
  }

  const now = Date.now();
  const scheduledOrders = await listScheduledOrders(scheduleField);

  const dueOrders = scheduledOrders.filter((order) => {
    const scheduleValue = order?.[scheduleField];
    if (!scheduleValue) return false;
    const scheduledAt = Date.parse(scheduleValue);
    return Number.isFinite(scheduledAt) && scheduledAt <= now;
  });

  for (const order of dueOrders) {
    await setOrderPending(order.id);
  }

  return {
    scheduleField,
    scanned: scheduledOrders.length,
    activated: dueOrders.length,
  };
};