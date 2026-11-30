/**
 * 'How did it fit?' Post-Purchase Fit Survey section for Orders & Privacy.
 * Surfaces delivered apparel purchases, captures structured fit feedback (5-point
 * fit spectrum + optional fit-area tags + notes), persists via REST, and immediately
 * recalibrates Kora's Smart Size & Fit prediction engine & AI fit profile.
 */

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  ArrowRight,
  CheckCircle2,
  Pencil,
  Ruler,
  Sparkles,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import {
  analyzeSmartSizeFit,
  extractApparelPurchaseSignals,
  FIT_AREA_TAGS,
  FIT_SURVEY_OPTIONS,
  getEligibleFitSurveyItems,
  getFitVerdictLabel,
  type EligibleFitSurveyItem,
  type SmartSizeFitResult,
} from '../lib/smartSizeFit.ts';
import type {
  FitAreaTag,
  FitSurveyVerdict,
  OrderRecord,
  UserProfile,
} from '../types/commerce.ts';
import { SafeImage } from './SafeImage.tsx';
import { useToast } from './ToastProvider.tsx';

interface PostPurchaseFitSurveySectionProps {
  orders: OrderRecord[];
  aiProfile: UserProfile['aiProfile'] | null;
  onOrderUpdated: (updated: OrderRecord) => void;
  onAiProfileUpdated?: (updated: UserProfile['aiProfile']) => void;
  onOpenProduct?: (productId: string) => void;
}

interface FitSurveyItemRowProps {
  item: EligibleFitSurveyItem;
  allOrders: OrderRecord[];
  aiProfile: UserProfile['aiProfile'] | null;
  onOrderUpdated: (updated: OrderRecord) => void;
  onAiProfileUpdated?: (updated: UserProfile['aiProfile']) => void;
  onOpenProduct?: (productId: string) => void;
}

function FitSurveyItemRow({
  item,
  allOrders,
  aiProfile,
  onOrderUpdated,
  onAiProfileUpdated,
  onOpenProduct,
}: FitSurveyItemRowProps) {
  const prefersReduced = useReducedMotion();
  const { notify } = useToast();

  const existing = item.existingFeedback;
  const [editing, setEditing] = useState(!existing);
  const [verdict, setVerdict] = useState<FitSurveyVerdict | null>(existing?.verdict ?? null);
  const [fitAreas, setFitAreas] = useState<FitAreaTag[]>(existing?.fitAreas ?? []);
  const [notes, setNotes] = useState<string>(existing?.notes ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [calibratedPreview, setCalibratedPreview] = useState<SmartSizeFitResult | null>(null);

  useEffect(() => {
    setVerdict(existing?.verdict ?? null);
    setFitAreas(existing?.fitAreas ?? []);
    setNotes(existing?.notes ?? '');
    setEditing(!existing);
    setError(null);
  }, [
    item.key,
    existing?.verdict,
    existing?.notes,
    existing?.submittedAt,
  ]);

  // Compute live prediction reflecting current orders + profile so submitted cards always show engine state
  const liveEngineState = useMemo(() => {
    if (calibratedPreview) return calibratedPreview;
    const signals = extractApparelPurchaseSignals(allOrders, aiProfile?.pastSizes ?? []);
    return analyzeSmartSizeFit({
      heightCm: aiProfile?.heightCm ?? 175,
      weightKg: aiProfile?.weightKg ?? 72,
      fitPreference: aiProfile?.fitPreference ?? 'regular',
      availableSizes: ['S', 'M', 'L', 'XL'],
      purchaseSignals: signals,
      usePurchaseHistory: true,
    });
  }, [calibratedPreview, allOrders, aiProfile]);

  const toggleArea = (area: FitAreaTag) => {
    setFitAreas((prev) =>
      prev.includes(area) ? prev.filter((a) => a !== area) : [...prev, area]
    );
  };

  const selectedOption = verdict
    ? FIT_SURVEY_OPTIONS.find((opt) => opt.verdict === verdict)
    : null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!verdict) {
      setError('Select how this item fit before saving.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const resp = await apiFetch<{
        order: OrderRecord;
        aiProfile: UserProfile['aiProfile'] | null;
        calibratedPrediction: SmartSizeFitResult;
      }>(`/api/orders/${item.orderId}/fit-feedback`, {
        method: 'POST',
        body: JSON.stringify({
          productId: item.productId,
          variantLabel: item.variantLabel,
          verdict,
          fitAreas: fitAreas.length > 0 ? fitAreas : undefined,
          notes: notes.trim() || undefined,
        }),
      });

      setCalibratedPreview(resp.calibratedPrediction);
      onOrderUpdated(resp.order);
      if (resp.aiProfile) {
        onAiProfileUpdated?.(resp.aiProfile);
      }
      setEditing(false);

      notify({
        id: `fit-survey-${item.orderId}-${item.productId}`,
        variant: 'info',
        title: `Smart Size & Fit calibrated — now recommends Size ${resp.calibratedPrediction.recommendedSize}`,
        description: `Recorded "${getFitVerdictLabel(verdict)}" for ${item.productTitle} (Size ${item.variantLabel}).`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save fit feedback.';
      setError(msg);
      notify({
        variant: 'error',
        title: 'Could not save fit feedback',
        description: msg,
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <motion.div
      layout
      initial={prefersReduced ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      data-testid={`fit-survey-item-${item.orderId}-${item.productId}`}
      className="p-5 rounded-2xl bg-[#FAF7F2] dark:bg-[#24201A] border border-[#1C1B18]/10 dark:border-[#F5F2EB]/12"
    >
      {/* Item Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-16 aspect-[4/3] rounded-xl overflow-hidden bg-[#EFE9DD] dark:bg-[#14120F] shrink-0">
            <SafeImage
              src={item.image}
              alt={item.productTitle}
              className="w-full h-full object-cover"
            />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-mono text-[#6B675F] dark:text-[#A7A094] tabular-nums">
              {item.orderId} <span aria-hidden="true">·</span> Purchased Size{' '}
              <strong className="font-semibold text-[#1C1B18] dark:text-[#F5F2EB]">
                {item.variantLabel}
              </strong>
            </p>
            <h3 className="mt-0.5 text-base font-semibold text-[#1C1B18] dark:text-[#F5F2EB] truncate">
              {item.productTitle}
            </h3>
            <p className="mt-0.5 text-xs text-[#6B675F] dark:text-[#A7A094]">
              Delivered · Feedback updates Kora’s Smart Size & Fit engine automatically
            </p>
          </div>
        </div>

        {existing && !editing && (
          <button
            type="button"
            data-testid={`fit-survey-edit-${item.orderId}-${item.productId}`}
            onClick={() => setEditing(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15 text-[#6B675F] dark:text-[#A7A094] hover:text-[#1C1B18] dark:hover:text-[#F5F2EB] transition-colors cursor-pointer"
          >
            <Pencil className="w-3 h-3" aria-hidden="true" />
            <span>Edit response</span>
          </button>
        )}
      </div>

      {/* Submitted State OR Active Survey Form */}
      {existing && !editing ? (
        <div
          data-testid={`fit-survey-submitted-${item.orderId}-${item.productId}`}
          className="mt-4 pt-4 border-t border-[#1C1B18]/8 dark:border-[#F5F2EB]/10 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#1F4D3A] dark:text-[#7AC4A4]">
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                <span>
                  Reported: {getFitVerdictLabel(existing.verdict)} (Size {existing.variantLabel})
                </span>
              </span>
              {existing.fitAreas && existing.fitAreas.length > 0 && (
                <span className="text-[#6B675F] dark:text-[#A7A094]">
                  · Areas: {existing.fitAreas.join(', ')}
                </span>
              )}
            </div>
            <span className="text-[11px] text-[#6B675F] dark:text-[#A7A094] tabular-nums">
              Saved {existing.submittedAt}
            </span>
          </div>

          {existing.notes && (
            <p className="text-xs leading-relaxed text-[#6B675F] dark:text-[#A7A094]">
              “{existing.notes}”
            </p>
          )}

          {/* Live Smart Size & Fit Engine Calibration Result */}
          <div
            data-testid={`fit-survey-engine-impact-${item.orderId}-${item.productId}`}
            className="p-3.5 rounded-xl bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1F4D3A]/20 dark:border-[#7AC4A4]/25 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#1F4D3A] dark:text-[#7AC4A4] inline-flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Smart Size & Fit engine updated</span>
              </p>
              <p className="mt-1 text-xs text-[#1C1B18] dark:text-[#F5F2EB] tabular-nums">
                Next recommendation for this cut:{' '}
                <strong className="font-semibold text-[#1F4D3A] dark:text-[#7AC4A4]">
                  Size {liveEngineState.recommendedSize}
                </strong>{' '}
                <span className="text-[#6B675F] dark:text-[#A7A094]">
                  ({liveEngineState.confidence}% match · {liveEngineState.returnRiskLabel} return risk)
                </span>
              </p>
            </div>

            {onOpenProduct && (
              <button
                type="button"
                data-testid={`fit-survey-view-product-${item.productId}`}
                onClick={() => onOpenProduct(item.productId)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-[#1F4D3A] hover:bg-[#173C2D] text-[#FAF7F2] transition-colors cursor-pointer shrink-0"
              >
                <span>View updated fit on product</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="mt-4 pt-4 border-t border-[#1C1B18]/8 dark:border-[#F5F2EB]/10 space-y-4">
          {/* 5-Point Fit Spectrum */}
          <div>
            <p className="text-xs font-medium text-[#1C1B18] dark:text-[#F5F2EB]">
              How did Size {item.variantLabel} fit?
            </p>
            <div
              role="radiogroup"
              aria-label={`How did ${item.productTitle} in Size ${item.variantLabel} fit?`}
              className="mt-2 grid grid-cols-2 sm:grid-cols-5 gap-2"
            >
              {FIT_SURVEY_OPTIONS.map((opt) => {
                const active = verdict === opt.verdict;
                return (
                  <button
                    key={opt.verdict}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    data-testid={`fit-verdict-${opt.verdict}`}
                    onClick={() => {
                      setVerdict(opt.verdict);
                      setError(null);
                    }}
                    className={`px-3 py-2.5 rounded-xl text-xs font-medium border text-center transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#1F4D3A] border-[#1F4D3A] text-[#FAF7F2]'
                        : 'bg-[#FFFFFF] dark:bg-[#1E1B16] border-[#1C1B18]/12 dark:border-[#F5F2EB]/15 text-[#1C1B18] dark:text-[#F5F2EB] hover:border-[#1F4D3A]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            {selectedOption && (
              <p className="mt-2 text-xs text-[#6B675F] dark:text-[#A7A094]">
                {selectedOption.description}
              </p>
            )}
          </div>

          {/* Optional Fit Area Refinements + Note */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
            <div className="md:col-span-5">
              <p className="text-xs font-medium text-[#6B675F] dark:text-[#A7A094]">
                Where did you notice it? (optional)
              </p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {FIT_AREA_TAGS.map((area) => {
                  const selected = fitAreas.includes(area);
                  return (
                    <button
                      key={area}
                      type="button"
                      aria-pressed={selected}
                      data-testid={`fit-area-${area.toLowerCase()}`}
                      onClick={() => toggleArea(area)}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[#1F4D3A]/12 dark:bg-[#7AC4A4]/20 border-[#1F4D3A] dark:border-[#7AC4A4] text-[#1F4D3A] dark:text-[#7AC4A4]'
                          : 'bg-[#FFFFFF] dark:bg-[#1E1B16] border-[#1C1B18]/12 dark:border-[#F5F2EB]/15 text-[#6B675F] dark:text-[#A7A094] hover:text-[#1C1B18] dark:hover:text-[#F5F2EB]'
                      }`}
                    >
                      {area}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="md:col-span-7">
              <label
                htmlFor={`fit-notes-${item.key}`}
                className="block text-xs font-medium text-[#6B675F] dark:text-[#A7A094]"
              >
                Fit note for your future orders (optional)
              </label>
              <input
                id={`fit-notes-${item.key}`}
                type="text"
                maxLength={240}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Slight extra room through the torso after first wash"
                className="mt-1.5 w-full px-3.5 py-2 text-xs rounded-xl bg-[#FFFFFF] dark:bg-[#14120F] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15 text-[#1C1B18] dark:text-[#F5F2EB] placeholder:text-[#6B675F]/75 focus:outline-none focus:border-[#1F4D3A]"
              />
            </div>
          </div>

          {error && (
            <p role="alert" className="text-xs font-medium text-[#B83B24] dark:text-[#F59D8C]">
              {error}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="submit"
              disabled={submitting || !verdict}
              data-testid={`fit-survey-submit-${item.orderId}-${item.productId}`}
              className="px-4 py-2 rounded-xl text-xs font-medium bg-[#1F4D3A] hover:bg-[#173C2D] disabled:opacity-50 text-[#FAF7F2] transition-colors cursor-pointer whitespace-nowrap"
            >
              {submitting
                ? 'Updating fit engine…'
                : existing
                ? 'Update fit feedback'
                : 'Save fit feedback & update engine'}
            </button>

            {existing && (
              <button
                type="button"
                onClick={() => {
                  setVerdict(existing.verdict);
                  setFitAreas(existing.fitAreas ?? []);
                  setNotes(existing.notes ?? '');
                  setEditing(false);
                }}
                className="px-3 py-2 rounded-xl text-xs font-medium text-[#6B675F] dark:text-[#A7A094] hover:text-[#1C1B18] dark:hover:text-[#F5F2EB] cursor-pointer"
              >
                Cancel
              </button>
            )}
          </div>
        </form>
      )}
    </motion.div>
  );
}

export function PostPurchaseFitSurveySection({
  orders,
  aiProfile,
  onOrderUpdated,
  onAiProfileUpdated,
  onOpenProduct,
}: PostPurchaseFitSurveySectionProps) {
  const eligibleItems = useMemo(() => getEligibleFitSurveyItems(orders), [orders]);
  const completedCount = eligibleItems.filter((item) => Boolean(item.existingFeedback)).length;

  return (
    <section
      aria-labelledby="post-purchase-fit-heading"
      data-testid="fit-survey-section"
      className="p-6 sm:p-8 rounded-[20px] bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/10 dark:border-[#F5F2EB]/10"
    >
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#1C1B18]/8 dark:border-[#F5F2EB]/10">
        <div>
          <p className="text-xs font-medium text-[#1F4D3A] dark:text-[#7AC4A4] inline-flex items-center gap-1.5">
            <Ruler className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Post-purchase fit calibration</span>
          </p>
          <h2
            id="post-purchase-fit-heading"
            className="mt-1 font-editorial text-2xl sm:text-3xl text-[#1C1B18] dark:text-[#F5F2EB]"
          >
            How did it fit?
          </h2>
          <p className="mt-1.5 text-sm text-[#6B675F] dark:text-[#A7A094]">
            Share how your delivered apparel felt — every response immediately sharpens Kora’s Smart Size & Fit predictions.
          </p>
        </div>

        {eligibleItems.length > 0 && (
          <div className="text-xs text-[#6B675F] dark:text-[#A7A094] tabular-nums shrink-0">
            <span className="font-semibold text-[#1C1B18] dark:text-[#F5F2EB]">
              {completedCount}/{eligibleItems.length}
            </span>{' '}
            delivered apparel items calibrated
          </div>
        )}
      </div>

      {eligibleItems.length === 0 ? (
        <div className="mt-5 p-5 rounded-2xl bg-[#FAF7F2] dark:bg-[#24201A] text-xs text-[#6B675F] dark:text-[#A7A094]">
          Delivered apparel orders will appear here automatically so you can calibrate future size recommendations.
        </div>
      ) : (
        <div className="mt-6 space-y-4">
          {eligibleItems.map((item) => (
            <FitSurveyItemRow
              key={item.key}
              item={item}
              allOrders={orders}
              aiProfile={aiProfile}
              onOrderUpdated={onOrderUpdated}
              onAiProfileUpdated={onAiProfileUpdated}
              onOpenProduct={onOpenProduct}
            />
          ))}
        </div>
      )}
    </section>
  );
}
