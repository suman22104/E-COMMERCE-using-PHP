/**
 * Pure Smart Size & Fit analysis engine for Kora apparel items.
 * Combines user body measurements (height, weight, optional chest), preferred drape,
 * garment cut cues, real previous purchase & return history, and post-purchase
 * "How did it fit?" survey feedback to recommend the highest-confidence size.
 */

import type {
  FitAreaTag,
  FitFeedbackEntry,
  FitSurveyVerdict,
  OrderRecord,
  SizeRecommendation,
  UserProfile,
} from '../types/commerce.ts';

export type FitPreference = 'slim' | 'regular' | 'relaxed';

export type PurchaseSignalOutcome =
  | 'kept'
  | 'fit_just_right'
  | 'fit_slightly_tight'
  | 'fit_too_tight'
  | 'fit_slightly_loose'
  | 'fit_too_loose'
  | 'returned_too_small'
  | 'returned_too_large'
  | 'returned_other';

export interface ApparelPurchaseSignal {
  id: string;
  orderId?: string;
  productId?: string;
  productTitle: string;
  size: string;
  outcome: PurchaseSignalOutcome;
  fitVerdict?: FitSurveyVerdict;
  fitAreas?: FitAreaTag[];
  reason?: string;
  source: 'fit_survey' | 'order_history' | 'fit_profile';
}

export interface EligibleFitSurveyItem {
  key: string;
  orderId: string;
  orderDate: string;
  productId: string;
  productTitle: string;
  variantLabel: string;
  image: string;
  existingFeedback?: FitFeedbackEntry;
}

export interface SizeFitOption {
  size: string;
  fitLabel: 'Too tight' | 'Snug' | 'True fit' | 'Relaxed' | 'Roomy';
  matchPercent: number;
  isRecommended: boolean;
}

export interface SmartSizeFitResult extends SizeRecommendation {
  sizeBreakdown: SizeFitOption[];
  signalsAnalyzed: ApparelPurchaseSignal[];
  historySummary: string;
  garmentCutNote: string;
  matchedSameProduct?: boolean;
}

export const FIT_SURVEY_OPTIONS: Array<{
  verdict: FitSurveyVerdict;
  label: string;
  shortLabel: string;
  description: string;
  scaleDelta: number;
}> = [
  {
    verdict: 'too_tight',
    label: 'Too tight',
    shortLabel: 'Too tight',
    description: 'Felt constricting — size up next time',
    scaleDelta: 1.0,
  },
  {
    verdict: 'slightly_tight',
    label: 'Slightly tight',
    shortLabel: 'Slightly tight',
    description: 'Wearable, a touch snug across chest or shoulders',
    scaleDelta: 0.48,
  },
  {
    verdict: 'just_right',
    label: 'Just right',
    shortLabel: 'Just right',
    description: 'Clean drape & comfortable movement',
    scaleDelta: 0,
  },
  {
    verdict: 'slightly_loose',
    label: 'Slightly loose',
    shortLabel: 'Slightly loose',
    description: 'A little extra room — could go trimmer',
    scaleDelta: -0.48,
  },
  {
    verdict: 'too_loose',
    label: 'Too loose',
    shortLabel: 'Too loose',
    description: 'Noticeably oversized — size down next time',
    scaleDelta: -1.0,
  },
];

export const FIT_AREA_TAGS: FitAreaTag[] = ['Shoulders', 'Chest', 'Length', 'Sleeves'];

const STANDARD_SIZE_SCALE = ['XS', 'S', 'M', 'L', 'XL', 'XXL'] as const;

export function normalizeApparelSize(label: string): string | null {
  const cleaned = label.trim().toUpperCase();
  if ((STANDARD_SIZE_SCALE as readonly string[]).includes(cleaned)) {
    return cleaned;
  }
  const tokenMatch = cleaned.match(/\b(XXL|XL|XS|S|M|L)\b/);
  return tokenMatch ? tokenMatch[1] : null;
}

export function isApparelOrderItem(variantLabel: string): boolean {
  return normalizeApparelSize(variantLabel) !== null;
}

export function getFitVerdictLabel(verdict: FitSurveyVerdict): string {
  return FIT_SURVEY_OPTIONS.find((opt) => opt.verdict === verdict)?.label ?? 'Just right';
}

export function getFitVerdictDelta(verdict: FitSurveyVerdict): number {
  return FIT_SURVEY_OPTIONS.find((opt) => opt.verdict === verdict)?.scaleDelta ?? 0;
}

function verdictToOutcome(verdict: FitSurveyVerdict): PurchaseSignalOutcome {
  switch (verdict) {
    case 'too_tight':
      return 'fit_too_tight';
    case 'slightly_tight':
      return 'fit_slightly_tight';
    case 'just_right':
      return 'fit_just_right';
    case 'slightly_loose':
      return 'fit_slightly_loose';
    case 'too_loose':
      return 'fit_too_loose';
  }
}

function sizeToScaleIndex(size: string): number {
  const norm = normalizeApparelSize(size);
  if (!norm) return 2; // M baseline
  const idx = STANDARD_SIZE_SCALE.indexOf(norm as (typeof STANDARD_SIZE_SCALE)[number]);
  return idx >= 0 ? idx : 2;
}

function classifyReturnReason(reason?: string): PurchaseSignalOutcome {
  if (!reason) return 'returned_other';
  const lower = reason.toLowerCase();
  if (
    lower.includes('tight') ||
    lower.includes('snug') ||
    lower.includes('small') ||
    lower.includes('narrow') ||
    lower.includes('short')
  ) {
    return 'returned_too_small';
  }
  if (
    lower.includes('loose') ||
    lower.includes('large') ||
    lower.includes('big') ||
    lower.includes('baggy') ||
    lower.includes('wide')
  ) {
    return 'returned_too_large';
  }
  return 'returned_other';
}

/**
 * Returns delivered apparel items eligible for the post-purchase "How did it fit?" survey.
 * Automatically picks up newly delivered orders when live order tracking completes.
 */
export function getEligibleFitSurveyItems(orders: OrderRecord[]): EligibleFitSurveyItem[] {
  const eligible: EligibleFitSurveyItem[] = [];
  const seen = new Set<string>();

  for (const order of orders) {
    if (order.status !== 'delivered') continue;
    for (const item of order.items) {
      const normSize = normalizeApparelSize(item.variantLabel);
      if (!normSize) continue;
      const key = `${order.id}:${item.productId}:${normSize}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const existingFeedback = order.fitFeedback?.find(
        (f) => f.productId === item.productId && normalizeApparelSize(f.variantLabel) === normSize
      );

      eligible.push({
        key,
        orderId: order.id,
        orderDate: order.createdAt,
        productId: item.productId,
        productTitle: item.productTitle,
        variantLabel: normSize,
        image: item.image,
        existingFeedback,
      });
    }
  }

  return eligible;
}

/**
 * Extracts verified apparel sizing signals from live Kora OrderRecord history
 * (including post-purchase "How did it fit?" surveys) and saved AI profile pastSizes.
 */
export function extractApparelPurchaseSignals(
  orders: OrderRecord[],
  profilePastSizes: UserProfile['aiProfile']['pastSizes'] = []
): ApparelPurchaseSignal[] {
  const signals: ApparelPurchaseSignal[] = [];
  const seenKeys = new Set<string>();

  for (const order of orders) {
    const isReturned = order.status === 'return_requested' || order.status === 'refunded';
    for (const item of order.items) {
      const normSize = normalizeApparelSize(item.variantLabel);
      if (!normSize) continue;

      const dedupeKey = `order:${order.id}:${item.productId}:${normSize}`;
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);

      const survey = order.fitFeedback?.find(
        (f) => f.productId === item.productId && normalizeApparelSize(f.variantLabel) === normSize
      );

      if (survey) {
        signals.push({
          id: `survey:${order.id}:${item.productId}:${normSize}`,
          orderId: order.id,
          productId: item.productId,
          productTitle: item.productTitle,
          size: normSize,
          outcome: verdictToOutcome(survey.verdict),
          fitVerdict: survey.verdict,
          fitAreas: survey.fitAreas,
          reason: survey.notes,
          source: 'fit_survey',
        });
        continue;
      }

      const outcome: PurchaseSignalOutcome = isReturned
        ? classifyReturnReason(order.returnReason)
        : 'kept';

      signals.push({
        id: dedupeKey,
        orderId: order.id,
        productId: item.productId,
        productTitle: item.productTitle,
        size: normSize,
        outcome,
        reason: isReturned ? order.returnReason : undefined,
        source: 'order_history',
      });
    }
  }

  for (let i = 0; i < profilePastSizes.length; i += 1) {
    const entry = profilePastSizes[i];
    const normSize = normalizeApparelSize(entry.size);
    if (!normSize) continue;

    // Skip profile survey entries already extracted directly from live orders
    if (
      entry.orderId &&
      entry.productId &&
      signals.some(
        (s) => s.orderId === entry.orderId && s.productId === entry.productId && s.size === normSize
      )
    ) {
      continue;
    }

    if (entry.fitVerdict) {
      signals.push({
        id: `profile-survey:${i}:${normSize}`,
        orderId: entry.orderId,
        productId: entry.productId,
        productTitle: entry.productTitle || entry.category || 'Past Apparel Order',
        size: normSize,
        outcome: verdictToOutcome(entry.fitVerdict),
        fitVerdict: entry.fitVerdict,
        fitAreas: entry.fitAreas,
        reason: entry.reason,
        source: 'fit_survey',
      });
      continue;
    }

    const outcome: PurchaseSignalOutcome = entry.returned
      ? classifyReturnReason(entry.reason)
      : 'kept';

    // Avoid duplicating identical size + outcome already captured from live orders
    const similarExists = signals.some((s) => s.size === normSize && s.outcome === outcome);
    if (similarExists) continue;

    signals.push({
      id: `profile:${i}:${normSize}`,
      productTitle: entry.productTitle || entry.category || 'Past Apparel Order',
      size: normSize,
      outcome,
      reason: entry.reason,
      source: 'fit_profile',
    });
  }

  return signals;
}

/**
 * Computes a complete Smart Size & Fit recommendation using body measurements,
 * optional chest width, garment cut cues, historical purchases/returns, and
 * post-purchase "How did it fit?" survey calibration signals.
 */
export function analyzeSmartSizeFit(input: {
  heightCm: number;
  weightKg: number;
  chestCm?: number;
  fitPreference: FitPreference;
  availableSizes: string[];
  garmentFitSpec?: string;
  currentProductId?: string;
  purchaseSignals?: ApparelPurchaseSignal[];
  usePurchaseHistory?: boolean;
}): SmartSizeFitResult {
  const available = input.availableSizes.length > 0 ? input.availableSizes : ['S', 'M', 'L', 'XL'];
  const useHistory = input.usePurchaseHistory ?? true;
  const activeSignals = useHistory ? input.purchaseSignals ?? [] : [];

  const safeHeight = Math.max(135, Math.min(215, Number.isFinite(input.heightCm) ? input.heightCm : 174));
  const safeWeight = Math.max(40, Math.min(150, Number.isFinite(input.weightKg) ? input.weightKg : 72));
  const bmi = safeWeight / Math.pow(safeHeight / 100, 2);

  // 1. Body measurement target on STANDARD_SIZE_SCALE (0=XS, 1=S, 2=M, 3=L, 4=XL, 5=XXL)
  let bodyTarget = 2.0; // M baseline
  if (safeHeight < 164 && safeWeight < 56) bodyTarget = 0.8; // XS-S
  else if (safeHeight < 170 && safeWeight < 64) bodyTarget = 1.3; // S
  else if (safeHeight <= 176 && safeWeight <= 73) bodyTarget = 2.05; // M
  else if (safeHeight <= 183 && safeWeight <= 84) bodyTarget = 2.95; // L
  else if (safeHeight <= 190 && safeWeight <= 96) bodyTarget = 3.85; // XL
  else bodyTarget = 4.6; // XXL

  if (bmi >= 27.5) bodyTarget += 0.65;
  else if (bmi >= 25.2) bodyTarget += 0.3;
  else if (bmi <= 19.2) bodyTarget -= 0.55;

  // Optional chest measurement refines torso accuracy strongly
  if (typeof input.chestCm === 'number' && Number.isFinite(input.chestCm) && input.chestCm >= 75 && input.chestCm <= 135) {
    // Typical Indian men's/unisex chest scale: S≈92, M≈98, L≈104, XL≈110, XXL≈116
    const chestScale = 1 + (input.chestCm - 92) / 6;
    bodyTarget = bodyTarget * 0.55 + chestScale * 0.45;
  }

  // 2. Garment cut & drape adjustment
  const fitSpecLower = (input.garmentFitSpec ?? '').toLowerCase();
  let garmentCutOffset = 0;
  let garmentCutNote = 'True-to-size standard cut.';
  if (fitSpecLower.includes('relaxed') || fitSpecLower.includes('oversized') || fitSpecLower.includes('boxy')) {
    garmentCutOffset = -0.25;
    garmentCutNote = 'Cut with an airy, slightly relaxed silhouette.';
  } else if (fitSpecLower.includes('slim') || fitSpecLower.includes('tailored') || fitSpecLower.includes('snug')) {
    garmentCutOffset = 0.25;
    garmentCutNote = 'Tailored cut — slightly closer through shoulders.';
  }

  let drapeOffset = 0;
  if (input.fitPreference === 'relaxed') drapeOffset = 0.45;
  else if (input.fitPreference === 'slim') drapeOffset = -0.35;

  let combinedTarget = bodyTarget + garmentCutOffset + drapeOffset;

  // 3. Purchase, return, and post-purchase fit survey calibration
  const surveySignals = activeSignals.filter(
    (s): s is ApparelPurchaseSignal & { fitVerdict: FitSurveyVerdict } =>
      s.source === 'fit_survey' && Boolean(s.fitVerdict)
  );
  const keptSignals = activeSignals.filter((s) => s.outcome === 'kept');
  const tooSmallSignals = activeSignals.filter((s) => s.outcome === 'returned_too_small');
  const tooLargeSignals = activeSignals.filter((s) => s.outcome === 'returned_too_large');

  const sameProductKept = input.currentProductId
    ? keptSignals.filter((s) => s.productId === input.currentProductId)
    : [];
  const sameProductSurvey = input.currentProductId
    ? surveySignals.filter((s) => s.productId === input.currentProductId)
    : [];
  const matchedSameProduct = sameProductKept.length > 0 || sameProductSurvey.length > 0;

  let historyAgreementBonus = 0;

  if (sameProductKept.length > 0) {
    const sameProductAvg =
      sameProductKept.reduce((sum, s) => sum + sizeToScaleIndex(s.size), 0) /
      sameProductKept.length;
    historyAgreementBonus = 7;
    // Verified kept purchase of this exact garment is the strongest fit anchor
    combinedTarget = combinedTarget * 0.25 + sameProductAvg * 0.75;
  } else if (keptSignals.length > 0) {
    const avgKeptScale =
      keptSignals.reduce((sum, s) => sum + sizeToScaleIndex(s.size), 0) / keptSignals.length;
    const delta = Math.abs(avgKeptScale - combinedTarget);
    if (delta <= 0.75) {
      historyAgreementBonus = 5;
    }
    // Weight verified kept apparel sizes alongside measurements
    combinedTarget = combinedTarget * 0.65 + avgKeptScale * 0.35;
  }

  if (tooSmallSignals.length > 0) {
    const maxTooSmall = Math.max(...tooSmallSignals.map((s) => sizeToScaleIndex(s.size)));
    // Push recommendation safely above returned too-small size
    combinedTarget = Math.max(combinedTarget + 0.35, maxTooSmall + 0.9);
  }
  if (tooLargeSignals.length > 0) {
    const minTooLarge = Math.min(...tooLargeSignals.map((s) => sizeToScaleIndex(s.size)));
    combinedTarget = Math.min(combinedTarget - 0.35, minTooLarge - 0.9);
  }

  // Explicit post-purchase "How did it fit?" survey feedback carries highest calibration fidelity
  if (surveySignals.length > 0) {
    const surveyIdeals = surveySignals.map(
      (s) => sizeToScaleIndex(s.size) + getFitVerdictDelta(s.fitVerdict)
    );
    const avgSurveyIdeal = surveyIdeals.reduce((sum, v) => sum + v, 0) / surveyIdeals.length;

    // Blend heavily toward the shopper's explicit post-purchase fit calibration
    combinedTarget = combinedTarget * 0.3 + avgSurveyIdeal * 0.7;

    // Enforce clear directional shift when shopper explicitly reported Too tight / Too loose
    const explicitTight = surveySignals.filter((s) => s.fitVerdict === 'too_tight');
    const explicitLoose = surveySignals.filter((s) => s.fitVerdict === 'too_loose');
    if (explicitTight.length > 0) {
      const maxTightIdx = Math.max(...explicitTight.map((s) => sizeToScaleIndex(s.size)));
      combinedTarget = Math.max(combinedTarget, maxTightIdx + 0.85);
    }
    if (explicitLoose.length > 0) {
      const minLooseIdx = Math.min(...explicitLoose.map((s) => sizeToScaleIndex(s.size)));
      combinedTarget = Math.min(combinedTarget, minLooseIdx - 0.85);
    }

    historyAgreementBonus = Math.max(historyAgreementBonus, 6);
  }

  // Clamp scale bounds
  combinedTarget = Math.max(0, Math.min(STANDARD_SIZE_SCALE.length - 1, combinedTarget));

  // 4. Score every available size variant
  const scored = available.map((size) => {
    const scaleIdx = sizeToScaleIndex(size);
    const diff = scaleIdx - combinedTarget; // negative = tighter, positive = looser
    const absDiff = Math.abs(diff);
    const rawMatch = Math.round(Math.max(22, Math.min(97, 94 - absDiff * 28 + historyAgreementBonus)));

    let fitLabel: SizeFitOption['fitLabel'] = 'True fit';
    if (diff <= -0.95) fitLabel = 'Too tight';
    else if (diff <= -0.35) fitLabel = 'Snug';
    else if (diff < 0.4) fitLabel = 'True fit';
    else if (diff < 1.0) fitLabel = 'Relaxed';
    else fitLabel = 'Roomy';

    return {
      size,
      scaleIdx,
      diff,
      absDiff,
      matchPercent: rawMatch,
      fitLabel,
    };
  });

  scored.sort((a, b) => a.absDiff - b.absDiff);
  const best = scored[0];
  const second = scored[1];

  const betweenSizes = best.absDiff > 0.32;
  let confidence = best.matchPercent;
  if (typeof input.chestCm === 'number' && input.chestCm >= 75) confidence = Math.min(97, confidence + 3);
  if (surveySignals.length > 0) confidence = Math.min(98, confidence + 2);
  if (activeSignals.length === 0) confidence = Math.max(72, confidence - 4);
  confidence = Math.max(68, Math.min(98, confidence));

  const sizeBreakdown: SizeFitOption[] = available.map((size) => {
    const match = scored.find((s) => s.size === size)!;
    const isRecommended = match.size === best.size;
    return {
      size: match.size,
      fitLabel: match.fitLabel,
      matchPercent: isRecommended ? confidence : Math.min(match.matchPercent, confidence - 2),
      isRecommended,
    };
  });

  const hasJustRightSurvey = surveySignals.some((s) => s.fitVerdict === 'just_right');
  const returnRiskPercent = Math.max(
    5,
    Math.min(
      44,
      Math.round(
        10 +
          (betweenSizes ? 10 : 0) +
          (tooSmallSignals.length > 0 || tooLargeSignals.length > 0 ? 4 : 0) +
          (activeSignals.length === 0 ? 5 : -2) +
          (surveySignals.length > 0 ? (hasJustRightSurvey ? -4 : -2) : 0)
      )
    )
  );
  const returnRiskLabel: SizeRecommendation['returnRiskLabel'] =
    returnRiskPercent <= 14 ? 'Low' : returnRiskPercent <= 24 ? 'Moderate' : 'High';

  // Compose transparent history summary
  const historyParts: string[] = [];
  if (surveySignals.length > 0) {
    const surveyList = surveySignals
      .slice(0, 2)
      .map(
        (s) =>
          `${s.size} (${s.productTitle.split(' ').slice(-2).join(' ')}) felt ${getFitVerdictLabel(
            s.fitVerdict
          ).toLowerCase()}`
      )
      .join(', ');
    historyParts.push(`Fit survey: ${surveyList}`);
  }
  if (sameProductKept.length > 0) {
    historyParts.push(`Previously kept ${sameProductKept[0].size} in this garment`);
  }
  const otherKeptSignals = keptSignals.filter(
    (s) => !input.currentProductId || s.productId !== input.currentProductId
  );
  if (otherKeptSignals.length > 0) {
    const summaryList = otherKeptSignals
      .slice(0, 2)
      .map((s) => `${s.size} (${s.productTitle.split(' ').slice(-2).join(' ')})`)
      .join(', ');
    historyParts.push(`Kept ${summaryList}`);
  }
  if (tooSmallSignals.length > 0) {
    historyParts.push(`Returned ${tooSmallSignals[0].size} (snug)`);
  }
  if (tooLargeSignals.length > 0) {
    historyParts.push(`Returned ${tooLargeSignals[0].size} (too loose)`);
  }

  const historySummary =
    historyParts.length > 0
      ? historyParts.join(' · ')
      : useHistory
      ? 'No prior apparel orders on file — calculated from your body measurements.'
      : 'Purchase history excluded by preference — calculated from measurements only.';

  const chestPhrase =
    typeof input.chestCm === 'number' && input.chestCm >= 75 ? `, ${input.chestCm} cm chest` : '';
  const reasoning = `For ${safeHeight} cm / ${safeWeight} kg${chestPhrase} preferring a ${input.fitPreference} drape, size ${best.size} gives the cleanest balance (${best.fitLabel.toLowerCase()}). ${
    historyParts.length > 0
      ? `Calibrated using your Kora fit feedback & history (${historySummary}).`
      : garmentCutNote
  }${
    betweenSizes && second
      ? ` If you prefer ${second.fitLabel.toLowerCase()} room, consider ${second.size}.`
      : ''
  }`;

  return {
    recommendedSize: best.size,
    confidence,
    returnRiskPercent,
    returnRiskLabel,
    reasoning,
    alternativeSize: betweenSizes && second ? second.size : undefined,
    sizeBreakdown,
    signalsAnalyzed: activeSignals,
    historySummary,
    garmentCutNote,
    matchedSameProduct,
  };
}
