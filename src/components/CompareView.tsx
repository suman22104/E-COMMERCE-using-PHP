import { useState } from 'react';
import { Scale, ShoppingBag, X } from 'lucide-react';
import { apiFetch, formatINR, type EnrichedProduct } from '../lib/api.ts';
import type { CompareResponse, Locale } from '../types/commerce.ts';
import { SafeImage } from './SafeImage.tsx';

interface CompareViewProps {
  products: EnrichedProduct[];
  selectedIds: string[];
  locale: Locale;
  onToggleCompare: (productId: string) => void;
  onSelectProduct: (product: EnrichedProduct) => void;
  onAddToCart: (product: EnrichedProduct, variantId: string) => void;
}

export function CompareView({
  products,
  selectedIds,
  locale,
  onToggleCompare,
  onSelectProduct,
  onAddToCart,
}: CompareViewProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [verdict, setVerdict] = useState<CompareResponse | null>(null);

  const selectedProducts = selectedIds
    .map((id) => products.find((p) => p.id === id))
    .filter((p): p is EnrichedProduct => Boolean(p));

  const handleRunCompare = async () => {
    if (selectedProducts.length < 2) {
      setError('Select at least 2 products below to compare.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<CompareResponse>('/api/ai/compare', {
        method: 'POST',
        body: JSON.stringify({
          productIds: selectedProducts.map((p) => p.id),
          locale,
        }),
      });
      setVerdict(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate comparison.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="py-12 md:py-16">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl">
          <p className="text-xs font-medium text-[#6B675F] dark:text-[#A7A094]">
            Plain-language trade-offs · No robotic spec walls
          </p>
          <h1 className="mt-1 font-editorial text-3xl sm:text-4xl text-[#1C1B18] dark:text-[#F5F2EB]">
            Compare like a human
          </h1>
          <p className="mt-2 text-sm sm:text-base text-[#6B675F] dark:text-[#A7A094]">
            Pick 2 or 3 items and Kora explains clearly when to choose one over another — including honest price and review caveats.
          </p>
        </div>

        {/* Picker Bar */}
        <div className="mt-8 p-5 rounded-[20px] bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/8 dark:border-[#F5F2EB]/10">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <p className="text-sm font-medium text-[#1C1B18] dark:text-[#F5F2EB] tabular-nums">
              Selected ({selectedProducts.length} / 3)
            </p>
            <button
              type="button"
              onClick={handleRunCompare}
              disabled={selectedProducts.length < 2 || loading}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-medium bg-[#1F4D3A] hover:bg-[#173C2D] disabled:opacity-50 text-white transition-colors cursor-pointer"
            >
              <Scale className="w-4 h-4" aria-hidden="true" />
              <span>{loading ? 'Comparing trade-offs…' : 'Explain the trade-offs'}</span>
            </button>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            {products.map((p) => {
              const active = selectedIds.includes(p.id);
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onToggleCompare(p.id)}
                  aria-pressed={active}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors cursor-pointer ${
                    active
                      ? 'border-[#1F4D3A] dark:border-[#F2A93B] bg-[#1F4D3A] dark:bg-[#F2A93B] text-white dark:text-[#14120F]'
                      : 'border-[#1C1B18]/12 dark:border-[#F5F2EB]/15 text-[#1C1B18] dark:text-[#F5F2EB] hover:border-[#1F4D3A]'
                  }`}
                >
                  <span>{p.title}</span>
                  <span className="opacity-75 tabular-nums">{formatINR(p.price)}</span>
                  {active && <X className="w-3 h-3 ml-0.5" aria-hidden="true" />}
                </button>
              );
            })}
          </div>

          {error && (
            <p role="alert" className="mt-3 text-xs text-[#B83B24] dark:text-[#F59D8C]">
              {error}
            </p>
          )}
        </div>

        {/* AI Human Verdict */}
        {verdict && (
          <div className="mt-8 p-6 sm:p-8 rounded-[20px] bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/10 dark:border-[#F5F2EB]/10">
            <p className="text-xs font-medium text-[#8A5300] dark:text-[#F2A93B]">
              AI-generated human comparison · Grounded in live specs & 90-day prices
            </p>
            <h2 className="mt-2 font-editorial text-2xl sm:text-3xl text-[#1C1B18] dark:text-[#F5F2EB]">
              {verdict.headline}
            </h2>

            <div className="mt-6 grid grid-cols-1 md:grid-cols-3 gap-6">
              {verdict.verdicts.map((v) => {
                const prod = products.find((p) => p.id === v.productId);
                if (!prod) return null;
                return (
                  <article
                    key={prod.id}
                    className="flex flex-col justify-between p-5 rounded-2xl bg-[#FAF7F2] dark:bg-[#24201A] border border-[#1C1B18]/8 dark:border-[#F5F2EB]/10"
                  >
                    <div>
                      <div className="aspect-[4/3] rounded-xl overflow-hidden bg-[#EFE9DD] dark:bg-[#1E1B16]">
                        <SafeImage src={prod.image} alt={prod.title} className="w-full h-full object-cover" />
                      </div>
                      <p className="mt-3 text-xs font-medium text-[#1F4D3A] dark:text-[#7AC4A4]">
                        {v.bestForLabel}
                      </p>
                      <button
                        type="button"
                        onClick={() => onSelectProduct(prod)}
                        className="mt-1 text-left font-editorial text-lg text-[#1C1B18] dark:text-[#F5F2EB] hover:underline cursor-pointer"
                      >
                        {prod.title}
                      </button>
                      <p className="mt-1 text-sm font-semibold tabular-nums text-[#1C1B18] dark:text-[#F5F2EB]">
                        {formatINR(prod.price)}{' '}
                        <span className="text-xs font-normal text-[#6B675F] dark:text-[#A7A094]">
                          · Truth {prod.reviewTruth.truthScore}/100 · {prod.priceSignal.verdict}
                        </span>
                      </p>

                      <div className="mt-4 space-y-3 text-sm leading-relaxed">
                        <p className="text-[#1C1B18] dark:text-[#F5F2EB]">
                          <strong className="text-[#1F4D3A] dark:text-[#7AC4A4]">Choose this if: </strong>
                          {v.chooseIf}
                        </p>
                        <p className="text-xs text-[#6B675F] dark:text-[#A7A094]">
                          <strong className="text-[#B83B24] dark:text-[#F59D8C]">Skip if: </strong>
                          {v.skipIf}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onAddToCart(prod, prod.variants[0]?.id ?? 'default')}
                      className="mt-5 w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs font-medium bg-[#1F4D3A] hover:bg-[#173C2D] text-white cursor-pointer"
                    >
                      <ShoppingBag className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Add to cart</span>
                    </button>
                  </article>
                );
              })}
            </div>

            <div className="mt-6 pt-5 border-t border-[#1C1B18]/8 dark:border-[#F5F2EB]/10">
              <p className="text-sm text-[#1C1B18] dark:text-[#F5F2EB]">
                <strong className="font-semibold">Bottom line: </strong>
                {verdict.bottomLine}
              </p>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
