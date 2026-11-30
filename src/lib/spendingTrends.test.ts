/**
 * Deterministic unit tests for Kora's Monthly Spending Trends aggregation engine.
 * Run with: npx tsx --test src/lib/spendingTrends.test.ts
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { SEED_ORDERS } from '../data/catalog.ts';
import type { OrderRecord } from '../types/commerce.ts';
import { buildMonthlySpendingSeries, formatCompactInr } from './spendingTrends.ts';

const FIXED_REF_DATE = new Date('2026-11-27T12:00:00.000Z');

function makeOrder(overrides: Partial<OrderRecord> = {}): OrderRecord {
  return {
    id: 'KRA-TEST-SPEND',
    idempotencyKey: 'idem-spend',
    createdAt: '2026-11-15T10:00:00.000Z',
    customerEmail: 'customer@kora.shop',
    customerName: 'Aarav Sharma',
    shippingAddress: '42 Indiranagar, Bengaluru 560038',
    paymentMethod: 'upi',
    paymentStatus: 'paid_test',
    subtotal: 2000,
    taxTotal: 214,
    deliveryTotal: 0,
    discountTotal: 200,
    grandTotal: 1800,
    status: 'delivered',
    timeline: [],
    items: [
      {
        productId: 'prod-cricket-ball-stand',
        productTitle: 'Heritage Match Cricket Ball & Teak Stand',
        variantLabel: 'Burma Teak',
        quantity: 1,
        unitPrice: 1800,
        image: '/src/assets/images/cricket_ball_stand_1795752479802.jpg',
      },
    ],
    ...overrides,
  };
}

test('buildMonthlySpendingSeries produces exact 12-month and 6-month chronological spans', () => {
  const year = buildMonthlySpendingSeries(SEED_ORDERS, {
    months: 12,
    referenceDate: FIXED_REF_DATE,
    includeArchivedBaseline: true,
  });

  assert.equal(year.points.length, 12);
  assert.equal(year.points[0].monthKey, '2025-12');
  assert.equal(year.points[11].monthKey, '2026-11');
  assert.equal(year.rangeLabel, 'Dec 2025 – Nov 2026');
  assert.equal(year.points[11].source, 'live');
  assert.equal(year.points[11].spend, 2690 + 2682);
  assert.equal(year.points[10].spend, 3290);
  assert.equal(year.peakMonth?.monthKey, '2026-05');
  assert.ok(year.totalSpend > 30000);
  assert.ok(year.totalSavings > 3000);

  const halfYear = buildMonthlySpendingSeries(SEED_ORDERS, {
    months: 6,
    referenceDate: FIXED_REF_DATE,
    includeArchivedBaseline: true,
  });
  assert.equal(halfYear.points.length, 6);
  assert.equal(halfYear.points[0].monthKey, '2026-06');
  assert.equal(halfYear.points[5].monthKey, '2026-11');
});

test('buildMonthlySpendingSeries aggregates multiple live orders and excludes refunded orders', () => {
  const orders: OrderRecord[] = [
    makeOrder({ id: 'O1', createdAt: '2026-10-05T08:00:00.000Z', grandTotal: 2500, discountTotal: 250 }),
    makeOrder({ id: 'O2', createdAt: '2026-11-04T08:00:00.000Z', grandTotal: 3000, discountTotal: 300 }),
    makeOrder({ id: 'O3', createdAt: '2026-11-18T08:00:00.000Z', grandTotal: 2000, discountTotal: 150 }),
    makeOrder({
      id: 'O4',
      createdAt: '2026-11-20T08:00:00.000Z',
      grandTotal: 4500,
      discountTotal: 0,
      status: 'refunded',
    }),
  ];

  const liveOnly = buildMonthlySpendingSeries(orders, {
    months: 12,
    referenceDate: FIXED_REF_DATE,
    includeArchivedBaseline: false,
  });

  assert.equal(liveOnly.totalOrders, 3);
  assert.equal(liveOnly.totalSpend, 7500);
  assert.equal(liveOnly.totalSavings, 700);
  assert.equal(liveOnly.points[11].spend, 5000);
  assert.equal(liveOnly.points[10].spend, 2500);
  assert.equal(liveOnly.momDeltaPercent, 100);
  assert.equal(liveOnly.peakMonth?.monthKey, '2026-11');
});

test('formatCompactInr formats chart Y-axis currency ticks cleanly', () => {
  assert.equal(formatCompactInr(0), '₹0');
  assert.equal(formatCompactInr(850), '₹850');
  assert.equal(formatCompactInr(2500), '₹2.5k');
  assert.equal(formatCompactInr(9000), '₹9k');
  assert.equal(formatCompactInr(120000), '₹1.2L');
});
