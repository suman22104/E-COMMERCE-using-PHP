/**
 * Deterministic unit tests for Kora's Smart Size & Fit helper.
 * Run with: npx tsx --test src/lib/smartSizeFit.test.ts
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { SEED_ORDERS } from '../data/catalog.ts';
import type { OrderRecord } from '../types/commerce.ts';
import {
  analyzeSmartSizeFit,
  extractApparelPurchaseSignals,
  getEligibleFitSurveyItems,
} from './smartSizeFit.ts';

test('extractApparelPurchaseSignals parses real apparel sizes from SEED_ORDERS and ignores non-apparel variants', () => {
  const signals = extractApparelPurchaseSignals(SEED_ORDERS, [
    { category: 'Apparel', size: 'S', returned: true, reason: 'Slightly snug around shoulders' },
  ]);

  // SEED_ORDERS has M (Khadi Overshirt) and L (Cricket Polo), plus non-apparel Burma Teak / Matte Black 600ml
  const sizes = signals.map((s) => `${s.size}:${s.outcome}`);
  assert.ok(sizes.includes('M:kept'));
  assert.ok(sizes.includes('L:kept'));
  assert.ok(sizes.includes('S:returned_too_small'));
  assert.equal(
    signals.some((s) => s.productTitle.includes('Kettle')),
    false,
    'Non-apparel items should be excluded from sizing signals'
  );
});

test('analyzeSmartSizeFit blends purchase history & measurements and produces per-size breakdown', () => {
  const signals = extractApparelPurchaseSignals(SEED_ORDERS, [
    { category: 'Apparel', size: 'S', returned: true, reason: 'Slightly snug around shoulders' },
  ]);

  const withHistory = analyzeSmartSizeFit({
    heightCm: 176,
    weightKg: 74,
    fitPreference: 'regular',
    availableSizes: ['S', 'M', 'L', 'XL'],
    garmentFitSpec: 'Classic regular fit (pre-shrunk)',
    purchaseSignals: signals,
    usePurchaseHistory: true,
  });

  assert.equal(withHistory.sizeBreakdown.length, 4);
  const recTile = withHistory.sizeBreakdown.find((opt) => opt.isRecommended);
  assert.ok(recTile);
  assert.equal(recTile.matchPercent, withHistory.confidence);
  assert.ok(['M', 'L'].includes(withHistory.recommendedSize));
  assert.ok(withHistory.confidence >= 80);
  assert.ok(withHistory.historySummary.includes('Kept'));
  assert.ok(withHistory.historySummary.includes('Returned S'));

  // Disabling purchase history removes signal usage
  const measurementsOnly = analyzeSmartSizeFit({
    heightCm: 176,
    weightKg: 74,
    fitPreference: 'regular',
    availableSizes: ['S', 'M', 'L', 'XL'],
    purchaseSignals: signals,
    usePurchaseHistory: false,
  });
  assert.equal(measurementsOnly.signalsAnalyzed.length, 0);
});

test('returned too-small order pushes recommendation up and chest measurement refines fit', () => {
  const returnedSmallOrder: OrderRecord = {
    ...SEED_ORDERS[0],
    id: 'KRA-RET-1',
    status: 'return_requested',
    returnReason: 'Size M felt too tight across the chest',
    items: [
      {
        productId: 'prod-khadi-overshirt',
        productTitle: 'Sage Handloom Khadi Linen Overshirt',
        variantLabel: 'M',
        quantity: 1,
        unitPrice: 2890,
        image: '/src/assets/images/khadi_linen_overshirt_1795752480279.jpg',
      },
    ],
  };

  const signals = extractApparelPurchaseSignals([returnedSmallOrder]);
  assert.equal(signals[0].outcome, 'returned_too_small');

  const result = analyzeSmartSizeFit({
    heightCm: 175,
    weightKg: 73,
    chestCm: 105,
    fitPreference: 'regular',
    availableSizes: ['S', 'M', 'L', 'XL'],
    purchaseSignals: signals,
    usePurchaseHistory: true,
  });

  assert.equal(result.recommendedSize, 'L');
  assert.ok(result.reasoning.includes('105 cm chest'));
});

test('getEligibleFitSurveyItems selects delivered apparel items only and excludes non-apparel or undelivered orders', () => {
  const eligible = getEligibleFitSurveyItems(SEED_ORDERS);
  // In SEED_ORDERS, KRA-2026-7935 is delivered and contains Cricket Polo (Size L) + Cricket Ball (Burma Teak).
  // KRA-2026-8412 is shipped (not yet delivered). KRA-2026-7104 is a kettle (non-apparel).
  assert.equal(eligible.length, 1);
  assert.equal(eligible[0].orderId, 'KRA-2026-7935');
  assert.equal(eligible[0].productId, 'prod-cricket-polo');
  assert.equal(eligible[0].variantLabel, 'L');
});

test('post-purchase fit survey verdicts automatically recalibrate Smart Size & Fit recommendations', () => {
  const baseOrders = structuredClone(SEED_ORDERS);
  const deliveredOrder = baseOrders.find((o) => o.id === 'KRA-2026-7935')!;

  // 1. User reports Size L felt "Too loose" -> engine shifts down to Size M
  deliveredOrder.fitFeedback = [
    {
      orderId: deliveredOrder.id,
      productId: 'prod-cricket-polo',
      productTitle: 'Classic Cable-Trim Organic Cricket Polo',
      variantLabel: 'L',
      verdict: 'too_loose',
      fitAreas: ['Shoulders', 'Chest'],
      submittedAt: '27 Nov, 11:40 PM',
    },
  ];
  const tooLooseSignals = extractApparelPurchaseSignals(baseOrders);
  const afterTooLoose = analyzeSmartSizeFit({
    heightCm: 175,
    weightKg: 72,
    fitPreference: 'regular',
    availableSizes: ['S', 'M', 'L', 'XL'],
    purchaseSignals: tooLooseSignals,
    usePurchaseHistory: true,
  });
  assert.equal(afterTooLoose.recommendedSize, 'M');
  assert.ok(afterTooLoose.historySummary.includes('too loose'));

  // 2. User edits feedback to "Too tight" -> engine shifts up to Size XL
  deliveredOrder.fitFeedback[0].verdict = 'too_tight';
  const tooTightSignals = extractApparelPurchaseSignals(baseOrders);
  const afterTooTight = analyzeSmartSizeFit({
    heightCm: 175,
    weightKg: 72,
    fitPreference: 'regular',
    availableSizes: ['S', 'M', 'L', 'XL'],
    purchaseSignals: tooTightSignals,
    usePurchaseHistory: true,
  });
  assert.equal(afterTooTight.recommendedSize, 'XL');
  assert.ok(afterTooTight.historySummary.includes('too tight'));

  // 3. User edits feedback to "Just right" -> reinforces Size L with high confidence & low return risk
  deliveredOrder.fitFeedback[0].verdict = 'just_right';
  const justRightSignals = extractApparelPurchaseSignals(baseOrders);
  const afterJustRight = analyzeSmartSizeFit({
    heightCm: 175,
    weightKg: 72,
    fitPreference: 'regular',
    availableSizes: ['S', 'M', 'L', 'XL'],
    purchaseSignals: justRightSignals,
    usePurchaseHistory: true,
  });
  assert.equal(afterJustRight.recommendedSize, 'L');
  assert.equal(afterJustRight.returnRiskLabel, 'Low');
  assert.ok(afterJustRight.confidence >= 90);
});

test('currentProductId prioritizes exact prior kept purchase of the same apparel item', () => {
  const signals = extractApparelPurchaseSignals(SEED_ORDERS);

  // In SEED_ORDERS, shopper kept Size L of prod-cricket-polo and Size M of prod-khadi-overshirt
  const poloResult = analyzeSmartSizeFit({
    heightCm: 175,
    weightKg: 73,
    fitPreference: 'regular',
    availableSizes: ['S', 'M', 'L', 'XL'],
    currentProductId: 'prod-cricket-polo',
    purchaseSignals: signals,
    usePurchaseHistory: true,
  });

  assert.equal(poloResult.recommendedSize, 'L');
  assert.equal(poloResult.matchedSameProduct, true);
  assert.ok(poloResult.historySummary.includes('Previously kept L in this garment'));

  const overshirtResult = analyzeSmartSizeFit({
    heightCm: 175,
    weightKg: 73,
    fitPreference: 'regular',
    availableSizes: ['S', 'M', 'L', 'XL'],
    currentProductId: 'prod-khadi-overshirt',
    purchaseSignals: signals,
    usePurchaseHistory: true,
  });

  assert.equal(overshirtResult.recommendedSize, 'M');
  assert.equal(overshirtResult.matchedSameProduct, true);
  assert.ok(overshirtResult.historySummary.includes('Previously kept M in this garment'));
});

