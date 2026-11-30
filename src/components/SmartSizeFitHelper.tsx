/**
 * Inline Smart Size & Fit Helper for apparel items in ProductDetail.
 * Automatically analyzes the shopper's previous Kora purchase history, past returns,
 * and body measurements (height, weight, optional chest, preferred drape) right
 * beside the size selector — with a per-size fit spectrum and one-click size apply.
 */

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  History,
  RotateCcw,
  Ruler,
  Sparkles,
} from 'lucide-react';
import { apiFetch, type EnrichedProduct } from '../lib/api.ts';
import {
  analyzeSmartSizeFit,
  extractApparelPurchaseSignals,
  getFitVerdictLabel,
  type FitPreference,
  type SmartSizeFitResult,
} from '../lib/smartSizeFit.ts';
import type { OrderRecord, UserProfile } from '../types/commerce.ts';
import { useToast } from './ToastProvider.tsx';

interface SmartSizeFitHelperProps {
  product: EnrichedProduct;
  orders: OrderRecord[];
  selectedVariantId: string;
  onSelectVariantId: (variantId: string) => void;
  onRecommendedSizeChange?: (recommendedSize: string | null) => void;
}

export function SmartSizeFitHelper({
  product,
  orders,
  selectedVariantId,
  onSelectVariantId,
  onRecommendedSizeChange,
}: SmartSizeFitHelperProps) {
  const { notify } = useToast();
  const [expanded, setExpanded] = useState(false);

  // User measurements (hydrated from /api/ai/profile when available)
  const [heightCm, setHeightCm] = useState('176');
  const [weightKg, setWeightKg] = useState('74');
  const [chestCm, setChestCm] = useState('');
  const [fitPreference, setFitPreference] = useState<FitPreference>('regular');
  const [usePurchaseHistory, setUsePurchaseHistory] = useState(true);
  const [profilePastSizes, setProfilePastSizes] = useState<
    UserProfile['aiProfile']['pastSizes']
  >([]);
  const [saving, setSaving] = useState(false);
  const [serverResult, setServerResult] = useState<SmartSizeFitResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Hydrate saved AI fit profile measurements & past return signals once on mount
  useEffect(() => {
    let active = true;
    apiFetch<{ aiProfile: UserProfile['aiProfile'] | null }>('/api/ai/profile')
      .then((res) => {
        if (!active || !res.aiProfile) return;
        if (res.aiProfile.heightCm) setHeightCm(String(res.aiProfile.heightCm));
        if (res.aiProfile.weightKg) setWeightKg(String(res.aiProfile.weightKg));
        if (res.aiProfile.fitPreference) setFitPreference(res.aiProfile.fitPreference);
        if (Array.isArray(res.aiProfile.pastSizes)) {
          setProfilePastSizes(res.aiProfile.pastSizes);
        }
      })
      .catch(() => {
        // Silent fallback to local defaults + order history
      });
    return () => {
      active = false;
    };
  }, []);

  // Reset server override when inputs change so live preview stays crisp
  useEffect(() => {
    setServerResult(null);
  }, [product.id, heightCm, weightKg, chestCm, fitPreference, usePurchaseHistory, orders]);

  const sizeVariants = useMemo(
    () => product.variants.filter((v) => v.kind === 'size'),
    [product.variants]
  );

  const availableSizes = useMemo(
    () =>
      sizeVariants.length > 0
        ? sizeVariants.map((v) => v.label)
        : ['S', 'M', 'L', 'XL'],
    [sizeVariants]
  );

  const purchaseSignals = useMemo(
    () => extractApparelPurchaseSignals(orders, profilePastSizes),
    [orders, profilePastSizes]
  );

  const liveResult = useMemo<SmartSizeFitResult>(() => {
    const parsedHeight = Number(heightCm) || 176;
    const parsedWeight = Number(weightKg) || 74;
    const parsedChest = chestCm.trim() ? Number(chestCm) : undefined;

    return analyzeSmartSizeFit({
      heightCm: parsedHeight,
      weightKg: parsedWeight,
      chestCm: parsedChest,
      fitPreference,
      availableSizes,
      garmentFitSpec: product.specs.Fit,
      currentProductId: product.id,
      purchaseSignals,
      usePurchaseHistory,
    });
  }, [
    heightCm,
    weightKg,
    chestCm,
    fitPreference,
    availableSizes,
    product.id,
    product.specs.Fit,
    purchaseSignals,
    usePurchaseHistory,
  ]);

  const result = serverResult ?? liveResult;
  const selectedVariant = product.variants.find((v) => v.id === selectedVariantId);
  const isRecommendedSelected = selectedVariant?.label === result.recommendedSize;

  useEffect(() => {
    onRecommendedSizeChange?.(result.recommendedSize);
  }, [onRecommendedSizeChange, product.id, result.recommendedSize]);

  const applyRecommendedSize = (sizeLabel: string) => {
    const matched = product.variants.find((v) => v.label === sizeLabel);
    if (matched) {
      onSelectVariantId(matched.id);
    }
  };

  const handleSaveAndPredict = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSaving(true);
    try {
      const parsedHeight = Number(heightCm);
      const parsedWeight = Number(weightKg);
      const parsedChest = chestCm.trim() ? Number(chestCm) : undefined;

      const resp = await apiFetch<{ recommendation: SmartSizeFitResult }>(
        '/api/ai/size-advisor',
        {
          method: 'POST',
          body: JSON.stringify({
            productId: product.id,
            heightCm: parsedHeight,
            weightKg: parsedWeight,
            chestCm: parsedChest,
            fitPreference,
            usePurchaseHistory,
            saveToProfile: true,
          }),
        }
      );
      setServerResult(resp.recommendation);
      applyRecommendedSize(resp.recommendation.recommendedSize);
      notify({
        variant: 'info',
        title: `Size ${resp.recommendation.recommendedSize} selected (${resp.recommendation.confidence}% fit match)`,
        description: `Saved your fit preferences · ${resp.recommendation.returnRiskLabel} return risk (${resp.recommendation.returnRiskPercent}%).`,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update fit recommendation.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      data-testid="smart-size-fit-helper"
      className="mt-4 rounded-2xl bg-[#FAF7F2] dark:bg-[#24201A] border border-[#1C1B18]/10 dark:border-[#F5F2EB]/12 overflow-hidden"
    >
      {/* Always-Visible Smart Recommendation Strip */}
      <div className="p-3.5 sm:p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#1F4D3A] dark:text-[#7AC4A4] inline-flex items-center gap-1.5 whitespace-nowrap">
            <Ruler className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Smart Size &amp; Fit</span>
            {purchaseSignals.length > 0 && usePurchaseHistory && (
              <span className="font-normal normal-case tracking-normal text-[#6B675F] dark:text-[#A7A094]">
                · {purchaseSignals.length} past {purchaseSignals.length === 1 ? 'signal' : 'signals'}
              </span>
            )}
          </p>

          <button
            type="button"
            data-testid="smart-size-toggle-btn"
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15 bg-[#FFFFFF] dark:bg-[#1E1B16] text-[#1C1B18] dark:text-[#F5F2EB] hover:border-[#1F4D3A] cursor-pointer shrink-0"
          >
            <span>{expanded ? 'Hide' : 'Refine fit'}</span>
            {expanded ? (
              <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
            )}
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div data-testid="smart-size-summary" className="min-w-0 tabular-nums">
            <p className="text-sm font-medium text-[#1C1B18] dark:text-[#F5F2EB]">
              Recommended:{' '}
              <span className="font-semibold text-[#1F4D3A] dark:text-[#7AC4A4]">
                Size {result.recommendedSize}
              </span>
            </p>
            <p className="text-xs text-[#6B675F] dark:text-[#A7A094]">
              {result.confidence}% match · {result.returnRiskLabel} return risk
            </p>
          </div>

          <div className="shrink-0">
            {isRecommendedSelected ? (
              <span
                data-testid="smart-size-applied-badge"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#1F4D3A] dark:text-[#7AC4A4] bg-[#1F4D3A]/10 dark:bg-[#7AC4A4]/15 whitespace-nowrap"
              >
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Size {result.recommendedSize} selected</span>
              </span>
            ) : (
              <button
                type="button"
                data-testid="smart-size-apply-btn"
                onClick={() => applyRecommendedSize(result.recommendedSize)}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-[#1F4D3A] hover:bg-[#173C2D] text-[#FAF7F2] transition-colors cursor-pointer whitespace-nowrap"
              >
                Select {result.recommendedSize}
              </button>
            )}
          </div>
        </div>

        <p
          data-testid="smart-size-history-summary"
          className="text-[11px] leading-relaxed text-[#6B675F] dark:text-[#A7A094] flex items-start gap-1.5 pt-1 border-t border-[#1C1B18]/6 dark:border-[#F5F2EB]/8"
        >
          <History className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[#1F4D3A] dark:text-[#7AC4A4]" aria-hidden="true" />
          <span>{result.historySummary}</span>
        </p>
      </div>

      {/* Expanded Measurement + Purchase History Workbench */}
      {expanded && (
        <div
          data-testid="smart-size-expanded-panel"
          className="px-4 pb-4 pt-3 border-t border-[#1C1B18]/8 dark:border-[#F5F2EB]/10 space-y-4"
        >
          {/* Per-Size Fit Comparison Spectrum */}
          <div>
            <p className="text-[11px] font-medium text-[#6B675F] dark:text-[#A7A094]">
              Predicted fit across available sizes
            </p>
            <div className="mt-2 grid grid-cols-2 sm:grid-cols-4 gap-2 tabular-nums">
              {result.sizeBreakdown.map((opt) => {
                const isSelected = selectedVariant?.label === opt.size;
                return (
                  <button
                    key={opt.size}
                    type="button"
                    data-testid={`size-fit-option-${opt.size}`}
                    onClick={() => applyRecommendedSize(opt.size)}
                    className={`p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                      opt.isRecommended
                        ? 'bg-[#FFFFFF] dark:bg-[#1E1B16] border-[#1F4D3A] dark:border-[#7AC4A4]'
                        : isSelected
                        ? 'bg-[#FFFFFF] dark:bg-[#1E1B16] border-[#1C1B18]/30 dark:border-[#F5F2EB]/30'
                        : 'bg-[#FFFFFF]/60 dark:bg-[#1E1B16]/60 border-[#1C1B18]/8 dark:border-[#F5F2EB]/10 hover:border-[#1C1B18]/25'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#1C1B18] dark:text-[#F5F2EB]">
                        {opt.size}
                      </span>
                      <span
                        className={`text-[11px] font-medium ${
                          opt.isRecommended
                            ? 'text-[#1F4D3A] dark:text-[#7AC4A4]'
                            : 'text-[#6B675F] dark:text-[#A7A094]'
                        }`}
                      >
                        {opt.matchPercent}%
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-[#6B675F] dark:text-[#A7A094]">
                      {opt.fitLabel}
                    </p>
                    <div
                      aria-hidden="true"
                      className="mt-1.5 h-1 w-full rounded-full bg-[#1C1B18]/8 dark:bg-[#F5F2EB]/10 overflow-hidden"
                    >
                      <div
                        style={{ width: `${opt.matchPercent}%` }}
                        className={`h-full rounded-full ${
                          opt.isRecommended
                            ? 'bg-[#1F4D3A] dark:bg-[#7AC4A4]'
                            : 'bg-[#6B675F]/45 dark:bg-[#A7A094]/45'
                        }`}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Analyzed Purchase History Signals */}
          <div className="p-3 rounded-xl bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/8 dark:border-[#F5F2EB]/10 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-semibold text-[#1C1B18] dark:text-[#F5F2EB] inline-flex items-center gap-1.5">
                <History className="w-3.5 h-3.5 text-[#1F4D3A] dark:text-[#7AC4A4]" aria-hidden="true" />
                <span>Previous purchase history analyzed</span>
              </p>
              <label className="inline-flex items-center gap-1.5 text-[11px] text-[#6B675F] dark:text-[#A7A094] cursor-pointer">
                <input
                  type="checkbox"
                  checked={usePurchaseHistory}
                  onChange={(e) => setUsePurchaseHistory(e.target.checked)}
                  data-testid="smart-size-history-checkbox"
                  className="rounded accent-[#1F4D3A]"
                />
                <span>Use history</span>
              </label>
            </div>

            {purchaseSignals.length > 0 ? (
              <ul
                data-testid="smart-size-history-list"
                className={`space-y-1.5 text-[11px] ${
                  usePurchaseHistory ? '' : 'opacity-50'
                }`}
              >
                {purchaseSignals.map((sig) => (
                  <li
                    key={sig.id}
                    className="flex items-center justify-between gap-2 text-[#6B675F] dark:text-[#A7A094]"
                  >
                    <span className="min-w-0 flex items-center gap-1.5">
                      <span className="truncate">
                        <strong className="font-medium text-[#1C1B18] dark:text-[#F5F2EB]">
                          Size {sig.size}
                        </strong>{' '}
                        · {sig.productTitle}
                      </span>
                      {sig.productId === product.id && (
                        <span className="shrink-0 font-medium text-[#1F4D3A] dark:text-[#7AC4A4]">
                          (this item)
                        </span>
                      )}
                    </span>
                    <span
                      className={`shrink-0 font-medium inline-flex items-center gap-1 ${
                        sig.outcome === 'kept' || sig.outcome === 'fit_just_right'
                          ? 'text-[#1F4D3A] dark:text-[#7AC4A4]'
                          : sig.outcome === 'fit_slightly_tight' || sig.outcome === 'fit_slightly_loose'
                          ? 'text-[#8A5300] dark:text-[#F2A93B]'
                          : 'text-[#B83B24] dark:text-[#F59D8C]'
                      }`}
                    >
                      {sig.source === 'fit_survey' && sig.fitVerdict ? (
                        <>
                          {sig.fitVerdict === 'just_right' ? (
                            <Check className="w-3 h-3" aria-hidden="true" />
                          ) : (
                            <Ruler className="w-3 h-3" aria-hidden="true" />
                          )}
                          <span>Survey: {getFitVerdictLabel(sig.fitVerdict)}</span>
                        </>
                      ) : sig.outcome === 'kept' ? (
                        <>
                          <Check className="w-3 h-3" aria-hidden="true" />
                          <span>Kept</span>
                        </>
                      ) : (
                        <>
                          <RotateCcw className="w-3 h-3" aria-hidden="true" />
                          <span>
                            {sig.outcome === 'returned_too_small'
                              ? 'Returned (snug)'
                              : sig.outcome === 'returned_too_large'
                              ? 'Returned (loose)'
                              : 'Returned'}
                          </span>
                        </>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[11px] text-[#6B675F] dark:text-[#A7A094]">
                No prior apparel purchases found yet — using your measurements and garment cut.
              </p>
            )}
          </div>

          {/* Measurements Form */}
          <form onSubmit={handleSaveAndPredict} className="space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div>
                <label
                  htmlFor="smart-fit-height"
                  className="block text-[11px] text-[#6B675F] dark:text-[#A7A094]"
                >
                  Height (cm)
                </label>
                <input
                  id="smart-fit-height"
                  type="number"
                  min={135}
                  max={215}
                  required
                  value={heightCm}
                  onChange={(e) => setHeightCm(e.target.value)}
                  className="mt-1 w-full px-2.5 py-1.5 text-xs tabular-nums rounded-lg bg-[#FFFFFF] dark:bg-[#14120F] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15"
                />
              </div>

              <div>
                <label
                  htmlFor="smart-fit-weight"
                  className="block text-[11px] text-[#6B675F] dark:text-[#A7A094]"
                >
                  Weight (kg)
                </label>
                <input
                  id="smart-fit-weight"
                  type="number"
                  min={40}
                  max={150}
                  required
                  value={weightKg}
                  onChange={(e) => setWeightKg(e.target.value)}
                  className="mt-1 w-full px-2.5 py-1.5 text-xs tabular-nums rounded-lg bg-[#FFFFFF] dark:bg-[#14120F] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15"
                />
              </div>

              <div>
                <label
                  htmlFor="smart-fit-chest"
                  className="block text-[11px] text-[#6B675F] dark:text-[#A7A094]"
                >
                  Chest (cm, opt.)
                </label>
                <input
                  id="smart-fit-chest"
                  type="number"
                  min={75}
                  max={135}
                  placeholder="e.g. 102"
                  value={chestCm}
                  onChange={(e) => setChestCm(e.target.value)}
                  className="mt-1 w-full px-2.5 py-1.5 text-xs tabular-nums rounded-lg bg-[#FFFFFF] dark:bg-[#14120F] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15"
                />
              </div>

              <div>
                <label
                  htmlFor="smart-fit-drape"
                  className="block text-[11px] text-[#6B675F] dark:text-[#A7A094]"
                >
                  Drape
                </label>
                <select
                  id="smart-fit-drape"
                  value={fitPreference}
                  onChange={(e) => setFitPreference(e.target.value as FitPreference)}
                  className="mt-1 w-full px-2.5 py-1.5 text-xs rounded-lg bg-[#FFFFFF] dark:bg-[#14120F] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15"
                >
                  <option value="slim">Slim</option>
                  <option value="regular">Regular</option>
                  <option value="relaxed">Relaxed</option>
                </select>
              </div>
            </div>

            <p
              data-testid="smart-size-reasoning"
              className="text-xs leading-relaxed text-[#6B675F] dark:text-[#A7A094]"
            >
              <Sparkles
                className="inline w-3.5 h-3.5 mr-1 text-[#8A5300] dark:text-[#F2A93B] align-text-bottom"
                aria-hidden="true"
              />
              {result.reasoning}
            </p>

            {errorMsg && (
              <p role="alert" className="text-xs text-[#B83B24] dark:text-[#F59D8C]">
                {errorMsg}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="submit"
                disabled={saving}
                data-testid="smart-size-save-btn"
                className="px-3.5 py-2 rounded-xl text-xs font-medium bg-[#1F4D3A] hover:bg-[#173C2D] disabled:opacity-60 text-[#FAF7F2] transition-colors cursor-pointer"
              >
                {saving
                  ? 'Saving fit profile…'
                  : `Apply Size ${result.recommendedSize} & save measurements`}
              </button>
              <span className="text-[11px] text-[#6B675F] dark:text-[#A7A094]">
                Deletable anytime under Orders & Privacy
              </span>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
