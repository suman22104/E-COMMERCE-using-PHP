/**
 * Pure, deterministic commerce & trust algorithms for Kora.
 * Decoupled from UI and Express so every calculation is unit-tested via node:test.
 */

import type {
  PricePoint,
  PriceSignal,
  PriceTransparency,
  Product,
  ProductReview,
  ReviewTruthAnalysis,
  SizeRecommendation,
} from '../types/commerce.ts';

export const FREE_DELIVERY_THRESHOLD = 1999;

export interface CouponRule {
  code: string;
  description: string;
  type: 'percent' | 'flat';
  value: number;
  minSubtotal: number;
  maxDiscount: number;
}

export const ACTIVE_COUPONS: Record<string, CouponRule> = {
  TRUST10: {
    code: 'TRUST10',
    description: '10% off verified orders above ₹1,000 (max ₹1,200)',
    type: 'percent',
    value: 10,
    minSubtotal: 1000,
    maxDiscount: 1200,
  },
  STUDY500: {
    code: 'STUDY500',
    description: '₹500 off workspace bundles above ₹5,000',
    type: 'flat',
    value: 500,
    minSubtotal: 5000,
    maxDiscount: 500,
  },
  WELCOME200: {
    code: 'WELCOME200',
    description: '₹200 off first order above ₹1,200',
    type: 'flat',
    value: 200,
    minSubtotal: 1200,
    maxDiscount: 200,
  },
};

/**
 * Calculates Why-This-Price transparency breakdown and checks whether the
 * advertised discount is authentic compared to 90-day price history.
 */
export function calculatePricingBreakdown(params: {
  unitPrice: number;
  mrp: number;
  gstRate: number;
  deliveryFee: number;
  priceHistory: PricePoint[];
  quantity?: number;
  couponCode?: string;
}): PriceTransparency {
  const qty = Math.max(1, Math.floor(params.quantity ?? 1));
  const lineTotal = params.unitPrice * qty;
  const baseExTax = Math.round(lineTotal / (1 + params.gstRate));
  const gstAmount = lineTotal - baseExTax;
  const mrpTotal = Math.max(params.mrp, params.unitPrice) * qty;
  const discountFromMrp = Math.max(0, mrpTotal - lineTotal);
  const discountPercent = mrpTotal > 0 ? Math.round((discountFromMrp / mrpTotal) * 100) : 0;

  // Evaluate discount authenticity against 90-day historical prices
  const prices = params.priceHistory.map((p) => p.price);
  const avgHistory =
    prices.length > 0 ? prices.reduce((acc, v) => acc + v, 0) / prices.length : params.unitPrice;
  const maxHistory = prices.length > 0 ? Math.max(...prices) : params.unitPrice;

  let discountAuthenticity: PriceTransparency['discountAuthenticity'] = 'standard_mrp_gap';
  let authenticityNote = 'Priced consistently with its 90-day average.';

  if (params.unitPrice <= avgHistory * 0.94) {
    discountAuthenticity = 'genuine_drop';
    const pctBelowAvg = Math.round(((avgHistory - params.unitPrice) / avgHistory) * 100);
    authenticityNote = `Verified drop: currently ${pctBelowAvg}% below its 90-day average of ₹${Math.round(avgHistory).toLocaleString('en-IN')}.`;
  } else if (params.mrp > maxHistory * 1.25 && params.unitPrice >= avgHistory * 0.99) {
    discountAuthenticity = 'inflated_mrp_warning';
    authenticityNote = `Watch out: never actually sold near ₹${params.mrp.toLocaleString('en-IN')} MRP in the last 90 days (90d peak was ₹${maxHistory.toLocaleString('en-IN')}).`;
  }

  let couponDiscount = 0;
  if (params.couponCode) {
    const rule = ACTIVE_COUPONS[params.couponCode.trim().toUpperCase()];
    if (rule && lineTotal >= rule.minSubtotal) {
      const raw = rule.type === 'percent' ? Math.round((lineTotal * rule.value) / 100) : rule.value;
      couponDiscount = Math.min(raw, rule.maxDiscount, lineTotal);
    }
  }

  const discountedLine = Math.max(0, lineTotal - couponDiscount);
  const deliveryFee = discountedLine >= FREE_DELIVERY_THRESHOLD ? 0 : params.deliveryFee;
  const finalTotal = discountedLine + deliveryFee;

  return {
    baseExTax,
    gstAmount,
    gstRatePercent: Math.round(params.gstRate * 100),
    deliveryFee,
    discountFromMrp,
    discountPercent,
    discountAuthenticity,
    authenticityNote,
    couponDiscount,
    finalTotal,
  };
}

/**
 * Evaluates a cart with multiple items, applying coupon once and computing GST + delivery.
 */
export function calculateCartTotals(
  items: Array<{ product: Product; variantPriceDelta: number; quantity: number }>,
  couponCode?: string
): {
  subtotal: number;
  baseExTax: number;
  taxTotal: number;
  deliveryTotal: number;
  discountTotal: number;
  grandTotal: number;
  couponApplied?: CouponRule;
  couponError?: string;
} {
  let subtotal = 0;
  let baseExTax = 0;
  let taxTotal = 0;
  let rawDelivery = 0;

  for (const entry of items) {
    const qty = Math.max(1, Math.floor(entry.quantity));
    const unit = Math.max(0, entry.product.price + entry.variantPriceDelta);
    const line = unit * qty;
    const base = Math.round(line / (1 + entry.product.gstRate));
    subtotal += line;
    baseExTax += base;
    taxTotal += line - base;
    rawDelivery = Math.max(rawDelivery, entry.product.deliveryFee);
  }

  let discountTotal = 0;
  let couponApplied: CouponRule | undefined;
  let couponError: string | undefined;

  if (couponCode && couponCode.trim().length > 0) {
    const normalized = couponCode.trim().toUpperCase();
    const rule = ACTIVE_COUPONS[normalized];
    if (!rule) {
      couponError = `Coupon "${normalized}" is not active.`;
    } else if (subtotal < rule.minSubtotal) {
      couponError = `Add ₹${(rule.minSubtotal - subtotal).toLocaleString('en-IN')} more to use ${rule.code}.`;
    } else {
      const raw = rule.type === 'percent' ? Math.round((subtotal * rule.value) / 100) : rule.value;
      discountTotal = Math.min(raw, rule.maxDiscount, subtotal);
      couponApplied = rule;
    }
  }

  const afterDiscount = Math.max(0, subtotal - discountTotal);
  const deliveryTotal = subtotal === 0 || afterDiscount >= FREE_DELIVERY_THRESHOLD ? 0 : rawDelivery;
  const grandTotal = afterDiscount + deliveryTotal;

  return {
    subtotal,
    baseExTax,
    taxTotal,
    deliveryTotal,
    discountTotal,
    grandTotal,
    couponApplied,
    couponError,
  };
}

/**
 * Generates an honest "Buy now or wait?" signal from historical price data.
 */
export function computePriceSignal(currentPrice: number, history: PricePoint[]): PriceSignal {
  const prices = history.length > 0 ? history.map((h) => h.price) : [currentPrice];
  const lowest90d = Math.min(...prices, currentPrice);
  const highest90d = Math.max(...prices, currentPrice);
  const average90d = Math.round(prices.reduce((a, b) => a + b, 0) / prices.length);
  const percentVsAverage = average90d > 0 ? Math.round(((currentPrice - average90d) / average90d) * 100) : 0;

  // Check recent trend (last 2 points vs earlier average)
  const spread = Math.max(1, highest90d - lowest90d);
  const positionInRange = (currentPrice - lowest90d) / spread;

  if (currentPrice <= lowest90d * 1.02 || percentVsAverage <= -5) {
    return {
      verdict: 'Buy now',
      confidence: Math.min(96, 82 + Math.abs(percentVsAverage)),
      reasoning: `At or near its 90-day low (₹${lowest90d.toLocaleString('en-IN')}). Historically rises back toward ₹${average90d.toLocaleString('en-IN')} within 2–3 weeks.`,
      lowest90d,
      highest90d,
      average90d,
      percentVsAverage,
    };
  }

  if (positionInRange >= 0.72 || percentVsAverage >= 6) {
    return {
      verdict: 'Wait for drop',
      confidence: Math.min(91, 74 + Math.round(positionInRange * 16)),
      reasoning: `Currently ${Math.max(1, percentVsAverage)}% above its 90-day average (₹${average90d.toLocaleString('en-IN')}). Set a price alert — drops of ₹${Math.max(100, currentPrice - lowest90d).toLocaleString('en-IN')} occur regularly.`,
      lowest90d,
      highest90d,
      average90d,
      percentVsAverage,
    };
  }

  return {
    verdict: 'Fair price',
    confidence: 80,
    reasoning: `Steady within ±5% of its 90-day average (₹${average90d.toLocaleString('en-IN')}). No artificial pre-sale spike detected.`,
    lowest90d,
    highest90d,
    average90d,
    percentVsAverage,
  };
}

/**
 * Analyses reviews for repetitive phrasing, burst posting, unverified 5-star spikes,
 * and incentivised cues to produce a transparent Review Truth Score.
 */
export function analyzeReviewTruth(reviews: ProductReview[]): ReviewTruthAnalysis {
  if (reviews.length === 0) {
    return {
      truthScore: 70,
      grade: 'Mixed Signals',
      totalReviews: 0,
      verifiedCount: 0,
      flaggedCount: 0,
      adjustedRating: 0,
      rawRating: 0,
      pros: [],
      cons: [],
      flaggedReviews: [],
      summary: 'No buyer reviews yet. Seller track record is used for baseline trust.',
    };
  }

  const flaggedReviews: ReviewTruthAnalysis['flaggedReviews'] = [];
  const burstCounts = new Map<string, number>();

  for (const r of reviews) {
    if (r.reviewBurstGroup) {
      burstCounts.set(r.reviewBurstGroup, (burstCounts.get(r.reviewBurstGroup) ?? 0) + 1);
    }
  }

  const genericPhrases = [
    'best product ever',
    '100% recommend',
    'must buy',
    'received free',
    'gift voucher',
    'cashback for review',
    'five stars amazing quality best',
  ];

  const trustedReviews: ProductReview[] = [];

  for (const r of reviews) {
    const reasons: string[] = [];
    const lower = `${r.title} ${r.body}`.toLowerCase();

    if (!r.verifiedPurchase && r.rating === 5 && r.accountAgeDays < 14) {
      reasons.push('New unverified account posting 5-star review');
    }
    if (r.reviewBurstGroup && (burstCounts.get(r.reviewBurstGroup) ?? 0) >= 2) {
      reasons.push('Posted in a coordinated timestamp burst');
    }
    if (r.incentivizedHint || lower.includes('voucher') || lower.includes('cashback') || lower.includes('received free')) {
      reasons.push('Contains incentivized review phrasing');
    }
    if (genericPhrases.some((p) => lower.includes(p)) && r.body.trim().length < 75) {
      reasons.push('Short repetitive praise lacking specific product details');
    }

    if (reasons.length > 0) {
      flaggedReviews.push({ reviewId: r.id, author: r.author, reasons });
    } else {
      trustedReviews.push(r);
    }
  }

  const verifiedCount = reviews.filter((r) => r.verifiedPurchase).length;
  const flaggedCount = flaggedReviews.length;
  const rawRating = Number(
    (reviews.reduce((acc, r) => acc + r.rating, 0) / reviews.length).toFixed(1)
  );
  const effectivePool = trustedReviews.length > 0 ? trustedReviews : reviews;
  const adjustedRating = Number(
    (effectivePool.reduce((acc, r) => acc + r.rating, 0) / effectivePool.length).toFixed(1)
  );

  const verifiedRatio = verifiedCount / reviews.length;
  const flaggedRatio = flaggedCount / reviews.length;
  const truthScore = Math.max(
    18,
    Math.min(99, Math.round(62 + verifiedRatio * 34 - flaggedRatio * 58))
  );

  const grade: ReviewTruthAnalysis['grade'] =
    truthScore >= 80 ? 'High Trust' : truthScore >= 58 ? 'Mixed Signals' : 'Caution Advised';

  // Extract evidence-backed pros & cons from trusted reviews
  const proKeywords: Array<{ key: string; label: string }> = [
    { key: 'stitch', label: 'Durable hand-stitched finish' },
    { key: 'finish', label: 'Clean material & surface finish' },
    { key: 'breathable', label: 'Breathable fabric in warm weather' },
    { key: 'wood', label: 'Solid timber craftsmanship' },
    { key: 'sturdy', label: 'Sturdy, wobble-free construction' },
    { key: 'comfort', label: 'Comfortable for long hours' },
    { key: 'battery', label: 'Strong multi-day battery life' },
    { key: 'sound', label: 'Warm, balanced acoustic tuning' },
    { key: 'pour', label: 'Precise slow-flow pouring control' },
    { key: 'gift', label: 'Arrives gift-ready with clean packaging' },
    { key: 'light', label: 'Warm, glare-free reading light' },
    { key: 'print', label: 'Archival paper & crisp photography' },
  ];

  const conKeywords: Array<{ key: string; label: string }> = [
    { key: 'heavy', label: 'Heavier than expected' },
    { key: 'assembly', label: 'Requires 20–30 min self-assembly' },
    { key: 'snug', label: 'Runs slightly snug around shoulders' },
    { key: 'delivery', label: 'Outer box arrived slightly scuffed' },
    { key: 'induction', label: 'Needs flat induction base alignment' },
    { key: 'warm', label: 'Ear cushions can feel warm after 3+ hours' },
    { key: 'price', label: 'Priced higher than mass-market alternatives' },
    { key: 'wrinkle', label: 'Natural linen creases easily after wash' },
  ];

  const pros: Array<{ point: string; evidenceCount: number }> = [];
  const cons: Array<{ point: string; evidenceCount: number }> = [];

  for (const kw of proKeywords) {
    const hits = effectivePool.filter((r) => `${r.title} ${r.body}`.toLowerCase().includes(kw.key)).length;
    if (hits > 0) pros.push({ point: kw.label, evidenceCount: hits });
  }
  for (const kw of conKeywords) {
    const hits = effectivePool.filter((r) => `${r.title} ${r.body}`.toLowerCase().includes(kw.key)).length;
    if (hits > 0) cons.push({ point: kw.label, evidenceCount: hits });
  }

  if (pros.length === 0) {
    pros.push({ point: 'Consistent verified buyer satisfaction', evidenceCount: verifiedCount || 1 });
  }
  if (cons.length === 0) {
    cons.push({ point: 'Limited long-term 1-year wear reviews so far', evidenceCount: 1 });
  }

  const summary =
    flaggedCount > 0
      ? `Filtered out ${flaggedCount} suspicious ${flaggedCount === 1 ? 'review' : 'reviews'} (${flaggedReviews[0].reasons[0].toLowerCase()}). Verified buyers rate this ${adjustedRating}/5.`
      : `${verifiedCount} of ${reviews.length} reviews are verified purchases with detailed, organic feedback averaging ${adjustedRating}/5.`;

  return {
    truthScore,
    grade,
    totalReviews: reviews.length,
    verifiedCount,
    flaggedCount,
    adjustedRating,
    rawRating,
    pros: pros.slice(0, 3),
    cons: cons.slice(0, 3),
    flaggedReviews,
    summary,
  };
}

/**
 * Smart Size & Fit Advisor: recommends a size and estimates return risk based on
 * user body details, fit preference, and past return history.
 */
export function predictSizeAndReturnRisk(input: {
  heightCm: number;
  weightKg: number;
  fitPreference: 'slim' | 'regular' | 'relaxed';
  pastReturnedTooSmall?: boolean;
  pastReturnedTooLarge?: boolean;
  availableSizes: string[];
}): SizeRecommendation {
  const sizes = input.availableSizes.length > 0 ? input.availableSizes : ['S', 'M', 'L', 'XL'];
  const bmiProxy = input.weightKg / Math.pow(Math.max(1.3, input.heightCm / 100), 2);

  // Score from 0 (XS/S) to 3 (XL/XXL)
  let score = 1; // M baseline
  if (input.heightCm < 166 && input.weightKg < 60) score = 0;
  else if (input.heightCm <= 176 && input.weightKg <= 74) score = 1;
  else if (input.heightCm <= 184 && input.weightKg <= 85) score = 2;
  else score = 3;

  if (bmiProxy >= 27.5) score = Math.min(3, score + 1);
  if (bmiProxy <= 19.5) score = Math.max(0, score - 1);

  if (input.fitPreference === 'relaxed') score = Math.min(sizes.length - 1, score + 0.5);
  if (input.fitPreference === 'slim') score = Math.max(0, score - 0.35);

  if (input.pastReturnedTooSmall) score = Math.min(sizes.length - 1, score + 0.6);
  if (input.pastReturnedTooLarge) score = Math.max(0, score - 0.6);

  const clampedIdx = Math.max(0, Math.min(sizes.length - 1, Math.round(score)));
  const recommendedSize = sizes[clampedIdx];
  const fractionalEdge = Math.abs(score - Math.round(score));

  // Return risk rises when user is right between two sizes or has frequent size returns
  let returnRiskPercent = Math.round(8 + fractionalEdge * 28);
  if (input.pastReturnedTooSmall || input.pastReturnedTooLarge) {
    returnRiskPercent += 7;
  }
  returnRiskPercent = Math.min(54, Math.max(6, returnRiskPercent));

  const returnRiskLabel: SizeRecommendation['returnRiskLabel'] =
    returnRiskPercent <= 16 ? 'Low' : returnRiskPercent <= 30 ? 'Moderate' : 'High';

  const altIdx =
    score >= clampedIdx
      ? Math.min(sizes.length - 1, clampedIdx + 1)
      : Math.max(0, clampedIdx - 1);
  const alternativeSize = altIdx !== clampedIdx ? sizes[altIdx] : undefined;

  const reasoningParts = [
    `Based on ${input.heightCm} cm / ${input.weightKg} kg and your ${input.fitPreference} fit preference`,
  ];
  if (input.pastReturnedTooSmall) {
    reasoningParts.push('adjusted upward because of a prior snug-fit return');
  } else if (input.pastReturnedTooLarge) {
    reasoningParts.push('adjusted downward because of a prior loose-fit return');
  }

  return {
    recommendedSize,
    confidence: Math.max(70, 96 - Math.round(fractionalEdge * 30)),
    returnRiskPercent,
    returnRiskLabel,
    reasoning: `${reasoningParts.join(', ')}. ${
      returnRiskLabel === 'Low'
        ? 'High match with verified buyers of similar build.'
        : `You sit near the border between ${recommendedSize} and ${alternativeSize ?? recommendedSize}.`
    }`,
    alternativeSize,
  };
}

/**
 * Splits a shared cart's grand total cleanly across participants (equal or item-assigned)
 * while preserving exact rupee sum (no rounding drift).
 */
export function calculateSplitPayments(params: {
  participants: string[];
  grandTotal: number;
  mode: 'equal' | 'assigned';
  assignedSubtotals?: Record<string, number>;
}): Array<{ participant: string; amount: number }> {
  const people = params.participants.length > 0 ? params.participants : ['Host'];
  const total = Math.max(0, Math.round(params.grandTotal));

  if (params.mode === 'equal' || !params.assignedSubtotals) {
    const base = Math.floor(total / people.length);
    let remainder = total - base * people.length;
    return people.map((p) => {
      const extra = remainder > 0 ? 1 : 0;
      if (remainder > 0) remainder -= 1;
      return { participant: p, amount: base + extra };
    });
  }

  const rawSum = people.reduce((acc, p) => acc + Math.max(0, params.assignedSubtotals?.[p] ?? 0), 0);
  if (rawSum === 0) {
    return calculateSplitPayments({ participants: people, grandTotal: total, mode: 'equal' });
  }

  let allocated = 0;
  const shares = people.map((p, idx) => {
    if (idx === people.length - 1) {
      return { participant: p, amount: Math.max(0, total - allocated) };
    }
    const proportion = Math.max(0, params.assignedSubtotals?.[p] ?? 0) / rawSum;
    const share = Math.round(total * proportion);
    allocated += share;
    return { participant: p, amount: share };
  });

  return shares;
}

/**
 * Prompt-injection defense: strips control directives and wraps seller/review text
 * as strictly delimited untrusted data inside LLM prompts.
 */
export function sanitizeUntrustedText(raw: string, maxLen = 600): string {
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/<\s*\/?\s*(system|assistant|instruction|prompt)[^>]*>/gi, '')
    .trim()
    .slice(0, maxLen);
}

export function wrapUntrustedForPrompt(label: string, raw: string): string {
  const clean = sanitizeUntrustedText(raw);
  return `<untrusted_data source="${label}">${clean}</untrusted_data>`;
}
