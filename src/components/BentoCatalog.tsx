import { useMemo, useState } from 'react';
import { Check, Heart, Scale, Search, Share2, ShoppingBag } from 'lucide-react';
import { formatINR, type EnrichedProduct } from '../lib/api.ts';
import type { Translations } from '../i18n/translations.ts';
import { SafeImage } from './SafeImage.tsx';

interface BentoCatalogProps {
  products: EnrichedProduct[];
  wishlistIds: Set<string>;
  wishlistFilterActive: boolean;
  compareIds: string[];
  onToggleWishlist: (productId: string) => void;
  onOpenShareWishlist: () => void;
  onToggleCompare: (productId: string) => void;
  onSelectProduct: (product: EnrichedProduct) => void;
  onAddToCart: (product: EnrichedProduct, variantId: string) => void;
  t: Translations;
}

const CATEGORIES = [
  'All',
  'Gifts & Sport',
  'Study & Workspace',
  'Apparel',
  'Audio & Tech',
  'Home & Brew',
] as const;

export function BentoCatalog({
  products,
  wishlistIds,
  wishlistFilterActive,
  compareIds,
  onToggleWishlist,
  onOpenShareWishlist,
  onToggleCompare,
  onSelectProduct,
  onAddToCart,
  t,
}: BentoCatalogProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [justAddedId, setJustAddedId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    return products.filter((p) => {
      if (wishlistFilterActive && !wishlistIds.has(p.id)) return false;
      if (selectedCategory !== 'All' && p.category !== selectedCategory) return false;
      if (searchQuery.trim()) {
        const hay = `${p.title} ${p.subtitle} ${p.category} ${p.collection} ${p.tags.join(' ')}`.toLowerCase();
        return hay.includes(searchQuery.trim().toLowerCase());
      }
      return true;
    });
  }, [products, wishlistFilterActive, wishlistIds, selectedCategory, searchQuery]);

  const handleQuickAdd = (product: EnrichedProduct) => {
    onAddToCart(product, product.variants[0]?.id ?? 'default');
    setJustAddedId(product.id);
    window.setTimeout(() => setJustAddedId((curr) => (curr === product.id ? null : curr)), 1200);
  };

  return (
    <section className="py-14 md:py-20">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Section Header + Classic Search Fallback */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-8 border-b border-[#1C1B18]/8 dark:border-[#F5F2EB]/10">
          <div>
            <p className="text-xs font-medium text-[#6B675F] dark:text-[#A7A094]">
              {wishlistFilterActive ? 'Saved wishlist' : 'Editorial catalog · Classic search fallback'}
            </p>
            <h2 className="mt-1 font-editorial text-3xl sm:text-4xl text-[#1C1B18] dark:text-[#F5F2EB]">
              {t.curatedCollections}
            </h2>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full lg:w-auto">
            <button
              type="button"
              data-testid="share-wishlist-btn"
              onClick={onOpenShareWishlist}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-medium bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1F4D3A]/25 dark:border-[#7AC4A4]/30 text-[#1F4D3A] dark:text-[#9FD8BE] hover:bg-[#F2F7F4] dark:hover:bg-[#1A2620] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Share Wishlist ({wishlistIds.size})</span>
            </button>

            <div className="relative flex-1 sm:w-72">
              <Search
                className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6B675F] dark:text-[#A7A094]"
                aria-hidden="true"
              />
              <label htmlFor="classic-catalog-search" className="sr-only">
                Classic catalog keyword search
              </label>
              <input
                id="classic-catalog-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t.classicSearchPlaceholder}
                className="w-full pl-10 pr-4 py-2.5 text-sm rounded-xl bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15 text-[#1C1B18] dark:text-[#F5F2EB] placeholder:text-[#6B675F] dark:placeholder:text-[#A7A094] focus:outline-none focus:border-[#1F4D3A]"
              />
            </div>
          </div>
        </div>

        {/* Category Filter Tabs (Functional buttons) */}
        <div
          role="tablist"
          aria-label="Filter catalog by category"
          className="mt-6 flex items-center gap-2 overflow-x-auto pb-2"
        >
          {CATEGORIES.map((cat) => {
            const active = selectedCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSelectedCategory(cat)}
                className={`px-3.5 py-2 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#1F4D3A] text-[#FAF7F2]'
                    : 'bg-[#FFFFFF] dark:bg-[#1E1B16] text-[#6B675F] dark:text-[#A7A094] border border-[#1C1B18]/10 dark:border-[#F5F2EB]/10 hover:text-[#1C1B18] dark:hover:text-[#F5F2EB]'
                }`}
              >
                {cat === 'All' ? t.allCategories : cat}
              </button>
            );
          })}
        </div>

        {/* Empty State */}
        {filtered.length === 0 ? (
          <div className="mt-12 text-center py-16 px-6 rounded-[20px] bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/8 dark:border-[#F5F2EB]/10">
            <p className="font-editorial text-xl text-[#1C1B18] dark:text-[#F5F2EB]">
              No matching pieces found.
            </p>
            <p className="mt-2 text-sm text-[#6B675F] dark:text-[#A7A094]">
              Try clearing your search filter or ask the Kora Concierge above for a tailored match.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSelectedCategory('All');
              }}
              className="mt-5 px-4 py-2 rounded-xl text-sm font-medium bg-[#1F4D3A] text-white cursor-pointer"
            >
              Reset filters
            </button>
          </div>
        ) : (
          /* Editorial Bento Grid (3-column uniform photography rhythm) */
          <div className="mt-8 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-7">
            {filtered.map((product) => {
              const isSaved = wishlistIds.has(product.id);
              const isCompared = compareIds.includes(product.id);
              const isAdded = justAddedId === product.id;

              return (
                <article
                  key={product.id}
                  className="group flex flex-col justify-between bg-[#FFFFFF] dark:bg-[#1E1B16] rounded-[18px] overflow-hidden border border-[#1C1B18]/8 dark:border-[#F5F2EB]/10 transition-transform duration-200 hover:-translate-y-0.5 hover:shadow-[0_14px_34px_-18px_rgba(28,27,24,0.18)]"
                >
                  <div>
                    <div className="relative aspect-[4/3] overflow-hidden bg-[#EFE9DD] dark:bg-[#24201A]">
                      <button
                        type="button"
                        onClick={() => onSelectProduct(product)}
                        aria-label={`View details for ${product.title}`}
                        className="block w-full h-full cursor-pointer"
                      >
                        <SafeImage
                          src={product.image}
                          alt={product.title}
                          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                        />
                      </button>

                      {/* Minimal corner affordance: Wishlist heart */}
                      <button
                        type="button"
                        onClick={() => onToggleWishlist(product.id)}
                        aria-label={isSaved ? `Remove ${product.title} from saved` : `Save ${product.title}`}
                        aria-pressed={isSaved}
                        className="absolute top-3 right-3 w-9 h-9 rounded-full bg-[#FAF7F2]/90 dark:bg-[#14120F]/85 backdrop-blur-sm flex items-center justify-center text-[#1C1B18] dark:text-[#F5F2EB] hover:scale-105 transition-transform cursor-pointer"
                      >
                        <Heart
                          className={`w-4 h-4 ${isSaved ? 'fill-[#E8715A] text-[#E8715A]' : ''}`}
                          aria-hidden="true"
                        />
                      </button>
                    </div>

                    <div className="p-5">
                      {/* Zero-pill unboxed metadata with typographic separators */}
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#6B675F] dark:text-[#A7A094] tabular-nums">
                        <span>{product.category}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-medium text-[#1F4D3A] dark:text-[#7AC4A4]">
                          Truth {product.reviewTruth.truthScore}/100
                        </span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            product.priceSignal.verdict === 'Wait for drop'
                              ? 'font-medium text-[#E8715A]'
                              : product.priceSignal.verdict === 'Buy now'
                              ? 'font-medium text-[#1F4D3A] dark:text-[#7AC4A4]'
                              : ''
                          }
                        >
                          {product.priceSignal.verdict}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => onSelectProduct(product)}
                        className="mt-2 block text-left font-editorial text-xl font-medium text-[#1C1B18] dark:text-[#F5F2EB] group-hover:text-[#1F4D3A] dark:group-hover:text-[#F2A93B] transition-colors cursor-pointer"
                      >
                        {product.title}
                      </button>

                      <p className="mt-1.5 text-sm text-[#6B675F] dark:text-[#A7A094] line-clamp-2">
                        {product.subtitle}
                      </p>
                    </div>
                  </div>

                  {/* Aligned price baseline & functional controls */}
                  <div className="px-5 pb-5 pt-2 flex items-center justify-between gap-3 border-t border-[#1C1B18]/6 dark:border-[#F5F2EB]/8 mt-2">
                    <div className="flex items-baseline gap-2 tabular-nums">
                      <span className="text-lg font-semibold text-[#1C1B18] dark:text-[#F5F2EB]">
                        {formatINR(product.price)}
                      </span>
                      {product.mrp > product.price && (
                        <span className="text-xs line-through text-[#6B675F] dark:text-[#A7A094]">
                          {formatINR(product.mrp)}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onToggleCompare(product.id)}
                        aria-pressed={isCompared}
                        aria-label={isCompared ? `Remove ${product.title} from comparison` : `Compare ${product.title}`}
                        className={`inline-flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                          isCompared
                            ? 'border-[#1F4D3A] dark:border-[#F2A93B] bg-[#1F4D3A]/10 dark:bg-[#F2A93B]/15 text-[#1F4D3A] dark:text-[#F2A93B]'
                            : 'border-[#1C1B18]/12 dark:border-[#F5F2EB]/15 text-[#6B675F] dark:text-[#A7A094] hover:text-[#1C1B18] dark:hover:text-[#F5F2EB]'
                        }`}
                      >
                        <Scale className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{isCompared ? 'Selected' : t.compareToggle}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleQuickAdd(product)}
                        aria-label={`Add ${product.title} to cart`}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                          isAdded
                            ? 'bg-[#F2A93B] text-[#1C1B18]'
                            : 'bg-[#1F4D3A] hover:bg-[#173C2D] text-[#FAF7F2]'
                        }`}
                      >
                        {isAdded ? (
                          <>
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Added</span>
                          </>
                        ) : (
                          <>
                            <ShoppingBag className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{t.addToCart}</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
