/**
 * Smart Arrival Estimation card for Kora's Cart & Checkout Drawer.
 * Replaces static single-date delivery promises with probability-calibrated
 * delivery windows backed by historical seller & corridor fulfillment records.
 */

import { useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { CalendarClock, ChevronDown, ChevronUp, Info, MapPin, Truck } from 'lucide-react';
import type { ArrivalWindowOption, SmartArrivalEstimate } from '../lib/arrivalEstimation.ts';

interface SmartArrivalCardProps {
  estimate: SmartArrivalEstimate;
  variant?: 'compact' | 'detailed';
  syncing?: boolean;
  onInspectInCheckout?: () => void;
}

function getConfidenceTone(confidence: number): {
  text: string;
  bar: string;
} {
  if (confidence >= 86) {
    return {
      text: 'text-[#1F4D3A] dark:text-[#7AC4A4]',
      bar: 'bg-[#1F4D3A] dark:bg-[#7AC4A4]',
    };
  }
  if (confidence >= 74) {
    return {
      text: 'text-[#8A5300] dark:text-[#F2A93B]',
      bar: 'bg-[#F2A93B]',
    };
  }
  return {
    text: 'text-[#B83B24] dark:text-[#F59D8C]',
    bar: 'bg-[#E8715A]',
  };
}

export function SmartArrivalCard({
  estimate,
  variant = 'detailed',
  syncing = false,
  onInspectInCheckout,
}: SmartArrivalCardProps) {
  const prefersReduced = useReducedMotion();
  const [selectedWindowId, setSelectedWindowId] = useState<ArrivalWindowOption['id']>('recommended');
  const [showFactors, setShowFactors] = useState(true);

  const primary = estimate.recommendedWindow;
  const primaryTone = getConfidenceTone(primary.confidence);
  const activeWindow =
    estimate.windows.find((w) => w.id === selectedWindowId) ?? primary;

  if (variant === 'compact') {
    return (
      <div
        data-testid="smart-arrival-compact"
        className="p-3.5 rounded-2xl bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/10 dark:border-[#F5F2EB]/10 space-y-2"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <CalendarClock
              className="w-4 h-4 text-[#1F4D3A] dark:text-[#7AC4A4] shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#1C1B18] dark:text-[#F5F2EB]">
                Smart Arrival Window: {primary.dateRangeLabel}
              </p>
              <p className="text-[11px] text-[#6B675F] dark:text-[#A7A094] tabular-nums mt-0.5">
                {estimate.sampleSize} historical shipments · {estimate.sellerDispatchSummary}
              </p>
            </div>
          </div>

          <span
            className={`text-xs font-semibold tabular-nums whitespace-nowrap shrink-0 ${primaryTone.text}`}
          >
            {primary.confidence}% conf.
          </span>
        </div>

        {onInspectInCheckout && (
          <button
            type="button"
            onClick={onInspectInCheckout}
            className="text-[11px] font-medium text-[#1F4D3A] dark:text-[#7AC4A4] hover:underline cursor-pointer"
          >
            Enter PIN at checkout to refine delivery confidence →
          </button>
        )}
      </div>
    );
  }

  return (
    <section
      aria-label="Smart Arrival Estimation"
      data-testid="smart-arrival-card"
      className="p-4 rounded-2xl bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/12 space-y-3.5"
    >
      {/* Header & Primary Confidence */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#1F4D3A] dark:text-[#7AC4A4] inline-flex items-center gap-1.5">
            <Truck className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Smart Arrival Estimation</span>
          </p>
          <h4
            data-testid="smart-arrival-primary-window"
            className="mt-1 font-editorial text-lg text-[#1C1B18] dark:text-[#F5F2EB] leading-snug"
          >
            {primary.dateRangeLabel}{' '}
            <span className="text-xs font-sans font-normal text-[#6B675F] dark:text-[#A7A094] tabular-nums">
              ({primary.daysRangeLabel})
            </span>
          </h4>
        </div>

        <div className="text-right shrink-0 tabular-nums">
          <p
            data-testid="smart-arrival-confidence-score"
            className={`text-lg font-semibold leading-none ${primaryTone.text}`}
          >
            {primary.confidence}%
          </p>
          <p className="mt-1 text-[11px] text-[#6B675F] dark:text-[#A7A094]">
            {estimate.confidenceGrade}
          </p>
        </div>
      </div>

      {/* Corridor & Historical Sample Provenance */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#1C1B18]/8 dark:border-[#F5F2EB]/10 text-[11px] text-[#6B675F] dark:text-[#A7A094] tabular-nums">
        <span
          data-testid="smart-arrival-destination"
          className="inline-flex items-center gap-1 font-medium text-[#1C1B18] dark:text-[#F5F2EB]"
        >
          <MapPin className="w-3 h-3 text-[#1F4D3A] dark:text-[#7AC4A4] shrink-0" aria-hidden="true" />
          <span>{estimate.destinationLabel}</span>
        </span>
        <span>
          {syncing ? 'Updating corridor…' : `${estimate.sampleSize} past shipments`}
        </span>
      </div>

      {/* Calibrated Delivery Windows Distribution */}
      <div className="space-y-2" role="radiogroup" aria-label="Estimated delivery windows">
        {estimate.windows.map((win) => {
          const isSelected = activeWindow.id === win.id;
          const isRecommended = win.id === 'recommended';
          const tone = getConfidenceTone(win.confidence);

          return (
            <button
              key={win.id}
              type="button"
              role="radio"
              aria-checked={isSelected}
              data-testid={`arrival-window-${win.id}`}
              onClick={() => setSelectedWindowId(win.id)}
              className={`w-full text-left p-2.5 rounded-xl border transition-colors cursor-pointer ${
                isSelected
                  ? 'bg-[#FAF7F2] dark:bg-[#24201A] border-[#1F4D3A]/45 dark:border-[#7AC4A4]/50'
                  : 'bg-transparent border-[#1C1B18]/8 dark:border-[#F5F2EB]/10 hover:border-[#1C1B18]/20 dark:hover:border-[#F5F2EB]/20'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                <div className="min-w-0">
                  <span className="font-medium text-[#1C1B18] dark:text-[#F5F2EB]">
                    {win.dateRangeLabel}
                  </span>
                  <span className="ml-1.5 text-[11px] text-[#6B675F] dark:text-[#A7A094]">
                    · {win.title}
                    {isRecommended ? ' (Suggested)' : ''}
                  </span>
                </div>
                <span className={`font-semibold shrink-0 ${tone.text}`}>
                  {win.confidence}%
                </span>
              </div>

              <div
                aria-hidden="true"
                className="mt-1.5 h-1.5 w-full rounded-full bg-[#1C1B18]/8 dark:bg-[#F5F2EB]/10 overflow-hidden"
              >
                <motion.div
                  initial={prefersReduced ? false : { width: 0 }}
                  animate={{ width: `${win.confidence}%` }}
                  transition={{ duration: prefersReduced ? 0 : 0.35, ease: 'easeOut' }}
                  className={`h-full rounded-full ${tone.bar}`}
                />
              </div>
            </button>
          );
        })}
      </div>

      {/* Selected Window Explanation */}
      <p className="text-[11px] leading-relaxed text-[#6B675F] dark:text-[#A7A094]">
        <strong className="text-[#1C1B18] dark:text-[#F5F2EB]">{activeWindow.title}:</strong>{' '}
        {activeWindow.note}
      </p>

      {estimate.multiSellerNote && (
        <p className="p-2.5 rounded-xl bg-[#F2A93B]/12 text-[11px] leading-relaxed text-[#7A4B00] dark:text-[#F2C374]">
          {estimate.multiSellerNote}
        </p>
      )}

      {/* Historical Evidence Factors */}
      <div className="pt-2 border-t border-[#1C1B18]/8 dark:border-[#F5F2EB]/10">
        <button
          type="button"
          onClick={() => setShowFactors((v) => !v)}
          aria-expanded={showFactors}
          className="w-full flex items-center justify-between text-[11px] font-medium text-[#6B675F] dark:text-[#A7A094] hover:text-[#1C1B18] dark:hover:text-[#F5F2EB] cursor-pointer"
        >
          <span className="inline-flex items-center gap-1">
            <Info className="w-3 h-3" aria-hidden="true" />
            <span>Why this confidence ({estimate.sellerDispatchSummary})</span>
          </span>
          {showFactors ? (
            <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
          )}
        </button>

        {showFactors && (
          <ul
            data-testid="smart-arrival-factors"
            className="mt-2 space-y-1 text-[11px] leading-relaxed text-[#6B675F] dark:text-[#A7A094]"
          >
            {estimate.factors.map((factor, idx) => (
              <li key={idx} className="flex items-start gap-1.5">
                <span aria-hidden="true" className="text-[#1F4D3A] dark:text-[#7AC4A4] mt-0.5">
                  ·
                </span>
                <span>{factor}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
