/**
 * Pure monthly spending aggregation engine for Kora's Orders & Privacy view.
 * Combines live store orders with settled archived history over the trailing
 * 6 or 12 months, excluding refunded orders from net spend.
 */

import type { OrderRecord } from '../types/commerce.ts';

export interface MonthlySpendPoint {
  monthKey: string; // YYYY-MM
  shortLabel: string; // e.g., "Nov" or "Dec '25"
  fullLabel: string; // e.g., "November 2026"
  spend: number; // Net INR spent (excluding refunded orders)
  savings: number; // Verified coupon & discount savings in INR
  orderCount: number;
  source: 'live' | 'archived' | 'none';
  topCategory: string;
}

export interface SpendingTrendsSummary {
  points: MonthlySpendPoint[];
  totalSpend: number;
  totalSavings: number;
  totalOrders: number;
  monthlyAverage: number;
  activeMonthAverage: number;
  peakMonth: {
    monthKey: string;
    fullLabel: string;
    spend: number;
    orderCount: number;
  } | null;
  momDeltaPercent: number | null;
  rangeLabel: string;
}

interface ArchivedMonthEntry {
  spend: number;
  savings: number;
  orderCount: number;
  topCategory: string;
}

/**
 * Settled archived ledger for earlier months of the trailing year (prior to the
 * active recent orders window). Any month containing live OrderRecord entries
 * automatically uses live order totals instead of archived baseline data.
 */
const ARCHIVED_LEDGER_BY_MONTH: Record<string, ArchivedMonthEntry> = {
  '2025-12': { spend: 4450, savings: 490, orderCount: 2, topCategory: 'Gifts & Craft' },
  '2026-01': { spend: 1890, savings: 180, orderCount: 1, topCategory: 'Apparel' },
  '2026-02': { spend: 0, savings: 0, orderCount: 0, topCategory: 'No orders' },
  '2026-03': { spend: 3650, savings: 350, orderCount: 2, topCategory: 'Study & Workspace' },
  '2026-04': { spend: 2190, savings: 220, orderCount: 1, topCategory: 'Apparel' },
  '2026-05': { spend: 8980, savings: 1120, orderCount: 2, topCategory: 'Study & Workspace' },
  '2026-06': { spend: 1490, savings: 120, orderCount: 1, topCategory: 'Gifts & Sport' },
  '2026-07': { spend: 2740, savings: 310, orderCount: 1, topCategory: 'Home & Brew' },
  '2026-08': { spend: 0, savings: 0, orderCount: 0, topCategory: 'No orders' },
  '2026-09': { spend: 3180, savings: 410, orderCount: 2, topCategory: 'Audio & Tech' },
};

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const FULL_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function toMonthKey(year: number, monthIndexZeroBased: number): string {
  return `${year}-${String(monthIndexZeroBased + 1).padStart(2, '0')}`;
}

function inferCategoryLabelFromOrders(monthOrders: OrderRecord[]): string {
  const titles = monthOrders
    .flatMap((o) => o.items.map((i) => i.productTitle.toLowerCase()))
    .join(' ');
  if (!titles) return 'Curated Craft';
  if (titles.includes('desk') || titles.includes('lamp') || titles.includes('cork')) return 'Study & Workspace';
  if (titles.includes('cricket') || titles.includes('almanac')) return 'Gifts & Sport';
  if (titles.includes('kettle') || titles.includes('coffee') || titles.includes('cup')) return 'Home & Brew';
  if (titles.includes('overshirt') || titles.includes('polo') || titles.includes('khadi')) return 'Apparel';
  if (titles.includes('headphone') || titles.includes('anc') || titles.includes('audio')) return 'Audio & Tech';
  return 'Curated Craft';
}

/**
 * Formats INR compactly for chart Y-axis ticks (e.g., ₹0, ₹2.5k, ₹9k).
 */
export function formatCompactInr(value: number): string {
  if (value <= 0) return '₹0';
  if (value >= 100000) return `₹${(value / 100000).toFixed(1).replace(/\.0$/, '')}L`;
  if (value >= 1000) return `₹${(value / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return `₹${Math.round(value)}`;
}

/**
 * Builds a trailing 6- or 12-month chronological spending series and summary KPIs.
 */
export function buildMonthlySpendingSeries(
  orders: OrderRecord[],
  options: {
    months?: 6 | 12;
    referenceDate?: Date;
    includeArchivedBaseline?: boolean;
  } = {}
): SpendingTrendsSummary {
  const monthsCount = options.months ?? 12;
  const includeArchived = options.includeArchivedBaseline ?? true;

  // Determine anchor month (latest valid order month or referenceDate, defaulting to Nov 2026)
  let anchor = options.referenceDate ? new Date(options.referenceDate.getTime()) : new Date();
  if (Number.isNaN(anchor.getTime())) {
    anchor = new Date('2026-11-27T12:00:00.000Z');
  }
  for (const order of orders) {
    const parsed = new Date(order.createdAt);
    if (!Number.isNaN(parsed.getTime()) && parsed.getTime() > anchor.getTime()) {
      anchor = parsed;
    }
  }

  const endYear = anchor.getUTCFullYear();
  const endMonth = anchor.getUTCMonth(); // 0..11

  // Group live non-refunded orders by YYYY-MM
  const liveByMonth = new Map<string, OrderRecord[]>();
  for (const order of orders) {
    if (order.status === 'refunded') continue;
    const d = new Date(order.createdAt);
    if (Number.isNaN(d.getTime())) continue;
    const key = toMonthKey(d.getUTCFullYear(), d.getUTCMonth());
    const list = liveByMonth.get(key) ?? [];
    list.push(order);
    liveByMonth.set(key, list);
  }

  const points: MonthlySpendPoint[] = [];

  for (let offset = monthsCount - 1; offset >= 0; offset -= 1) {
    const cursor = new Date(Date.UTC(endYear, endMonth - offset, 1));
    const y = cursor.getUTCFullYear();
    const m = cursor.getUTCMonth();
    const monthKey = toMonthKey(y, m);
    const shortMonth = SHORT_MONTHS[m];
    const showYearSuffix = offset === monthsCount - 1 || m === 0;
    const shortLabel = showYearSuffix ? `${shortMonth} '${String(y).slice(-2)}` : shortMonth;
    const fullLabel = `${FULL_MONTHS[m]} ${y}`;

    const liveOrders = liveByMonth.get(monthKey);
    if (liveOrders && liveOrders.length > 0) {
      const spend = Math.round(liveOrders.reduce((sum, o) => sum + o.grandTotal, 0));
      const savings = Math.round(liveOrders.reduce((sum, o) => sum + (o.discountTotal || 0), 0));
      points.push({
        monthKey,
        shortLabel,
        fullLabel,
        spend,
        savings,
        orderCount: liveOrders.length,
        source: 'live',
        topCategory: inferCategoryLabelFromOrders(liveOrders),
      });
      continue;
    }

    const archived = includeArchived ? ARCHIVED_LEDGER_BY_MONTH[monthKey] : undefined;
    if (archived && archived.orderCount > 0) {
      points.push({
        monthKey,
        shortLabel,
        fullLabel,
        spend: archived.spend,
        savings: archived.savings,
        orderCount: archived.orderCount,
        source: 'archived',
        topCategory: archived.topCategory,
      });
      continue;
    }

    points.push({
      monthKey,
      shortLabel,
      fullLabel,
      spend: 0,
      savings: 0,
      orderCount: 0,
      source: 'none',
      topCategory: 'No orders',
    });
  }

  const totalSpend = points.reduce((sum, p) => sum + p.spend, 0);
  const totalSavings = points.reduce((sum, p) => sum + p.savings, 0);
  const totalOrders = points.reduce((sum, p) => sum + p.orderCount, 0);
  const monthlyAverage = points.length > 0 ? Math.round(totalSpend / points.length) : 0;

  const activeMonths = points.filter((p) => p.spend > 0);
  const activeMonthAverage =
    activeMonths.length > 0 ? Math.round(totalSpend / activeMonths.length) : 0;

  let peakPoint: MonthlySpendPoint | null = null;
  for (const p of points) {
    if (p.spend > 0 && (!peakPoint || p.spend > peakPoint.spend)) {
      peakPoint = p;
    }
  }

  const latest = points[points.length - 1];
  const previous = points[points.length - 2];
  const momDeltaPercent =
    latest && previous && previous.spend > 0
      ? Math.round(((latest.spend - previous.spend) / previous.spend) * 100)
      : null;

  const first = points[0];
  const rangeLabel =
    first && latest
      ? `${SHORT_MONTHS[Number(first.monthKey.slice(5, 7)) - 1]} ${first.monthKey.slice(0, 4)} – ${
          SHORT_MONTHS[Number(latest.monthKey.slice(5, 7)) - 1]
        } ${latest.monthKey.slice(0, 4)}`
      : 'Past 12 months';

  return {
    points,
    totalSpend,
    totalSavings,
    totalOrders,
    monthlyAverage,
    activeMonthAverage,
    peakMonth: peakPoint
      ? {
          monthKey: peakPoint.monthKey,
          fullLabel: peakPoint.fullLabel,
          spend: peakPoint.spend,
          orderCount: peakPoint.orderCount,
        }
      : null,
    momDeltaPercent,
    rangeLabel,
  };
}
