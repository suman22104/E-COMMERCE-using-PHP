/**
 * Deterministic unit tests for Kora's Smart Arrival Estimation engine.
 * Run with: npx tsx --test src/lib/arrivalEstimation.test.ts
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { SEED_ORDERS } from '../data/catalog.ts';
import {
  estimateSmartArrival,
  parseDestinationFromAddress,
  type ArrivalEstimationItemInput,
} from './arrivalEstimation.ts';

const FIXED_NOW = new Date('2026-11-27T10:00:00.000Z');

const MEERUT_BALL: ArrivalEstimationItemInput = {
  productId: 'prod-cricket-ball-stand',
  title: 'Heritage Match Cricket Ball & Teak Stand',
  category: 'Gifts & Sport',
  sellerId: 'sel-meerut-craft',
  sellerName: 'Meerut Willow & Leather Co.',
  sellerLocation: 'Meerut, Uttar Pradesh',
  sellerFulfillmentRate: 99.1,
  sellerBadge: 'Verified Craft Partner',
  stock: 24,
};

const BENGALURU_LAMP: ArrivalEstimationItemInput = {
  productId: 'prod-brass-lamp',
  title: 'Surya Brushed Brass Study Lamp',
  category: 'Study & Workspace',
  sellerId: 'sel-bengaluru-studio',
  sellerName: 'Timber & Brass Workshop',
  sellerLocation: 'Bengaluru, Karnataka',
  sellerFulfillmentRate: 97.6,
  sellerBadge: 'Trusted Seller',
  stock: 15,
};

const BENGALURU_DESK: ArrivalEstimationItemInput = {
  productId: 'prod-acacia-desk',
  title: 'Neev Solid Acacia Home Study Desk',
  category: 'Study & Workspace',
  sellerId: 'sel-bengaluru-studio',
  sellerName: 'Timber & Brass Workshop',
  sellerLocation: 'Bengaluru, Karnataka',
  sellerFulfillmentRate: 97.6,
  sellerBadge: 'Trusted Seller',
  stock: 7,
};

const UNDER_REVIEW_AUDIO: ArrivalEstimationItemInput = {
  productId: 'prod-anc-headphones',
  title: 'Aria QuietLine ANC Headphones',
  category: 'Audio & Tech',
  sellerId: 'sel-acoustica-hub',
  sellerName: 'Aria Soundcraft India',
  sellerLocation: 'Mumbai, Maharashtra',
  sellerFulfillmentRate: 93.2,
  sellerBadge: 'Under Review',
  stock: 12,
};

test('parseDestinationFromAddress extracts 6-digit PIN and Indian metro corridor accurately', () => {
  const blr = parseDestinationFromAddress('42 Indiranagar 100ft Road, Bengaluru 560038');
  assert.equal(blr.pin, '560038');
  assert.equal(blr.region, 'south');
  assert.equal(blr.label, 'Bengaluru (560038)');
  assert.equal(blr.hasPrecision, true);

  const mum = parseDestinationFromAddress('Bandra West, Mumbai 400050');
  assert.equal(mum.pin, '400050');
  assert.equal(mum.region, 'west');

  const cityOnly = parseDestinationFromAddress('Salt Lake Sector V, Kolkata');
  assert.equal(cityOnly.pin, null);
  assert.equal(cityOnly.region, 'east');
  assert.equal(cityOnly.hasPrecision, true);

  const blank = parseDestinationFromAddress('');
  assert.equal(blank.hasPrecision, false);
  assert.equal(blank.region, 'unknown');
});

test('estimateSmartArrival produces monotonic confidence windows and higher confidence with PIN precision', () => {
  const withoutPin = estimateSmartArrival({
    items: [MEERUT_BALL],
    shippingAddress: '',
    paymentMethod: 'upi',
    historicalOrders: SEED_ORDERS,
    now: FIXED_NOW,
  });

  const withPin = estimateSmartArrival({
    items: [MEERUT_BALL],
    shippingAddress: '42 Indiranagar 100ft Road, Bengaluru 560038',
    paymentMethod: 'upi',
    historicalOrders: SEED_ORDERS,
    now: FIXED_NOW,
  });

  assert.equal(withPin.pinDetected, '560038');
  assert.equal(withPin.windows.length, 3);
  assert.ok(withPin.windows[0].confidence < withPin.windows[1].confidence);
  assert.ok(withPin.windows[1].confidence < withPin.windows[2].confidence);
  assert.ok(
    withPin.recommendedWindow.confidence > withoutPin.recommendedWindow.confidence,
    'PIN precision should raise delivery window confidence'
  );
  // Uses window ranges, never a bare single static date for the recommended window
  assert.match(withPin.recommendedWindow.dateRangeLabel, /–/);
});

test('same-region verified seller yields higher confidence than Under Review cross-region seller', () => {
  const localFast = estimateSmartArrival({
    items: [BENGALURU_LAMP],
    shippingAddress: 'Koramangala 4th Block, Bengaluru 560034',
    paymentMethod: 'upi',
    historicalOrders: SEED_ORDERS,
    now: FIXED_NOW,
  });

  const underReview = estimateSmartArrival({
    items: [UNDER_REVIEW_AUDIO],
    shippingAddress: 'Koramangala 4th Block, Bengaluru 560034',
    paymentMethod: 'upi',
    historicalOrders: SEED_ORDERS,
    now: FIXED_NOW,
  });

  assert.ok(localFast.recommendedWindow.confidence > underReview.recommendedWindow.confidence);
  assert.ok(
    underReview.factors.some((f) => f.toLowerCase().includes('review')),
    'Under Review seller should surface an honest fulfillment review caveat'
  );
});

test('COD payment method and multi-seller / bulky desk carts adjust confidence and caveats transparently', () => {
  const prepaid = estimateSmartArrival({
    items: [MEERUT_BALL],
    shippingAddress: '42 Indiranagar, Bengaluru 560038',
    paymentMethod: 'upi',
    historicalOrders: SEED_ORDERS,
    now: FIXED_NOW,
  });

  const cod = estimateSmartArrival({
    items: [MEERUT_BALL],
    shippingAddress: '42 Indiranagar, Bengaluru 560038',
    paymentMethod: 'cod',
    historicalOrders: SEED_ORDERS,
    now: FIXED_NOW,
  });

  assert.ok(cod.recommendedWindow.confidence < prepaid.recommendedWindow.confidence);
  assert.ok(cod.factors.some((f) => f.toLowerCase().includes('cash on delivery')));

  const multiBulky = estimateSmartArrival({
    items: [MEERUT_BALL, BENGALURU_DESK],
    shippingAddress: '42 Indiranagar, Bengaluru 560038',
    paymentMethod: 'card',
    historicalOrders: SEED_ORDERS,
    now: FIXED_NOW,
  });

  assert.ok(multiBulky.multiSellerNote, 'Multi-seller cart should include a consolidation note');
  assert.ok(multiBulky.factors.some((f) => f.toLowerCase().includes('furniture')));
  assert.ok(multiBulky.sampleSize > 300, 'Sample size should aggregate both sellers + historical orders');
});
