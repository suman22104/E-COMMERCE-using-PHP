import { useState, type FormEvent } from 'react';
import { Layers, RefreshCw, ShoppingBag } from 'lucide-react';
import { apiFetch, formatINR, type EnrichedProduct } from '../lib/api.ts';
import type { BundleResponse, Locale } from '../types/commerce.ts';
import { SafeImage } from './SafeImage.tsx';

interface BundleBuilderProps {
  products: EnrichedProduct[];
  locale: Locale;
  onAddMultipleToCart: (entries: Array<{ product: EnrichedProduct; variantId: string }>) => void;
  onSelectProduct: (product: EnrichedProduct) => void;
}

const PRESET_GOALS = [
  { goal: 'Set up a calm home study desk with chair, lamp, and organizer', budget: 15000 },
  { goal: 'Complete cricket birthday gift hamper for dad', budget: 5000 },
  { goal: 'Thoughtful morning coffee & reading corner', budget: 6000 },
];

export function BundleBuilder({
  products,
  locale,
  onAddMultipleToCart,
  onSelectProduct,
}: BundleBuilderProps) {
  const [goal, setGoal] = useState(PRESET_GOALS[0].goal);
  const [budget, setBudget] = useState(String(PRESET_GOALS[0].budget));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bundle, setBundle] = useState<BundleResponse | null>(null);
  const [slotOverrides, setSlotOverrides] = useState<Record<number, string>>({});
  const [addedBanner, setAddedBanner] = useState(false);

  const buildBundle = async (g: string, b: number) => {
    setLoading(true);
    setError(null);
    setAddedBanner(false);
    setSlotOverrides({});
    try {
      const data = await apiFetch<BundleResponse>('/api/ai/bundle', {
        method: 'POST',
        body: JSON.stringify({ goal: g, budget: b, locale }),
      });
      setBundle(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to build bundle.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    buildBundle(goal, Number(budget));
  };

  const resolvedSlots = (bundle?.slots ?? []).map((slot, idx) => {
    const activeId = slotOverrides[idx] ?? slot.selectedProductId;
    const product = products.find((p) => p.id === activeId);
    const allOptions = [slot.selectedProductId, ...slot.alternativeProductIds]
      .filter((id, i, arr) => arr.indexOf(id) === i)
      .map((id) => products.find((p) => p.id === id))
      .filter((p): p is EnrichedProduct => Boolean(p));

    return { slot, idx, product, allOptions };
  });

  const liveTotal = resolvedSlots.reduce((sum, s) => sum + (s.product?.price ?? 0), 0);
  const targetBudget = bundle?.budget ?? Number(budget);
  const withinBudget = liveTotal <= targetBudget;

  const handleAddBundle = () => {
    const entries = resolvedSlots
      .filter((s): s is typeof s & { product: EnrichedProduct } => Boolean(s.product))
      .map((s) => ({ product: s.product, variantId: s.product.variants[0]?.id ?? 'default' }));
    if (entries.length === 0) return;
    onAddMultipleToCart(entries);
    setAddedBanner(true);
  };

  return (
    <section className="py-12 md:py-16">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl">
          <p className="text-xs font-medium text-[#6B675F] dark:text-[#A7A094]">
            Goal-based curation · Swap any piece freely
          </p>
          <h1 className="mt-1 font-editorial text-3xl sm:text-4xl text-[#1C1B18] dark:text-[#F5F2EB]">
            AI Bundle Builder
          </h1>
          <p className="mt-2 text-sm sm:text-base text-[#6B675F] dark:text-[#A7A094]">
            Describe a complete setup and budget. Kora assembles a cohesive kit strictly from verified inventory — then lets you swap any item in or out.
          </p>
        </div>

        {/* Builder Input Form */}
        <form
          onSubmit={handleSubmit}
          className="mt-8 p-6 rounded-[20px] bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/10 dark:border-[#F5F2EB]/10"
        >
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
            <div className="md:col-span-7">
              <label htmlFor="bundle-goal" className="block text-xs font-medium text-[#6B675F] dark:text-[#A7A094]">
                What are you setting up?
              </label>
              <input
                id="bundle-goal"
                type="text"
                required
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
                placeholder="e.g. set up a home study desk under 15000"
                className="mt-1.5 w-full px-4 py-2.5 text-sm rounded-xl bg-[#FAF7F2] dark:bg-[#14120F] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15"
              />
            </div>

            <div className="md:col-span-3">
              <label htmlFor="bundle-budget" className="block text-xs font-medium text-[#6B675F] dark:text-[#A7A094]">
                Maximum budget (₹)
              </label>
              <input
                id="bundle-budget"
                type="number"
                required
                min={1000}
                max={200000}
                value={budget}
                onChange={(e) => setBudget(e.target.value)}
                className="mt-1.5 w-full px-4 py-2.5 text-sm tabular-nums rounded-xl bg-[#FAF7F2] dark:bg-[#14120F] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15"
              />
            </div>

            <div className="md:col-span-2">
              <button
                type="submit"
                disabled={loading}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-sm font-medium bg-[#1F4D3A] hover:bg-[#173C2D] disabled:opacity-50 text-white cursor-pointer whitespace-nowrap"
              >
                <Layers className="w-4 h-4" aria-hidden="true" />
                <span>{loading ? 'Building…' : 'Build bundle'}</span>
              </button>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
            <span className="text-[#6B675F] dark:text-[#A7A094]">Quick goals:</span>
            {PRESET_GOALS.map((preset) => (
              <button
                key={preset.goal}
                type="button"
                onClick={() => {
                  setGoal(preset.goal);
                  setBudget(String(preset.budget));
                  buildBundle(preset.goal, preset.budget);
                }}
                className="px-3 py-1.5 rounded-xl bg-[#FAF7F2] dark:bg-[#24201A] border border-[#1C1B18]/10 dark:border-[#F5F2EB]/10 text-[#1C1B18] dark:text-[#F5F2EB] hover:border-[#1F4D3A] cursor-pointer"
              >
                {preset.goal} ({formatINR(preset.budget)})
              </button>
            ))}
          </div>

          {error && (
            <p role="alert" className="mt-3 text-xs text-[#B83B24] dark:text-[#F59D8C]">
              {error}
            </p>
          )}
        </form>

        {/* Built Bundle Result with Swap Controls */}
        {bundle && (
          <div className="mt-8 p-6 sm:p-8 rounded-[20px] bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/10 dark:border-[#F5F2EB]/10">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-6 border-b border-[#1C1B18]/8 dark:border-[#F5F2EB]/10">
              <div>
                <p className="text-xs font-medium text-[#8A5300] dark:text-[#F2A93B]">
                  AI-generated bundle · {resolvedSlots.length} curated items
                </p>
                <p className="mt-1.5 text-base text-[#1C1B18] dark:text-[#F5F2EB] max-w-2xl">
                  {bundle.summary}
                </p>
              </div>
              <div className="text-left md:text-right tabular-nums shrink-0">
                <p className="text-xs text-[#6B675F] dark:text-[#A7A094]">
                  Live bundle total vs {formatINR(targetBudget)} budget
                </p>
                <p
                  className={`text-2xl font-semibold ${
                    withinBudget
                      ? 'text-[#1F4D3A] dark:text-[#7AC4A4]'
                      : 'text-[#E8715A]'
                  }`}
                >
                  {formatINR(liveTotal)}
                </p>
                <p className="text-xs text-[#6B675F] dark:text-[#A7A094]">
                  {withinBudget
                    ? `${formatINR(targetBudget - liveTotal)} under budget · Coupon STUDY500 saves ₹500`
                    : `${formatINR(liveTotal - targetBudget)} over budget — swap an item below`}
                </p>
              </div>
            </div>

            <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-6">
              {resolvedSlots.map(({ slot, idx, product, allOptions }) => {
                if (!product) return null;
                return (
                  <article
                    key={`${slot.slotName}-${idx}`}
                    className="p-5 rounded-2xl bg-[#FAF7F2] dark:bg-[#24201A] border border-[#1C1B18]/8 dark:border-[#F5F2EB]/10 flex flex-col sm:flex-row gap-4"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectProduct(product)}
                      className="sm:w-36 aspect-[4/3] rounded-xl overflow-hidden bg-[#EFE9DD] dark:bg-[#1E1B16] shrink-0 cursor-pointer"
                    >
                      <SafeImage src={product.image} alt={product.title} className="w-full h-full object-cover" />
                    </button>

                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-medium text-[#1F4D3A] dark:text-[#7AC4A4]">{slot.slotName}</p>
                      <button
                        type="button"
                        onClick={() => onSelectProduct(product)}
                        className="mt-0.5 text-left font-editorial text-lg text-[#1C1B18] dark:text-[#F5F2EB] hover:underline cursor-pointer"
                      >
                        {product.title}
                      </button>
                      <p className="text-sm font-semibold tabular-nums text-[#1C1B18] dark:text-[#F5F2EB]">
                        {formatINR(product.price)}
                      </p>
                      <p className="mt-1.5 text-xs text-[#6B675F] dark:text-[#A7A094]">{slot.whyChosen}</p>

                      {allOptions.length > 1 && (
                        <div className="mt-3">
                          <label
                            htmlFor={`swap-slot-${idx}`}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#6B675F] dark:text-[#A7A094]"
                          >
                            <RefreshCw className="w-3 h-3" aria-hidden="true" />
                            <span>Swap item in this slot</span>
                          </label>
                          <select
                            id={`swap-slot-${idx}`}
                            value={product.id}
                            onChange={(e) =>
                              setSlotOverrides((prev) => ({ ...prev, [idx]: e.target.value }))
                            }
                            className="mt-1 w-full px-3 py-1.5 text-xs rounded-lg bg-[#FFFFFF] dark:bg-[#14120F] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15"
                          >
                            {allOptions.map((opt) => (
                              <option key={opt.id} value={opt.id}>
                                {opt.title} ({formatINR(opt.price)})
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>

            <div className="mt-6 pt-5 border-t border-[#1C1B18]/8 dark:border-[#F5F2EB]/10 flex flex-wrap items-center justify-between gap-4">
              {addedBanner ? (
                <p role="status" className="text-sm font-medium text-[#1F4D3A] dark:text-[#7AC4A4]">
                  All {resolvedSlots.length} items added to your cart!
                </p>
              ) : (
                <p className="text-xs text-[#6B675F] dark:text-[#A7A094]">
                  Free delivery automatically unlocked above ₹1,999.
                </p>
              )}
              <button
                type="button"
                onClick={handleAddBundle}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xl text-sm font-medium bg-[#1F4D3A] hover:bg-[#173C2D] text-white cursor-pointer"
              >
                <ShoppingBag className="w-4 h-4" aria-hidden="true" />
                <span>Add complete bundle ({formatINR(liveTotal)})</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
