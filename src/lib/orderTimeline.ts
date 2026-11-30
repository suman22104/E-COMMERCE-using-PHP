/**
 * Pure post-purchase order timeline normalization & filtering helpers.
 * Converts any OrderRecord into a canonical 4-stage milestone journey
 * (Order Placed -> Processed -> Shipped -> Delivered, plus optional Return & Refund).
 */

import type { OrderRecord, OrderStatus } from '../types/commerce.ts';

export type CanonicalStageKey =
  | 'order_placed'
  | 'processed'
  | 'shipped'
  | 'delivered'
  | 'return_refund';

export type MilestoneState = 'completed' | 'current' | 'upcoming';

export interface OrderMilestone {
  key: CanonicalStageKey;
  title: string;
  detail: string;
  timestamp: string;
  state: MilestoneState;
}

export interface OrderJourneySummary {
  orderId: string;
  currentStatusLabel: string;
  progressPercent: number;
  completedCoreStages: number;
  totalCoreStages: 4;
  milestones: OrderMilestone[];
  isReturnFlow: boolean;
}

export type OrderHistoryFilter = 'all' | 'active' | 'delivered' | 'returns';

const STATUS_STAGE_RANK: Record<OrderStatus, number> = {
  confirmed: 0,
  packed: 1,
  shipped: 2,
  out_for_delivery: 2,
  delivered: 3,
  return_requested: 4,
  refunded: 4,
};

function findStep(order: OrderRecord, statuses: OrderStatus[]) {
  return order.timeline.find((entry) => statuses.includes(entry.status));
}

export function getOrderStatusLabel(status: OrderStatus): string {
  switch (status) {
    case 'confirmed':
      return 'Order Placed';
    case 'packed':
      return 'Processed';
    case 'shipped':
      return 'Shipped';
    case 'out_for_delivery':
      return 'Out for Delivery';
    case 'delivered':
      return 'Delivered';
    case 'return_requested':
      return 'Return Requested';
    case 'refunded':
      return 'Refunded';
  }
}

/**
 * Projects any OrderRecord into the detailed 4-step milestone timeline
 * (Order Placed, Processed, Shipped, Delivered) plus an optional Return & Refund stage.
 */
export function buildOrderJourney(order: OrderRecord): OrderJourneySummary {
  const rank = STATUS_STAGE_RANK[order.status] ?? 0;
  const isReturnFlow = order.status === 'return_requested' || order.status === 'refunded';

  const placedStep = findStep(order, ['confirmed']);
  const processedStep = findStep(order, ['packed']);
  const shippedStep = findStep(order, ['out_for_delivery'])?.completed
    ? findStep(order, ['out_for_delivery'])
    : findStep(order, ['shipped']);
  const outStep = findStep(order, ['out_for_delivery']);
  const deliveredStep = findStep(order, ['delivered']);
  const returnStep = findStep(order, ['return_requested', 'refunded']);

  const coreDefinitions: Array<{
    key: CanonicalStageKey;
    title: string;
    rankIdx: number;
    step: OrderRecord['timeline'][number] | undefined;
    fallbackDetail: string;
    fallbackTimestamp: string;
  }> = [
    {
      key: 'order_placed',
      title: 'Order Placed',
      rankIdx: 0,
      step: placedStep,
      fallbackDetail: 'Order confirmed and payment verification logged.',
      fallbackTimestamp: new Date(order.createdAt).toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
      }),
    },
    {
      key: 'processed',
      title: 'Processed',
      rankIdx: 1,
      step: processedStep,
      fallbackDetail: 'Seller quality check and plastic-free protective packing.',
      fallbackTimestamp: 'Within 24 hrs',
    },
    {
      key: 'shipped',
      title: 'Shipped',
      rankIdx: 2,
      step: shippedStep,
      fallbackDetail:
        outStep && !outStep.completed && shippedStep?.completed
          ? `${shippedStep.label} · Next: ${outStep.label}`
          : 'Dispatched via verified courier partner with live scan tracking.',
      fallbackTimestamp: 'Pending dispatch',
    },
    {
      key: 'delivered',
      title: 'Delivered',
      rankIdx: 3,
      step: deliveredStep,
      fallbackDetail: 'Hand-delivered with OTP confirmation at shipping address.',
      fallbackTimestamp: outStep?.timestamp?.startsWith('Expected') ? outStep.timestamp : 'Pending',
    },
  ];

  const milestones: OrderMilestone[] = coreDefinitions.map((def) => {
    const isCompleted =
      def.step?.completed === true ||
      (isReturnFlow ? true : def.rankIdx < rank) ||
      (order.status === 'delivered' && def.rankIdx <= 3);

    let state: MilestoneState;
    if (order.status === 'delivered' || isReturnFlow) {
      state = 'completed';
    } else if (def.rankIdx === rank) {
      state = 'current';
    } else if (isCompleted) {
      state = 'completed';
    } else {
      state = 'upcoming';
    }

    const detail =
      def.key === 'shipped' &&
      shippedStep?.completed &&
      outStep &&
      !outStep.completed &&
      !isReturnFlow
        ? `${shippedStep.label} — ${outStep.label} (${outStep.timestamp})`
        : def.step?.label || def.fallbackDetail;

    return {
      key: def.key,
      title: def.title,
      detail,
      timestamp: def.step?.timestamp || def.fallbackTimestamp,
      state,
    };
  });

  if (isReturnFlow) {
    milestones.push({
      key: 'return_refund',
      title: order.status === 'refunded' ? 'Refund Completed' : 'Return Requested',
      detail:
        returnStep?.label ||
        (order.returnReason
          ? `Return initiated: ${order.returnReason}`
          : 'Return pickup scheduled and refund queued.'),
      timestamp: returnStep?.timestamp || 'In progress',
      state: order.status === 'refunded' ? 'completed' : 'current',
    });
  }

  const completedCoreStages = milestones
    .slice(0, 4)
    .filter((m) => m.state === 'completed' || m.state === 'current').length;

  const progressPercent =
    order.status === 'delivered' || isReturnFlow
      ? 100
      : Math.round((Math.min(rank, 3) / 3) * 100);

  return {
    orderId: order.id,
    currentStatusLabel: getOrderStatusLabel(order.status),
    progressPercent,
    completedCoreStages,
    totalCoreStages: 4,
    milestones,
    isReturnFlow,
  };
}

/**
 * Filters orders for the post-purchase timeline view.
 */
export function filterOrdersByStatus(
  orders: OrderRecord[],
  filter: OrderHistoryFilter
): OrderRecord[] {
  if (filter === 'all') return orders;
  if (filter === 'delivered') {
    return orders.filter((o) => o.status === 'delivered');
  }
  if (filter === 'returns') {
    return orders.filter((o) => o.status === 'return_requested' || o.status === 'refunded');
  }
  return orders.filter(
    (o) =>
      o.status === 'confirmed' ||
      o.status === 'packed' ||
      o.status === 'shipped' ||
      o.status === 'out_for_delivery'
  );
}

const FORWARD_TRANSITIONS: Partial<Record<OrderStatus, OrderStatus>> = {
  confirmed: 'packed',
  packed: 'shipped',
  shipped: 'out_for_delivery',
  out_for_delivery: 'delivered',
};

const DEFAULT_STAGE_LABELS: Record<OrderStatus, string> = {
  confirmed: 'Order verified & payment captured',
  packed: 'Processed, quality-checked & packed in plastic-free wrap',
  shipped: 'Dispatched via BlueDart Express with live courier scans',
  out_for_delivery: 'Out for delivery with local courier partner',
  delivered: 'Delivered safely with OTP verification',
  return_requested: 'Return & refund initiated',
  refunded: 'Refund settled to original payment method',
};

/**
 * Returns the next fulfillment stage for an active order, or null if terminal.
 */
export function getNextOrderStatus(status: OrderStatus): OrderStatus | null {
  return FORWARD_TRANSITIONS[status] ?? null;
}

/**
 * Purely advances an order to its next fulfillment status with a timestamped timeline entry.
 * Returns null if the order is already delivered, returned, or refunded.
 */
export function advanceOrderRecord(
  order: OrderRecord,
  timestampLabel: string
): OrderRecord | null {
  const nextStatus = getNextOrderStatus(order.status);
  if (!nextStatus) return null;

  const existingIndex = order.timeline.findIndex((step) => step.status === nextStatus);
  const nextTimeline =
    existingIndex >= 0
      ? order.timeline.map((step, idx) =>
          idx <= existingIndex
            ? {
                ...step,
                completed: true,
                timestamp: idx === existingIndex ? timestampLabel : step.timestamp,
                label:
                  idx === existingIndex && nextStatus === 'delivered'
                    ? DEFAULT_STAGE_LABELS.delivered
                    : step.label,
              }
            : step
        )
      : [
          ...order.timeline,
          {
            status: nextStatus,
            label: DEFAULT_STAGE_LABELS[nextStatus],
            timestamp: timestampLabel,
            completed: true,
          },
        ];

  return {
    ...order,
    status: nextStatus,
    paymentStatus:
      nextStatus === 'delivered' && order.paymentStatus === 'cod_pending'
        ? 'paid_test'
        : order.paymentStatus,
    timeline: nextTimeline,
  };
}

/**
 * Idempotently detects orders that newly moved from a non-delivered status into 'delivered'.
 * Ignores already-delivered historical orders and unseen initial snapshots.
 */
export function detectDeliveredOrderTransitions(
  previousStatuses: ReadonlyMap<string, OrderStatus>,
  nextOrders: OrderRecord[]
): OrderRecord[] {
  const newlyDelivered: OrderRecord[] = [];
  for (const order of nextOrders) {
    const prev = previousStatuses.get(order.id);
    if (prev && prev !== 'delivered' && order.status === 'delivered') {
      newlyDelivered.push(order);
    }
  }
  return newlyDelivered;
}

const DELIVERY_RATING_LABELS: Record<number, string> = {
  1: 'Delayed or damaged',
  2: 'Below expectations',
  3: 'Acceptable delivery',
  4: 'Smooth & on time',
  5: 'Seamless & plastic-free',
};

/**
 * Only delivered orders are eligible for delivery ratings.
 */
export function canRateDelivery(order: Pick<OrderRecord, 'status'>): boolean {
  return order.status === 'delivered';
}

export function getDeliveryRatingLabel(rating: number): string {
  return DELIVERY_RATING_LABELS[Math.round(rating)] ?? '';
}

export function validateDeliveryRating(
  rating: number,
  comment?: string
): { valid: boolean; error?: string } {
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return { valid: false, error: 'Please select a star rating between 1 and 5.' };
  }
  if (comment && comment.trim().length > 400) {
    return { valid: false, error: 'Feedback must be 400 characters or fewer.' };
  }
  return { valid: true };
}


