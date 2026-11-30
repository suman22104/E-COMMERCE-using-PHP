/**
 * Pure Restock Prediction engine for Kora's Seller & Admin Workspace.
 * Estimates days until stockout, projected stockout dates, and suggested reorder
 * dates + replenishment quantities using historical 30-day sales velocity, live
 * order momentum, supplier lead times, and configurable safety buffer days.
 */

import type { OrderRecord, Product, SellerProfile } from '../types/commerce.ts';

export type RestockUrgency = 'critical' | 'soon' | 'healthy';
export type VelocityTrend = 'accelerating' | 'steady' | 'cooling';

export interface RestockForecastItem {
  productId: string;
  title: string;
  category: Product['category'];
  image: string;
  sellerName: string;
  sellerBadge: SellerProfile['badge'];
  totalStock: number;
  variantCount: number;
  lowestVariantLabel: string;
  lowestVariantStock: number;
  soldLast30d: number;
  dailyVelocity: number; // units per day (1 decimal)
  velocityTrend: VelocityTrend;
  leadTimeDays: number;
  safetyBufferDays: number;
  daysUntilStockout: number;
  estimatedStockoutIso: string;
  estimatedStockoutLabel: string;
  daysUntilReorder: number;
  suggestedReorderIso: string;
  suggestedReorderLabel: string;
  suggestedReorderQty: number;
  urgency: RestockUrgency;
  rationale: string;
}

export interface RestockForecastSummary {
  totalTracked: number;
  criticalCount: number;
  soonCount: number;
  healthyCount: number;
  totalRecommendedUnits: number;
  safetyBufferDays: number;
  nextStockoutTitle: string | null;
  nextStockoutDays: number | null;
  generatedAtIso: string;
}

export interface RestockForecastResult {
  summary: RestockForecastSummary;
  items: RestockForecastItem[];
}

/**
 * Deterministic 30-day historical sales baseline per catalog SKU (units/30d)
 * reflecting verified Kora craft-atelier turnover prior to live session orders.
 */
const HISTORICAL_30D_BASELINE: Record<string, { sold30d: number; trend: VelocityTrend }> = {
  'prod-acacia-desk': { sold30d: 32, trend: 'accelerating' },
  'prod-cricket-polo': { sold30d: 96, trend: 'accelerating' },
  'prod-cricket-ball-stand': { sold30d: 72, trend: 'accelerating' },
  'prod-khadi-overshirt': { sold30d: 62, trend: 'steady' },
  'prod-brass-lamp': { sold30d: 26, trend: 'steady' },
  'prod-cork-desk-set': { sold30d: 78, trend: 'accelerating' },
  'prod-cricket-almanac': { sold30d: 24, trend: 'steady' },
  'prod-walnut-headphones': { sold30d: 28, trend: 'cooling' },
  'prod-gooseneck-kettle': { sold30d: 31, trend: 'steady' },
};

const CATEGORY_LEAD_TIME_DAYS: Record<Product['category'], number> = {
  'Study & Workspace': 10,
  Apparel: 7,
  'Audio & Tech': 8,
  'Home & Brew': 6,
  'Gifts & Sport': 5,
};

function addDays(baseDate: Date, days: number): Date {
  const next = new Date(baseDate.getTime());
  next.setUTCDate(next.getUTCDate() + Math.max(0, Math.round(days)));
  return next;
}

function formatShortDate(date: Date): string {
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function roundToLotSize(units: number): number {
  const clamped = Math.max(5, Math.ceil(units));
  return Math.ceil(clamped / 5) * 5;
}

function getFallbackBaseline30d(product: Product): { sold30d: number; trend: VelocityTrend } {
  switch (product.category) {
    case 'Apparel':
      return { sold30d: 28, trend: 'steady' };
    case 'Gifts & Sport':
      return { sold30d: 24, trend: 'steady' };
    case 'Study & Workspace':
      return { sold30d: 15, trend: 'steady' };
    case 'Audio & Tech':
      return { sold30d: 16, trend: 'steady' };
    case 'Home & Brew':
      return { sold30d: 22, trend: 'steady' };
  }
}

/**
 * Computes historical sales velocity, projected stockout dates, and suggested
 * reorder dates for all active products.
 */
export function buildRestockPredictions(input: {
  products: Product[];
  sellers: SellerProfile[];
  orders: OrderRecord[];
  safetyBufferDays?: number;
  now?: Date;
}): RestockForecastResult {
  const now = input.now ? new Date(input.now.getTime()) : new Date();
  const safetyBufferDays = Math.max(
    1,
    Math.min(21, Math.round(input.safetyBufferDays ?? 5))
  );

  // Tally non-refunded live order units within the trailing 30-day window
  const cutoffMs = now.getTime() - 30 * 24 * 60 * 60 * 1000;
  const recentOrderUnits = new Map<string, number>();

  for (const order of input.orders) {
    if (order.status === 'refunded') continue;
    const orderMs = new Date(order.createdAt).getTime();
    if (!Number.isNaN(orderMs) && orderMs < cutoffMs) continue;
    for (const item of order.items) {
      recentOrderUnits.set(
        item.productId,
        (recentOrderUnits.get(item.productId) ?? 0) + Math.max(1, item.quantity)
      );
    }
  }

  const activeProducts = input.products.filter((p) => p.active);

  const items: RestockForecastItem[] = activeProducts.map((product) => {
    const seller =
      input.sellers.find((s) => s.id === product.sellerId) ?? input.sellers[0];

    const variants = product.variants.length > 0 ? product.variants : [];
    const totalStock = variants.reduce((sum, v) => sum + Math.max(0, v.stock), 0);
    const lowestVariant = variants.reduce(
      (min, v) => (!min || v.stock < min.stock ? v : min),
      variants[0]
    );

    const baseline =
      HISTORICAL_30D_BASELINE[product.id] ?? getFallbackBaseline30d(product);
    const liveUnits = recentOrderUnits.get(product.id) ?? 0;
    const soldLast30d = baseline.sold30d + liveUnits * 3; // Weight recent checkout momentum
    const rawDailyVelocity = Math.max(0.2, soldLast30d / 30);
    const dailyVelocity = Math.round(rawDailyVelocity * 10) / 10;

    const velocityTrend: VelocityTrend =
      liveUnits >= 2 ? 'accelerating' : baseline.trend;

    const baseLeadTime = CATEGORY_LEAD_TIME_DAYS[product.category] ?? 7;
    const sellerLeadAdjustment =
      seller?.badge === 'Under Review'
        ? 2
        : seller && seller.fulfillmentRate >= 98
        ? -1
        : 0;
    const leadTimeDays = Math.max(3, baseLeadTime + sellerLeadAdjustment);

    const daysUntilStockout =
      totalStock <= 0 ? 0 : Math.floor(totalStock / rawDailyVelocity);

    const stockoutDate = addDays(now, daysUntilStockout);
    const daysUntilReorder = daysUntilStockout - (leadTimeDays + safetyBufferDays);
    const reorderDate = addDays(now, Math.max(0, daysUntilReorder));

    let urgency: RestockUrgency = 'healthy';
    if (totalStock <= 0 || daysUntilReorder <= 0 || daysUntilStockout <= leadTimeDays) {
      urgency = 'critical';
    } else if (daysUntilReorder <= 7) {
      urgency = 'soon';
    }

    // Target 30 days of demand + lead time coverage minus remaining stock
    const targetStock = Math.ceil(rawDailyVelocity * (30 + leadTimeDays));
    const suggestedReorderQty = roundToLotSize(Math.max(10, targetStock - totalStock));

    const suggestedReorderLabel =
      daysUntilReorder <= 0 ? 'Order today' : formatShortDate(reorderDate);

    const rationale =
      totalStock <= 0
        ? `Currently out of stock (${dailyVelocity}/day demand). Place an urgent replenishment order for ${suggestedReorderQty} units (${leadTimeDays}-day studio lead time).`
        : daysUntilReorder <= 0
        ? `At ${dailyVelocity} units/day with a ${leadTimeDays}-day studio lead time (+${safetyBufferDays}d buffer), stock runs out in ${daysUntilStockout}d — reorder ${suggestedReorderQty} units today.`
        : `At ${dailyVelocity} units/day, inventory covers ${daysUntilStockout} days. Reorder ${suggestedReorderQty} units by ${suggestedReorderLabel} to avoid stockout.`;

    return {
      productId: product.id,
      title: product.title,
      category: product.category,
      image: product.image,
      sellerName: seller?.name ?? 'Verified Craft Partner',
      sellerBadge: seller?.badge ?? 'Trusted Seller',
      totalStock,
      variantCount: variants.length,
      lowestVariantLabel: lowestVariant?.label ?? 'Standard',
      lowestVariantStock: lowestVariant?.stock ?? totalStock,
      soldLast30d,
      dailyVelocity,
      velocityTrend,
      leadTimeDays,
      safetyBufferDays,
      daysUntilStockout,
      estimatedStockoutIso: stockoutDate.toISOString().slice(0, 10),
      estimatedStockoutLabel:
        totalStock <= 0 ? 'Out of stock' : formatShortDate(stockoutDate),
      daysUntilReorder,
      suggestedReorderIso: reorderDate.toISOString().slice(0, 10),
      suggestedReorderLabel,
      suggestedReorderQty,
      urgency,
      rationale,
    };
  });

  // Sort most urgent first: smallest daysUntilReorder, then daysUntilStockout
  items.sort((a, b) => {
    if (a.daysUntilReorder !== b.daysUntilReorder) {
      return a.daysUntilReorder - b.daysUntilReorder;
    }
    return a.daysUntilStockout - b.daysUntilStockout;
  });

  const criticalCount = items.filter((i) => i.urgency === 'critical').length;
  const soonCount = items.filter((i) => i.urgency === 'soon').length;
  const healthyCount = items.filter((i) => i.urgency === 'healthy').length;
  const totalRecommendedUnits = items
    .filter((i) => i.urgency === 'critical' || i.urgency === 'soon')
    .reduce((sum, i) => sum + i.suggestedReorderQty, 0);

  const soonest = items[0] ?? null;

  return {
    summary: {
      totalTracked: items.length,
      criticalCount,
      soonCount,
      healthyCount,
      totalRecommendedUnits,
      safetyBufferDays,
      nextStockoutTitle: soonest ? soonest.title : null,
      nextStockoutDays: soonest ? soonest.daysUntilStockout : null,
      generatedAtIso: now.toISOString(),
    },
    items,
  };
}

/**
 * Distributes a replenished restock quantity evenly across a product's variants,
 * prioritizing lowest-stock variants first so multi-size apparel balances cleanly.
 */
export function distributeRestockAcrossVariants(
  variants: Product['variants'],
  addedQty: number
): Product['variants'] {
  if (variants.length === 0 || addedQty <= 0) return variants;
  const updated = variants.map((v) => ({ ...v }));
  let remaining = Math.round(addedQty);

  while (remaining > 0) {
    // Pick the variant currently holding the fewest units
    let lowestIdx = 0;
    for (let i = 1; i < updated.length; i += 1) {
      if (updated[i].stock < updated[lowestIdx].stock) {
        lowestIdx = i;
      }
    }
    updated[lowestIdx].stock += 1;
    remaining -= 1;
  }

  return updated;
}
