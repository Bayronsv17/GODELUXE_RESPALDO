/**
 * scheduledRideProcessor — Shared helper for activating scheduled trips.
 *
 * Encapsulates:
 *  1. Querying AppSync for SCHEDULED orders with scheduledFor <= now
 *  2. Transitioning each due order's status to PENDING
 *  3. Publishing a ScheduledTripReady event to EventBridge
 *
 * Both activateScheduledTrips (cron) and any future ScheduledTripReady
 * consumer can reuse this module.
 */

import { EventBridgeClient, PutEventsCommand } from '@aws-sdk/client-eventbridge';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type ScheduledOrder = {
  id: string;
  scheduledFor?: string | null;
  userId?: string | null;
};

export type ScheduledRideProcessorOptions = {
  graphqlEndpoint: string;
  graphqlApiKey: string;
  eventBusName?: string;
};

type GraphQLPayload<TData> = {
  data?: TData;
  errors?: Array<{ message?: string }>;
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const gqlRequest = async <TData>(
  query: string,
  variables: Record<string, unknown>,
  endpoint: string,
  apiKey: string,
): Promise<TData> => {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
    },
    body: JSON.stringify({ query, variables }),
  });

  const payload = (await response.json()) as GraphQLPayload<TData>;

  if (!response.ok || payload.errors?.length) {
    const message =
      payload.errors?.map((item) => item.message).filter(Boolean).join(' | ') ||
      `HTTP ${response.status}`;
    throw new Error(`GraphQL request failed: ${message}`);
  }

  if (!payload.data) {
    throw new Error('GraphQL response without data');
  }

  return payload.data;
};

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export class ScheduledRideProcessor {
  private readonly options: ScheduledRideProcessorOptions;
  private readonly eventBridge: EventBridgeClient;

  constructor(options: ScheduledRideProcessorOptions) {
    this.options = options;
    this.eventBridge = new EventBridgeClient({});
  }

  /**
   * Fetch all SCHEDULED orders whose scheduledFor ≤ now.
   * Supports pagination up to 200 items per page (max one page).
   */
  async fetchDueOrders(): Promise<ScheduledOrder[]> {
    const data = await gqlRequest<{
      listOrders?: {
        items?: Array<ScheduledOrder | null> | null;
        nextToken?: string | null;
      } | null;
    }>(
      `query ListScheduledOrders($filter: ModelOrderFilterInput, $limit: Int) {
        listOrders(filter: $filter, limit: $limit) {
          items {
            id
            scheduledFor
            status
            userId
          }
        }
      }`,
      { filter: { status: { eq: 'SCHEDULED' } }, limit: 200 },
      this.options.graphqlEndpoint,
      this.options.graphqlApiKey,
    );

    const orders = (data.listOrders?.items ?? []).filter(
      (item): item is ScheduledOrder => Boolean(item?.id),
    );

    if (orders.length >= 200) {
      console.warn('[ScheduledRideProcessor] Reached 200-item limit — some orders may be missed');
    }

    return orders;
  }

  /**
   * Filter the given orders, returning only those whose scheduledFor
   * has already passed (or is exactly now).
   */
  filterDueOrders(orders: ScheduledOrder[]): ScheduledOrder[] {
    const now = Date.now();
    return orders.filter((order) => {
      if (!order.scheduledFor) return false;
      const scheduledAtMs = Date.parse(order.scheduledFor);
      return Number.isFinite(scheduledAtMs) && scheduledAtMs <= now;
    });
  }

  /**
   * Transition a single order from SCHEDULED → PENDING via AppSync.
   */
  async activateOrder(orderId: string): Promise<void> {
    await gqlRequest(
      `mutation ActivateScheduledTrip($input: UpdateOrderInput!) {
        updateOrder(input: $input) {
          id
          status
        }
      }`,
      { input: { id: orderId, status: 'PENDING' } },
      this.options.graphqlEndpoint,
      this.options.graphqlApiKey,
    );
  }

  /**
   * Publish a ScheduledTripReady event to EventBridge.
   */
  async publishReadyEvent(orderId: string, scheduledFor: string, userId: string): Promise<void> {
    await this.eventBridge.send(
      new PutEventsCommand({
        Entries: [
          {
            EventBusName: this.options.eventBusName ?? 'default',
            Source: 'godeluxe.scheduled-trips',
            DetailType: 'ScheduledTripReady',
            Detail: JSON.stringify({ orderId, scheduledFor, userId }),
          },
        ],
      }),
    );
  }

  /**
   * Process all due orders: fetch, filter, activate, and publish events.
   * Returns counts for logging.
   */
  async processDueOrders(): Promise<{ scanned: number; activated: number }> {
    const allOrders = await this.fetchDueOrders();
    const dueOrders = this.filterDueOrders(allOrders);

    for (const order of dueOrders) {
      if (!order.scheduledFor) continue;
      try {
        await this.activateOrder(order.id);
        await this.publishReadyEvent(order.id, order.scheduledFor, order.userId ?? 'unknown');
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(`[ScheduledRideProcessor] Failed to activate order ${order.id}: ${message}`);
      }
    }

    return { scanned: allOrders.length, activated: dueOrders.length };
  }
}
