/**
 * Deterministic unit tests for Kora's Restock Prediction engine.
 * Run with: npx tsx --test src/lib/restockPrediction.test.ts
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { SEED_ORDERS, SEED_PRODUCTS, SEED_SELLERS } from '../data/catalog.ts';
import type { OrderRecord } from '../types/commerce.ts';
import {
  buildRestockPredictions,
  distributeRestockAcrossVariants,
} from './restockPrediction.ts';

const FIXED_NOW = new Date('2026-11-27T12:00:00.000Z');

test('buildRestockPredictions ranks most urgent SKUs first with valid stockout and reorder dates', () => {
  const forecast = buildRestockPredictions({
    products: SEED_PRODUCTS,
    sellers: SEED_SELLERS,
    orders: SEED_ORDERS,
    safetyBufferDays: 5,
    now: FIXED_NOW,
  });

  assert.equal(forecast.summary.totalTracked, SEED_PRODUCTS.filter((p) => p.active).length);
  assert.equal(
    forecast.summary.criticalCount + forecast.summary.soonCount + forecast.summary.healthyCount,
    forecast.summary.totalTracked
  );
  assert.ok(forecast.items.length >= 6);

  // Verify ascending urgency sort order (daysUntilReorder)
  for (let i = 1; i < forecast.items.length; i += 1) {
    assert.ok(
      forecast.items[i].daysUntilReorder >= forecast.items[i - 1].daysUntilReorder,
      'Items must be sorted by daysUntilReorder ascending'
    );
  }

  // Every item must have positive velocity, lot-rounded reorder quantity, and valid ISO dates
  for (const item of forecast.items) {
    assert.ok(item.dailyVelocity > 0);
    assert.equal(item.suggestedReorderQty % 5, 0);
    assert.match(item.estimatedStockoutIso, /^\d{4}-\d{2}-\d{2}$/);
    assert.match(item.suggestedReorderIso, /^\d{4}-\d{2}-\d{2}$/);
  }
});

test('increasing safetyBufferDays pulls suggested reorder dates earlier and raises urgency', () => {
  const lowBuffer = buildRestockPredictions({
    products: SEED_PRODUCTS,
    sellers: SEED_SELLERS,
    orders: SEED_ORDERS,
    safetyBufferDays: 2,
    now: FIXED_NOW,
  });

  const highBuffer = buildRestockPredictions({
    products: SEED_PRODUCTS,
    sellers: SEED_SELLERS,
    orders: SEED_ORDERS,
    safetyBufferDays: 14,
    now: FIXED_NOW,
  });

  const lowDesk = lowBuffer.items.find((i) => i.productId === 'prod-acacia-desk')!;
  const highDesk = highBuffer.items.find((i) => i.productId === 'prod-acacia-desk')!;

  assert.equal(highDesk.daysUntilReorder, lowDesk.daysUntilReorder - 12);
  assert.ok(
    highBuffer.summary.criticalCount + highBuffer.summary.soonCount >=
      lowBuffer.summary.criticalCount + lowBuffer.summary.soonCount
  );
});

test('live recent orders accelerate sales velocity and shorten stockout runway', () => {
  const baseline = buildRestockPredictions({
    products: SEED_PRODUCTS,
    sellers: SEED_SELLERS,
    orders: [],
    safetyBufferDays: 5,
    now: FIXED_NOW,
  });

  const surgeOrder: OrderRecord = {
    ...SEED_ORDERS[0],
    id: 'KRA-SURGE-1',
    createdAt: '2026-11-26T10:00:00.000Z',
    status: 'confirmed',
    items: [
      {
        productId: 'prod-brass-lamp',
        productTitle: 'Verandah Solid Brass Banker Lamp',
        variantLabel: 'Forest Green Shade',
        quantity: 6,
        unitPrice: 3890,
        image: '/src/assets/images/brass_desk_lamp_1795752478246.jpg',
      },
    ],
  };

  const withSurge = buildRestockPredictions({
    products: SEED_PRODUCTS,
    sellers: SEED_SELLERS,
    orders: [surgeOrder],
    safetyBufferDays: 5,
    now: FIXED_NOW,
  });

  const baseLamp = baseline.items.find((i) => i.productId === 'prod-brass-lamp')!;
  const surgeLamp = withSurge.items.find((i) => i.productId === 'prod-brass-lamp')!;

  assert.ok(surgeLamp.dailyVelocity > baseLamp.dailyVelocity);
  assert.ok(surgeLamp.daysUntilStockout < baseLamp.daysUntilStockout);
  assert.equal(surgeLamp.velocityTrend, 'accelerating');
});

test('distributeRestockAcrossVariants prioritizes lowest-stock sizes and preserves exact total added', () => {
  const polo = SEED_PRODUCTS.find((p) => p.id === 'prod-cricket-polo')!;
  const beforeTotal = polo.variants.reduce((sum, v) => sum + v.stock, 0);
  const replenished = distributeRestockAcrossVariants(polo.variants, 20);
  const afterTotal = replenished.reduce((sum, v) => sum + v.stock, 0);

  assert.equal(afterTotal, beforeTotal + 20);
  const minBefore = Math.min(...polo.variants.map((v) => v.stock));
  const minAfter = Math.min(...replenished.map((v) => v.stock));
  assert.ok(minAfter > minBefore, 'Lowest-stock variant should receive priority replenishment');
});
