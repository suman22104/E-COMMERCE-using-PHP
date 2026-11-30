import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceOrderRecord,
  buildOrderJourney,
  canRateDelivery,
  detectDeliveredOrderTransitions,
  filterOrdersByStatus,
  getDeliveryRatingLabel,
  getNextOrderStatus,
  validateDeliveryRating,
} from './orderTimeline';
import type { OrderRecord, OrderStatus } from '../types/commerce';

function makeOrder(overrides: Partial<OrderRecord> = {}): OrderRecord {
  return {
    id: 'KRA-TEST-1',
    idempotencyKey: 'idem-1',
    createdAt: '2026-11-20T10:00:00.000Z',
    customerEmail: 'buyer@kora.shop',
    customerName: 'Meera Nair',
    shippingAddress: '12 Park Street, Kolkata',
    paymentMethod: 'upi',
    paymentStatus: 'paid_test',
    subtotal: 2000,
    taxTotal: 240,
    deliveryTotal: 0,
    discountTotal: 0,
    grandTotal: 2000,
    status: 'shipped',
    timeline: [
      { status: 'confirmed', label: 'Order verified', timestamp: '20 Nov, 10:00 AM', completed: true },
      { status: 'packed', label: 'Packed in paper wrap', timestamp: '21 Nov, 09:00 AM', completed: true },
      { status: 'shipped', label: 'Shipped via BlueDart', timestamp: '21 Nov, 05:30 PM', completed: true },
      { status: 'out_for_delivery', label: 'Out for delivery', timestamp: 'Expected 23 Nov', completed: false },
      { status: 'delivered', label: 'Delivered with OTP', timestamp: 'Pending', completed: false },
    ],
    items: [],
    ...overrides,
  };
}

test('buildOrderJourney maps an in-transit shipped order to 4 canonical milestones with 67% progress', () => {
  const journey = buildOrderJourney(makeOrder({ status: 'shipped' }));
  assert.equal(journey.milestones.length, 4);
  assert.deepEqual(
    journey.milestones.map((m) => m.title),
    ['Order Placed', 'Processed', 'Shipped', 'Delivered']
  );
  assert.deepEqual(
    journey.milestones.map((m) => m.state),
    ['completed', 'completed', 'current', 'upcoming']
  );
  assert.equal(journey.progressPercent, 67);
  assert.equal(journey.currentStatusLabel, 'Shipped');
});

test('buildOrderJourney marks all 4 core stages completed for delivered orders', () => {
  const journey = buildOrderJourney(makeOrder({ status: 'delivered' }));
  assert.equal(journey.progressPercent, 100);
  assert.equal(journey.completedCoreStages, 4);
  assert.ok(journey.milestones.every((m) => m.state === 'completed'));
});

test('buildOrderJourney appends Return Requested milestone when order enters return flow', () => {
  const journey = buildOrderJourney(
    makeOrder({
      status: 'return_requested',
      returnReason: 'Size felt tight',
      timeline: [
        ...makeOrder().timeline.map((t) => ({ ...t, completed: true })),
        {
          status: 'return_requested',
          label: 'Return & refund initiated: Size felt tight',
          timestamp: '25 Nov, 04:15 PM',
          completed: true,
        },
      ],
    })
  );

  assert.equal(journey.isReturnFlow, true);
  assert.equal(journey.milestones.length, 5);
  assert.equal(journey.milestones[4].title, 'Return Requested');
  assert.equal(journey.milestones[4].state, 'current');
});

test('filterOrdersByStatus slices orders into active, delivered, and returns cleanly', () => {
  const list = [
    makeOrder({ id: 'O1', status: 'shipped' }),
    makeOrder({ id: 'O2', status: 'delivered' }),
    makeOrder({ id: 'O3', status: 'return_requested' }),
    makeOrder({ id: 'O4', status: 'confirmed' }),
  ];

  assert.deepEqual(
    filterOrdersByStatus(list, 'all').map((o) => o.id),
    ['O1', 'O2', 'O3', 'O4']
  );
  assert.deepEqual(
    filterOrdersByStatus(list, 'active').map((o) => o.id),
    ['O1', 'O4']
  );
  assert.deepEqual(
    filterOrdersByStatus(list, 'delivered').map((o) => o.id),
    ['O2']
  );
  assert.deepEqual(
    filterOrdersByStatus(list, 'returns').map((o) => o.id),
    ['O3']
  );
});

test('advanceOrderRecord steps confirmed -> packed -> shipped -> out_for_delivery -> delivered cleanly', () => {
  assert.equal(getNextOrderStatus('confirmed'), 'packed');
  assert.equal(getNextOrderStatus('shipped'), 'out_for_delivery');
  assert.equal(getNextOrderStatus('out_for_delivery'), 'delivered');
  assert.equal(getNextOrderStatus('delivered'), null);

  const shipped = makeOrder({ status: 'shipped', paymentStatus: 'cod_pending' });
  const out = advanceOrderRecord(shipped, '26 Nov, 08:30 PM');
  assert.ok(out);
  assert.equal(out.status, 'out_for_delivery');
  assert.equal(out.paymentStatus, 'cod_pending');

  const delivered = advanceOrderRecord(out, '26 Nov, 08:45 PM');
  assert.ok(delivered);
  assert.equal(delivered.status, 'delivered');
  assert.equal(delivered.paymentStatus, 'paid_test');
  assert.equal(delivered.timeline.find((s) => s.status === 'delivered')?.completed, true);
  assert.equal(advanceOrderRecord(delivered, '26 Nov, 09:00 PM'), null);
});

test('detectDeliveredOrderTransitions fires only on non-delivered -> delivered transitions', () => {
  const prev = new Map<string, OrderStatus>([
    ['O1', 'out_for_delivery'],
    ['O2', 'delivered'],
    ['O3', 'shipped'],
  ]);

  const next = [
    makeOrder({ id: 'O1', status: 'delivered' }),
    makeOrder({ id: 'O2', status: 'delivered' }),
    makeOrder({ id: 'O3', status: 'out_for_delivery' }),
    makeOrder({ id: 'O4', status: 'delivered' }), // Unseen historical order
  ];

  const triggered = detectDeliveredOrderTransitions(prev, next);
  assert.deepEqual(
    triggered.map((o) => o.id),
    ['O1']
  );

  // Subsequent poll with identical statuses must not re-trigger
  const updatedPrev = new Map<string, OrderStatus>(next.map((o) => [o.id, o.status]));
  assert.deepEqual(detectDeliveredOrderTransitions(updatedPrev, next), []);
});

test('canRateDelivery and validateDeliveryRating enforce Delivered eligibility and 1-5 star bounds', () => {
  assert.equal(canRateDelivery({ status: 'shipped' }), false);
  assert.equal(canRateDelivery({ status: 'out_for_delivery' }), false);
  assert.equal(canRateDelivery({ status: 'delivered' }), true);
  assert.equal(canRateDelivery({ status: 'return_requested' }), false);

  assert.equal(getDeliveryRatingLabel(5), 'Seamless & plastic-free');
  assert.equal(validateDeliveryRating(0).valid, false);
  assert.equal(validateDeliveryRating(6).valid, false);
  assert.equal(validateDeliveryRating(4.5).valid, false);
  assert.equal(validateDeliveryRating(5, 'Arrived early in plastic-free wrap.').valid, true);
  assert.equal(validateDeliveryRating(4, 'x'.repeat(401)).valid, false);
});


