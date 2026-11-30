/**
 * 'Restock Prediction' widget for Kora's Admin Workspace.
 * Uses historical sales velocity, live checkout momentum, supplier lead times,
 * and configurable safety buffers to estimate stockout dates and suggest
 * actionable reorder dates & replenishment quantities to administrators.
 */

import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  PackagePlus,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type {
  RestockForecastItem,
  RestockForecastResult,
  RestockUrgency,
} from '../lib/restockPrediction.ts';
import { SafeImage } from './SafeImage.tsx';

interface RestockPredictionWidgetProps {
  forecast: RestockForecastResult;
  safetyBufferDays: number;
  loadingBuffer?: boolean;
  restockingProductId: string | null;
  onChangeSafetyBuffer: (days: number) => void;
  onScheduleRestock: (item: RestockForecastItem) => void;
}

type FilterKey = 'all' | RestockUrgency;

const BUFFER_OPTIONS = [3, 5, 7, 10] as const;

export function RestockPredictionWidget({
  forecast,
  safetyBufferDays,
  loadingBuffer = false,
  restockingProductId,
  onChangeSafetyBuffer,
  onScheduleRestock,
}: RestockPredictionWidgetProps) {
  const [filter, setFilter] = useState<FilterKey>('all');

  const filteredItems = useMemo(() => {
    if (filter === 'all') return forecast.items;
    return forecast.items.filter((item) => item.urgency === filter);
  }, [forecast.items, filter]);

  const filterTabs: Array<{ id: FilterKey; label: string; count: number }> = [
    { id: 'all', label: 'All SKUs', count: forecast.summary.totalTracked },
    { id: 'critical', label: 'Reorder now', count: forecast.summary.criticalCount },
    { id: 'soon', label: 'Within 7 days', count: forecast.summary.soonCount },
    { id: 'healthy', label: 'Healthy', count: forecast.summary.healthyCount },
  ];

  return (
    <section
      aria-labelledby="restock-prediction-heading"
      data-testid="restock-prediction-widget"
      className="p-6 sm:p-8 rounded-[20px] bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/10 dark:border-[#F5F2EB]/10"
    >
      {/* Header + Safety Buffer Selector */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-6 border-b border-[#1C1B18]/8 dark:border-[#F5F2EB]/10">
        <div>
          <p className="text-xs font-medium text-[#1F4D3A] dark:text-[#7AC4A4] inline-flex items-center gap-1.5">
            <CalendarClock className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Historical sales velocity · Supplier lead-time forecasting</span>
          </p>
          <h2
            id="restock-prediction-heading"
            className="mt-1 font-editorial text-2xl sm:text-3xl text-[#1C1B18] dark:text-[#F5F2EB]"
          >
            Restock Prediction
          </h2>
          <p className="mt-1 text-sm text-[#6B675F] dark:text-[#A7A094]">
            Estimates when active listings will run out of stock and calculates exact reorder dates factoring in studio lead times.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <label
            htmlFor="restock-safety-buffer"
            className="text-xs font-medium text-[#6B675F] dark:text-[#A7A094]"
          >
            Safety buffer
          </label>
          <select
            id="restock-safety-buffer"
            data-testid="restock-safety-buffer-select"
            value={safetyBufferDays}
            disabled={loadingBuffer}
            onChange={(e) => onChangeSafetyBuffer(Number(e.target.value))}
            className="px-3 py-1.5 rounded-xl text-xs font-medium tabular-nums bg-[#FAF7F2] dark:bg-[#14120F] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15 text-[#1C1B18] dark:text-[#F5F2EB] cursor-pointer"
          >
            {BUFFER_OPTIONS.map((days) => (
              <option key={days} value={days}>
                {days} days
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Compact Forecast KPI Strip */}
      <div className="mt-6 grid grid-cols-1 sm:grid-cols-3 gap-4 tabular-nums">
        <div
          data-testid="restock-kpi-critical"
          className="p-4 rounded-2xl bg-[#FAF7F2] dark:bg-[#24201A] border border-[#1C1B18]/8 dark:border-[#F5F2EB]/10"
        >
          <p className="text-xs text-[#6B675F] dark:text-[#A7A094]">Reorder now</p>
          <p className="mt-1 font-editorial text-2xl text-[#B83B24] dark:text-[#F59D8C]">
            {forecast.summary.criticalCount}{' '}
            <span className="font-sans text-xs font-normal text-[#6B675F] dark:text-[#A7A094]">
              {forecast.summary.criticalCount === 1 ? 'item' : 'items'}
            </span>
          </p>
          <p className="mt-0.5 text-[11px] text-[#6B675F] dark:text-[#A7A094] truncate">
            {forecast.summary.nextStockoutTitle
              ? `Soonest: ${forecast.summary.nextStockoutTitle} (${forecast.summary.nextStockoutDays}d left)`
              : 'All inventory healthy'}
          </p>
        </div>

        <div
          data-testid="restock-kpi-soon"
          className="p-4 rounded-2xl bg-[#FAF7F2] dark:bg-[#24201A] border border-[#1C1B18]/8 dark:border-[#F5F2EB]/10"
        >
          <p className="text-xs text-[#6B675F] dark:text-[#A7A094]">Due within 7 days</p>
          <p className="mt-1 font-editorial text-2xl text-[#8A5300] dark:text-[#F2A93B]">
            {forecast.summary.soonCount}{' '}
            <span className="font-sans text-xs font-normal text-[#6B675F] dark:text-[#A7A094]">
              {forecast.summary.soonCount === 1 ? 'item' : 'items'}
            </span>
          </p>
          <p className="mt-0.5 text-[11px] text-[#6B675F] dark:text-[#A7A094]">
            Includes {forecast.summary.safetyBufferDays}-day reorder safety cushion
          </p>
        </div>

        <div
          data-testid="restock-kpi-units"
          className="p-4 rounded-2xl bg-[#FAF7F2] dark:bg-[#24201A] border border-[#1C1B18]/8 dark:border-[#F5F2EB]/10"
        >
          <p className="text-xs text-[#6B675F] dark:text-[#A7A094]">Suggested replenishment</p>
          <p className="mt-1 font-editorial text-2xl text-[#1F4D3A] dark:text-[#7AC4A4]">
            {forecast.summary.totalRecommendedUnits}{' '}
            <span className="font-sans text-xs font-normal text-[#6B675F] dark:text-[#A7A094]">
              units
            </span>
          </p>
          <p className="mt-0.5 text-[11px] text-[#6B675F] dark:text-[#A7A094]">
            Covers 30 days demand across urgent & upcoming SKUs
          </p>
        </div>
      </div>

      {/* Urgency Filter Tabs */}
      <div
        role="tablist"
        aria-label="Filter restock predictions by urgency"
        className="mt-6 flex flex-wrap items-center gap-1.5"
      >
        {filterTabs.map((tab) => {
          const active = filter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`restock-filter-${tab.id}`}
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-colors tabular-nums cursor-pointer ${
                active
                  ? 'bg-[#1F4D3A] text-[#FAF7F2]'
                  : 'bg-[#FAF7F2] dark:bg-[#24201A] text-[#6B675F] dark:text-[#A7A094] hover:text-[#1C1B18] dark:hover:text-[#F5F2EB]'
              }`}
            >
              {tab.label} ({tab.count})
            </button>
          );
        })}
      </div>

      {/* Forecast Table */}
      {filteredItems.length === 0 ? (
        <div className="mt-5 p-6 rounded-2xl bg-[#FAF7F2] dark:bg-[#24201A] text-center text-xs text-[#6B675F] dark:text-[#A7A094]">
          No items currently fall in this urgency tier.
        </div>
      ) : (
        <div className="mt-5 overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#1C1B18]/10 dark:border-[#F5F2EB]/10 text-[#6B675F] dark:text-[#A7A094]">
                <th className="py-3 pr-4 font-medium">Product & Studio</th>
                <th className="py-3 px-3 font-medium">On Hand</th>
                <th className="py-3 px-3 font-medium">Sales Velocity</th>
                <th className="py-3 px-3 font-medium">Est. Stockout</th>
                <th className="py-3 px-3 font-medium">Suggested Reorder</th>
                <th className="py-3 pl-3 font-medium text-right">Replenish</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1C1B18]/8 dark:divide-[#F5F2EB]/8 tabular-nums">
              {filteredItems.map((item) => {
                const runwayRatio = Math.min(100, Math.round((item.daysUntilStockout / 45) * 100));
                const isRestocking = restockingProductId === item.productId;

                return (
                  <tr
                    key={item.productId}
                    data-testid={`restock-row-${item.productId}`}
                    className="align-middle"
                  >
                    {/* Product & Studio */}
                    <td className="py-4 pr-4">
                      <div className="flex items-center gap-3 min-w-[220px]">
                        <div className="w-12 aspect-[4/3] rounded-lg overflow-hidden bg-[#EFE9DD] dark:bg-[#14120F] shrink-0">
                          <SafeImage
                            src={item.image}
                            alt={item.title}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="min-w-0">
                          <p className="font-semibold text-[#1C1B18] dark:text-[#F5F2EB] truncate max-w-[240px]">
                            {item.title}
                          </p>
                          <p className="mt-0.5 text-[11px] text-[#6B675F] dark:text-[#A7A094] truncate max-w-[240px]">
                            {item.sellerName} · {item.leadTimeDays}d lead time
                          </p>
                          {item.variantCount > 1 && (
                            <p className="mt-0.5 text-[11px] text-[#6B675F] dark:text-[#A7A094]">
                              Lowest variant: {item.lowestVariantLabel} ({item.lowestVariantStock} left)
                            </p>
                          )}
                        </div>
                      </div>
                    </td>

                    {/* On Hand + Runway Bar */}
                    <td className="py-4 px-3 whitespace-nowrap">
                      <p className="font-semibold text-[#1C1B18] dark:text-[#F5F2EB]">
                        {item.totalStock} units
                      </p>
                      <div
                        aria-hidden="true"
                        className="mt-1.5 h-1.5 w-20 rounded-full bg-[#1C1B18]/10 dark:bg-[#F5F2EB]/12 overflow-hidden"
                      >
                        <div
                          style={{ width: `${Math.max(8, runwayRatio)}%` }}
                          className={`h-full rounded-full ${
                            item.urgency === 'critical'
                              ? 'bg-[#B83B24] dark:bg-[#F59D8C]'
                              : item.urgency === 'soon'
                              ? 'bg-[#F2A93B]'
                              : 'bg-[#1F4D3A] dark:bg-[#7AC4A4]'
                          }`}
                        />
                      </div>
                    </td>

                    {/* Historical Sales Velocity */}
                    <td className="py-4 px-3 whitespace-nowrap">
                      <p className="font-semibold text-[#1C1B18] dark:text-[#F5F2EB] inline-flex items-center gap-1">
                        <span>{item.dailyVelocity.toFixed(1)} / day</span>
                        {item.velocityTrend === 'accelerating' ? (
                          <TrendingUp
                            className="w-3.5 h-3.5 text-[#1F4D3A] dark:text-[#7AC4A4]"
                            aria-label="Accelerating demand"
                          />
                        ) : item.velocityTrend === 'cooling' ? (
                          <TrendingDown
                            className="w-3.5 h-3.5 text-[#6B675F] dark:text-[#A7A094]"
                            aria-label="Cooling demand"
                          />
                        ) : null}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#6B675F] dark:text-[#A7A094]">
                        {item.soldLast30d} sold (30d)
                      </p>
                    </td>

                    {/* Estimated Stockout */}
                    <td className="py-4 px-3 whitespace-nowrap">
                      <p
                        className={`font-semibold ${
                          item.daysUntilStockout <= item.leadTimeDays
                            ? 'text-[#B83B24] dark:text-[#F59D8C]'
                            : 'text-[#1C1B18] dark:text-[#F5F2EB]'
                        }`}
                      >
                        {item.daysUntilStockout <= 0
                          ? 'Out of stock'
                          : `In ${item.daysUntilStockout} days`}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#6B675F] dark:text-[#A7A094]">
                        {item.estimatedStockoutLabel}
                      </p>
                    </td>

                    {/* Suggested Reorder Date */}
                    <td className="py-4 px-3 whitespace-nowrap">
                      <p
                        data-testid={`restock-date-${item.productId}`}
                        className={`font-semibold inline-flex items-center gap-1 ${
                          item.urgency === 'critical'
                            ? 'text-[#B83B24] dark:text-[#F59D8C]'
                            : item.urgency === 'soon'
                            ? 'text-[#8A5300] dark:text-[#F2A93B]'
                            : 'text-[#1F4D3A] dark:text-[#7AC4A4]'
                        }`}
                      >
                        {item.urgency === 'critical' ? (
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        ) : item.urgency === 'healthy' ? (
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        ) : (
                          <CalendarClock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        )}
                        <span>{item.suggestedReorderLabel}</span>
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#6B675F] dark:text-[#A7A094]">
                        {item.urgency === 'critical'
                          ? 'Below lead-time threshold'
                          : item.urgency === 'soon'
                          ? `Reorder in ${item.daysUntilReorder}d`
                          : `${item.daysUntilReorder}d buffer remaining`}
                      </p>
                    </td>

                    {/* Action */}
                    <td className="py-4 pl-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        disabled={isRestocking}
                        data-testid={`restock-action-${item.productId}`}
                        onClick={() => onScheduleRestock(item)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                          item.urgency === 'critical'
                            ? 'bg-[#1F4D3A] hover:bg-[#173C2D] text-[#FAF7F2]'
                            : 'bg-[#FAF7F2] dark:bg-[#24201A] border border-[#1C1B18]/15 dark:border-[#F5F2EB]/15 hover:border-[#1F4D3A] text-[#1C1B18] dark:text-[#F5F2EB]'
                        }`}
                      >
                        <PackagePlus className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>
                          {isRestocking ? 'Restocking…' : `Restock +${item.suggestedReorderQty}`}
                        </span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
