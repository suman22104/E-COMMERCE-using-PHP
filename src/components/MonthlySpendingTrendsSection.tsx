/**
 * Monthly Spending Trends visualization powered by Recharts for Orders & Privacy.
 * Displays trailing 12-month (or 6-month) net spending, verified coupon savings,
 * and monthly average reference benchmark in Kora's calm editorial aesthetic.
 */

import { useMemo, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import { BarChart3, TrendingDown, TrendingUp } from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatINR } from '../lib/api.ts';
import {
  buildMonthlySpendingSeries,
  formatCompactInr,
  type MonthlySpendPoint,
} from '../lib/spendingTrends.ts';
import type { OrderRecord } from '../types/commerce.ts';

interface MonthlySpendingTrendsSectionProps {
  orders: OrderRecord[];
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: MonthlySpendPoint }>;
}

function SpendingTooltip({ active, payload }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0].payload;

  return (
    <div className="p-3.5 rounded-2xl bg-[#FFFFFF] dark:bg-[#24201A] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15 shadow-[0_12px_30px_-14px_rgba(20,18,15,0.28)] text-xs space-y-1.5 min-w-[190px] tabular-nums">
      <div className="flex items-center justify-between gap-3">
        <p className="font-semibold text-[#1C1B18] dark:text-[#F5F2EB]">{point.fullLabel}</p>
        <span className="text-[10px] text-[#6B675F] dark:text-[#A7A094]">
          {point.orderCount === 0
            ? 'No orders'
            : `${point.orderCount} ${point.orderCount === 1 ? 'order' : 'orders'}`}
        </span>
      </div>

      <div className="pt-1.5 border-t border-[#1C1B18]/8 dark:border-[#F5F2EB]/10 space-y-1">
        <div className="flex items-center justify-between gap-4">
          <span className="text-[#6B675F] dark:text-[#A7A094]">Net spend</span>
          <span className="font-semibold text-[#1F4D3A] dark:text-[#7AC4A4]">
            {formatINR(point.spend)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-[#6B675F] dark:text-[#A7A094]">Verified savings</span>
          <span className="font-medium text-[#8A5300] dark:text-[#F2A93B]">
            {formatINR(point.savings)}
          </span>
        </div>
        {point.orderCount > 0 && (
          <div className="flex items-center justify-between gap-4">
            <span className="text-[#6B675F] dark:text-[#A7A094]">Top category</span>
            <span className="text-[#1C1B18] dark:text-[#F5F2EB]">{point.topCategory}</span>
          </div>
        )}
      </div>
    </div>
  );
}

export function MonthlySpendingTrendsSection({ orders }: MonthlySpendingTrendsSectionProps) {
  const prefersReduced = useReducedMotion();
  const [monthsRange, setMonthsRange] = useState<6 | 12>(12);
  const [chartType, setChartType] = useState<'area' | 'bar'>('area');

  const summary = useMemo(
    () =>
      buildMonthlySpendingSeries(orders, {
        months: monthsRange,
        includeArchivedBaseline: true,
      }),
    [orders, monthsRange]
  );

  const momPositive = summary.momDeltaPercent !== null && summary.momDeltaPercent > 0;
  const momNegative = summary.momDeltaPercent !== null && summary.momDeltaPercent < 0;

  return (
    <section
      aria-labelledby="monthly-spending-heading"
      data-testid="monthly-spending-trends-section"
      className="p-6 sm:p-8 rounded-[20px] bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/10 dark:border-[#F5F2EB]/10"
    >
      {/* Header + Controls */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-6 border-b border-[#1C1B18]/8 dark:border-[#F5F2EB]/10">
        <div>
          <p className="text-xs font-medium text-[#1F4D3A] dark:text-[#7AC4A4] inline-flex items-center gap-1.5">
            <BarChart3 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>
              Annual spending ledger <span aria-hidden="true">·</span> {summary.rangeLabel}
            </span>
          </p>
          <h2
            id="monthly-spending-heading"
            className="mt-1 font-editorial text-2xl sm:text-3xl text-[#1C1B18] dark:text-[#F5F2EB]"
          >
            Monthly Spending Trends
          </h2>
          <p className="mt-1.5 text-sm text-[#6B675F] dark:text-[#A7A094]">
            A calm view of your net spending and verified coupon savings over the past year, updated live with each order.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Spending timeframe"
            className="inline-flex items-center p-1 rounded-xl bg-[#FAF7F2] dark:bg-[#24201A] border border-[#1C1B18]/8 dark:border-[#F5F2EB]/10"
          >
            {([12, 6] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={monthsRange === m}
                data-testid={`spending-range-${m}m`}
                onClick={() => setMonthsRange(m)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer tabular-nums ${
                  monthsRange === m
                    ? 'bg-[#1F4D3A] text-[#FAF7F2]'
                    : 'text-[#6B675F] dark:text-[#A7A094] hover:text-[#1C1B18] dark:hover:text-[#F5F2EB]'
                }`}
              >
                {m} months
              </button>
            ))}
          </div>

          <div
            role="group"
            aria-label="Chart visualization style"
            className="inline-flex items-center p-1 rounded-xl bg-[#FAF7F2] dark:bg-[#24201A] border border-[#1C1B18]/8 dark:border-[#F5F2EB]/10"
          >
            {(
              [
                { id: 'area', label: 'Trend line' },
                { id: 'bar', label: 'Monthly bars' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={chartType === opt.id}
                data-testid={`spending-chart-${opt.id}`}
                onClick={() => setChartType(opt.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  chartType === opt.id
                    ? 'bg-[#1C1B18] dark:bg-[#F5F2EB] text-[#FAF7F2] dark:text-[#14120F]'
                    : 'text-[#6B675F] dark:text-[#A7A094] hover:text-[#1C1B18] dark:hover:text-[#F5F2EB]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Quiet Editorial Summary KPI Strip */}
      <dl className="mt-6 grid grid-cols-2 lg:grid-cols-4 gap-5 pb-6 border-b border-[#1C1B18]/8 dark:border-[#F5F2EB]/10 tabular-nums">
        <div>
          <dt className="text-xs text-[#6B675F] dark:text-[#A7A094]">
            {monthsRange}-month net spend
          </dt>
          <dd
            data-testid="spending-total-kpi"
            className="mt-1 font-editorial text-2xl text-[#1C1B18] dark:text-[#F5F2EB]"
          >
            {formatINR(summary.totalSpend)}
          </dd>
          <p className="mt-0.5 text-[11px] text-[#6B675F] dark:text-[#A7A094] inline-flex items-center gap-1">
            {momPositive && <TrendingUp className="w-3 h-3 text-[#8A5300] dark:text-[#F2A93B]" aria-hidden="true" />}
            {momNegative && <TrendingDown className="w-3 h-3 text-[#1F4D3A] dark:text-[#7AC4A4]" aria-hidden="true" />}
            <span>
              {summary.momDeltaPercent !== null
                ? `${summary.momDeltaPercent > 0 ? '+' : ''}${summary.momDeltaPercent}% vs prior month`
                : `${summary.totalOrders} completed orders`}
            </span>
          </p>
        </div>

        <div>
          <dt className="text-xs text-[#6B675F] dark:text-[#A7A094]">Monthly average</dt>
          <dd
            data-testid="spending-average-kpi"
            className="mt-1 font-editorial text-2xl text-[#1C1B18] dark:text-[#F5F2EB]"
          >
            {formatINR(summary.monthlyAverage)}
          </dd>
          <p className="mt-0.5 text-[11px] text-[#6B675F] dark:text-[#A7A094]">
            {formatINR(summary.activeMonthAverage)} per active month
          </p>
        </div>

        <div>
          <dt className="text-xs text-[#6B675F] dark:text-[#A7A094]">Highest spend month</dt>
          <dd className="mt-1 font-editorial text-2xl text-[#1C1B18] dark:text-[#F5F2EB]">
            {summary.peakMonth ? formatINR(summary.peakMonth.spend) : '₹0'}
          </dd>
          <p className="mt-0.5 text-[11px] text-[#6B675F] dark:text-[#A7A094]">
            {summary.peakMonth
              ? `${summary.peakMonth.fullLabel} (${summary.peakMonth.orderCount} ${
                  summary.peakMonth.orderCount === 1 ? 'order' : 'orders'
                })`
              : 'No orders recorded'}
          </p>
        </div>

        <div>
          <dt className="text-xs text-[#6B675F] dark:text-[#A7A094]">Verified coupon savings</dt>
          <dd
            data-testid="spending-savings-kpi"
            className="mt-1 font-editorial text-2xl text-[#1F4D3A] dark:text-[#7AC4A4]"
          >
            {formatINR(summary.totalSavings)}
          </dd>
          <p className="mt-0.5 text-[11px] text-[#6B675F] dark:text-[#A7A094]">
            Across {summary.totalOrders} verified orders
          </p>
        </div>
      </dl>

      {/* Recharts Visualization Canvas */}
      <div
        data-testid="monthly-spending-chart-container"
        className="mt-6 h-[300px] w-full"
        role="img"
        aria-label={`Monthly spending chart from ${summary.rangeLabel} totaling ${formatINR(summary.totalSpend)}`}
      >
        <ResponsiveContainer width="100%" height={300}>
          {chartType === 'area' ? (
            <AreaChart
              data={summary.points}
              margin={{ top: 14, right: 16, left: 4, bottom: 4 }}
            >
              <defs>
                <linearGradient id="koraSpendFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#1F4D3A" stopOpacity={0.22} />
                  <stop offset="95%" stopColor="#1F4D3A" stopOpacity={0.01} />
                </linearGradient>
              </defs>
              <CartesianGrid
                strokeDasharray="3 4"
                vertical={false}
                stroke="currentColor"
                strokeOpacity={0.12}
              />
              <XAxis
                dataKey="shortLabel"
                axisLine={false}
                tickLine={false}
                tick={{ fontSize: 11, fill: '#6B675F' }}
                dy={8}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                tickFormatter={formatCompactInr}
                tick={{ fontSize: 11, fill: '#6B675F' }}
                width={52}
              />
              <Tooltip content={<SpendingTooltip />} />
              {summary.monthlyAverage > 0 && (
                <ReferenceLine
                  y={summary.monthlyAverage}
                  stroke="#6B675F"
                  strokeDasharray="4 4"
                  strokeOpacity={0.55}
                />
              )}
              <Area
                type="monotone"
                dataKey="spend"
                name="Net spend"
                stroke="#1F4D3A"
                strokeWidth={2.5}
                fill="url(#koraSpendFill)"
                dot={{ r: 3.5, fill: '#1F4D3A', stroke: '#FAF7F2', strokeWidth: 1.5 }}
                activeDot={{ r: 5.5, fill: '#1F4D3A', stroke: '#FAF7F2', strokeWidth: 2 }}
                isAnimationActive={!prefersReduced}
                animationDuration={420}
              />
              <Area
                type="monotone"
                dataKey="savings"
                name="Verified savings"
                stroke="#F2A93B"
                strokeWidth={2}
                strokeDasharray="4 3"
                fill="none"
                dot={false}
                activeDot={{ r: 4, fill: '#F2A93B', stroke: '#1C1B18', strokeWidth: 1.5 }}
                isAnimationActive={!prefersReduced}
                animationDuration={420}
              />
            </AreaChart>
          ) : (
            <BarChart
              data={summary.points}
              margin={{ top: 14, right: 16, left: 4, bottom: 4 }}
              barGap={4}
            >
              <CartesianGrid
                strokeDasharray="3 4"
                vertical={false}
                stroke="currentColor"
                strokeOpacity={0.12}
              />
              <XAxis
                dataKey="shortLabel"
                axisLine={false}
                tickLine={false}
                tick={{ fontSize: 11, fill: '#6B675F' }}
                dy={8}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                tickFormatter={formatCompactInr}
                tick={{ fontSize: 11, fill: '#6B675F' }}
                width={52}
              />
              <Tooltip
                content={<SpendingTooltip />}
                cursor={{ fill: 'rgba(31, 77, 58, 0.06)' }}
              />
              {summary.monthlyAverage > 0 && (
                <ReferenceLine
                  y={summary.monthlyAverage}
                  stroke="#6B675F"
                  strokeDasharray="4 4"
                  strokeOpacity={0.55}
                />
              )}
              <Bar
                dataKey="spend"
                name="Net spend"
                fill="#1F4D3A"
                radius={[6, 6, 0, 0]}
                maxBarSize={32}
                isAnimationActive={!prefersReduced}
                animationDuration={420}
              />
              <Bar
                dataKey="savings"
                name="Verified savings"
                fill="#F2A93B"
                radius={[6, 6, 0, 0]}
                maxBarSize={14}
                isAnimationActive={!prefersReduced}
                animationDuration={420}
              />
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>

      {/* Legend & Local Privacy Note */}
      <div className="mt-5 pt-4 border-t border-[#1C1B18]/8 dark:border-[#F5F2EB]/10 flex flex-wrap items-center justify-between gap-3 text-xs text-[#6B675F] dark:text-[#A7A094]">
        <div className="flex flex-wrap items-center gap-5">
          <span className="inline-flex items-center gap-2">
            <span className="w-3 h-0.5 rounded-full bg-[#1F4D3A] dark:bg-[#7AC4A4]" aria-hidden="true" />
            <span>Net monthly spend</span>
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="w-3 h-0.5 rounded-full bg-[#F2A93B]" aria-hidden="true" />
            <span>Verified savings</span>
          </span>
          <span className="inline-flex items-center gap-2 tabular-nums">
            <span
              className="w-3 border-t border-dashed border-[#6B675F]"
              aria-hidden="true"
            />
            <span>Avg {formatINR(summary.monthlyAverage)} / mo</span>
          </span>
        </div>

        <p className="text-[11px]">
          Computed from your Kora order ledger — never shared with ad networks.
        </p>
      </div>
    </section>
  );
}
