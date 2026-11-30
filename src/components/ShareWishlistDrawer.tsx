import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  AlertCircle,
  Check,
  Copy,
  Heart,
  Link2,
  Loader2,
  RefreshCw,
  Share2,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch, formatINR, type EnrichedProduct } from '../lib/api.ts';
import {
  buildShareWishlistUrl,
  computeWishlistFingerprint,
} from '../lib/shareWishlist.ts';
import type { SharedWishlist } from '../types/commerce.ts';
import { SafeImage } from './SafeImage.tsx';
import { useToast } from './ToastProvider.tsx';

interface ShareWishlistDrawerProps {
  open: boolean;
  products: EnrichedProduct[];
  wishlistIds: Set<string>;
  incomingWishlistCode: string | null;
  onDismissIncomingWishlist: () => void;
  onClose: () => void;
  onToggleWishlist: (productId: string) => void;
  onMergeSharedWishlist: (productIds: string[], title: string) => void;
  onSelectProduct: (product: EnrichedProduct) => void;
  onAddToCart: (product: EnrichedProduct, variantId: string) => void;
  onAddMultipleToCart: (entries: Array<{ product: EnrichedProduct; variantId: string }>) => void;
}

export function ShareWishlistDrawer({
  open,
  products,
  wishlistIds,
  incomingWishlistCode,
  onDismissIncomingWishlist,
  onClose,
  onToggleWishlist,
  onMergeSharedWishlist,
  onSelectProduct,
  onAddToCart,
  onAddMultipleToCart,
}: ShareWishlistDrawerProps) {
  const prefersReduced = useReducedMotion();
  const { notify } = useToast();

  const [mode, setMode] = useState<'share' | 'viewer'>('share');
  const [wishlistTitle, setWishlistTitle] = useState('Aarav’s Kora Wishlist');
  const [creatorName, setCreatorName] = useState('Aarav');

  // Generated share link state
  const [generatedUrl, setGeneratedUrl] = useState<string | null>(null);
  const [generatedCode, setGeneratedCode] = useState<string | null>(null);
  const [generatedTitle, setGeneratedTitle] = useState<string | null>(null);
  const [generatedFingerprint, setGeneratedFingerprint] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  // Incoming ?wishlist=CODE viewer state
  const [incomingWishlist, setIncomingWishlist] = useState<SharedWishlist | null>(null);
  const [incomingProducts, setIncomingProducts] = useState<EnrichedProduct[]>([]);
  const [loadingIncoming, setLoadingIncoming] = useState(false);
  const [incomingError, setIncomingError] = useState<string | null>(null);
  const [copiedIncomingUrl, setCopiedIncomingUrl] = useState(false);

  const savedProducts = useMemo(
    () => products.filter((p) => wishlistIds.has(p.id)),
    [products, wishlistIds]
  );

  const currentFingerprint = useMemo(
    () => computeWishlistFingerprint(wishlistIds),
    [wishlistIds]
  );

  const isLinkStale = Boolean(
    generatedUrl &&
      ((generatedFingerprint && generatedFingerprint !== currentFingerprint) ||
        (generatedTitle !== null && generatedTitle !== wishlistTitle.trim()))
  );

  const handleGenerateShareUrl = useCallback(async () => {
    const ids = Array.from(wishlistIds);
    if (ids.length === 0) return;

    setGenerating(true);
    setShareError(null);
    setCopiedUrl(false);

    try {
      const cleanTitle =
        wishlistTitle.trim().length >= 2
          ? wishlistTitle.trim()
          : `${creatorName.trim() || 'My'}’s Kora Wishlist`;

      const data = await apiFetch<{ sharedWishlist: SharedWishlist }>('/api/shared-wishlists', {
        method: 'POST',
        body: JSON.stringify({
          title: cleanTitle,
          createdBy: creatorName.trim() || 'Aarav',
          productIds: ids,
        }),
      });

      const url = buildShareWishlistUrl(window.location.origin, data.sharedWishlist.code);
      setGeneratedCode(data.sharedWishlist.code);
      setGeneratedUrl(url);
      setGeneratedTitle(cleanTitle);
      setGeneratedFingerprint(computeWishlistFingerprint(ids));
    } catch (err) {
      setShareError(
        err instanceof Error ? err.message : 'Unable to create a shareable wishlist link right now.'
      );
    } finally {
      setGenerating(false);
    }
  }, [creatorName, wishlistIds, wishlistTitle]);

  // Auto-load incoming shared wishlist whenever opening via /?wishlist=CODE
  useEffect(() => {
    if (!open || !incomingWishlistCode) return;

    let cancelled = false;
    setMode('viewer');
    setLoadingIncoming(true);
    setIncomingError(null);

    apiFetch<{ sharedWishlist: SharedWishlist; products: EnrichedProduct[] }>(
      `/api/shared-wishlists/${encodeURIComponent(incomingWishlistCode)}`
    )
      .then((data) => {
        if (cancelled) return;
        setIncomingWishlist(data.sharedWishlist);
        setIncomingProducts(data.products);
      })
      .catch((err) => {
        if (cancelled) return;
        setIncomingWishlist(null);
        setIncomingProducts([]);
        setIncomingError(
          err instanceof Error
            ? err.message
            : `Shared wishlist ${incomingWishlistCode} could not be found.`
        );
      })
      .finally(() => {
        if (!cancelled) setLoadingIncoming(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, incomingWishlistCode]);

  // Auto-switch back to share mode and generate a link once when opened directly by the user
  useEffect(() => {
    if (!open || incomingWishlistCode) return;
    setMode('share');
    if (wishlistIds.size > 0 && !generatedUrl && !generating) {
      void handleGenerateShareUrl();
    }
    // Intentionally only trigger on drawer open / incoming code transition so editing title
    // or toggling saved items while open shows the calm "Update link" stale banner instead
    // of firing requests on every keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, incomingWishlistCode]);

  if (!open) return null;

  const handleCopyGeneratedUrl = () => {
    if (!generatedUrl) return;
    navigator.clipboard?.writeText(generatedUrl).catch(() => {});
    setCopiedUrl(true);
    notify({
      id: 'share-wishlist-copied',
      variant: 'wishlist',
      title: 'Shareable wishlist link copied',
      description: `Anyone with this link can browse your ${savedProducts.length} saved ${
        savedProducts.length === 1 ? 'piece' : 'pieces'
      }.`,
    });
    window.setTimeout(() => setCopiedUrl(false), 1800);
  };

  const handleDrawerClose = () => {
    if (mode === 'viewer' && incomingWishlistCode) {
      onDismissIncomingWishlist();
    }
    onClose();
  };

  const savedTotalValue = savedProducts.reduce((sum, p) => sum + p.price, 0);
  const incomingTotalValue = incomingProducts.reduce((sum, p) => sum + p.price, 0);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Share Wishlist"
      className="fixed inset-0 z-50 flex justify-end bg-[#14120F]/55"
    >
      <div className="w-full max-w-lg h-full bg-[#FAF7F2] dark:bg-[#14120F] border-l border-[#1C1B18]/12 dark:border-[#F5F2EB]/12 flex flex-col">
        {/* Drawer Header */}
        <div className="px-6 py-4 border-b border-[#1C1B18]/10 dark:border-[#F5F2EB]/10 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (incomingWishlistCode) onDismissIncomingWishlist();
                setMode('share');
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                mode === 'share'
                  ? 'bg-[#1F4D3A] text-white'
                  : 'text-[#6B675F] dark:text-[#A7A094]'
              }`}
            >
              <Heart className="w-3.5 h-3.5" aria-hidden="true" />
              <span>My Saved ({savedProducts.length})</span>
            </button>
            {incomingWishlistCode && (
              <button
                type="button"
                onClick={() => setMode('viewer')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                  mode === 'viewer'
                    ? 'bg-[#1F4D3A] text-white'
                    : 'text-[#6B675F] dark:text-[#A7A094]'
                }`}
              >
                <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Shared List</span>
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={handleDrawerClose}
            aria-label="Close share wishlist drawer"
            className="p-2 rounded-xl hover:bg-[#1C1B18]/8 dark:hover:bg-[#F5F2EB]/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {mode === 'viewer' && incomingWishlistCode ? (
            loadingIncoming ? (
              <div data-testid="shared-wishlist-loading" className="py-10 space-y-4">
                <div className="h-4 w-36 rounded bg-[#EFE9DD] dark:bg-[#24201A] animate-pulse" />
                <div className="h-7 w-2/3 rounded bg-[#EFE9DD] dark:bg-[#24201A] animate-pulse" />
                {[0, 1].map((idx) => (
                  <div
                    key={idx}
                    className="h-24 rounded-2xl bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/8 dark:border-[#F5F2EB]/10 animate-pulse"
                  />
                ))}
              </div>
            ) : incomingError || !incomingWishlist ? (
              <div
                data-testid="shared-wishlist-error"
                role="alert"
                className="py-10 px-5 rounded-2xl bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#E8715A]/35 text-center space-y-3"
              >
                <AlertCircle
                  className="w-7 h-7 text-[#C84A32] dark:text-[#F59D8C] mx-auto"
                  aria-hidden="true"
                />
                <h3 className="font-editorial text-xl text-[#1C1B18] dark:text-[#F5F2EB]">
                  Shared wishlist not found
                </h3>
                <p className="text-xs leading-relaxed text-[#6B675F] dark:text-[#A7A094]">
                  {incomingError && incomingError.toLowerCase() !== 'shared wishlist not found.'
                    ? incomingError
                    : `We could not find a shared wishlist for code ${incomingWishlistCode}. Double-check the URL or ask the sender for a fresh link.`}
                </p>
                <button
                  type="button"
                  onClick={handleDrawerClose}
                  data-testid="shared-wishlist-error-dismiss"
                  className="mt-2 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-medium bg-[#1F4D3A] hover:bg-[#173C2D] text-white cursor-pointer"
                >
                  <span>Return to catalog</span>
                </button>
              </div>
            ) : (
              <div data-testid="shared-wishlist-viewer" className="space-y-4">
                <div className="p-4 rounded-2xl bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1F4D3A]/20 dark:border-[#7AC4A4]/25 space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-[#1F4D3A] dark:text-[#7AC4A4]">
                        Shared Wishlist Snapshot
                      </p>
                      <h3 className="mt-0.5 font-editorial text-xl text-[#1C1B18] dark:text-[#F5F2EB]">
                        {incomingWishlist.title}
                      </h3>
                      <p className="mt-0.5 text-xs text-[#6B675F] dark:text-[#A7A094]">
                        Shared by{' '}
                        <strong className="font-medium text-[#1C1B18] dark:text-[#F5F2EB]">
                          {incomingWishlist.createdBy}
                        </strong>{' '}
                        <span aria-hidden="true">·</span>{' '}
                        <span className="font-mono">{incomingWishlist.code}</span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const url = buildShareWishlistUrl(window.location.origin, incomingWishlist.code);
                        navigator.clipboard?.writeText(url).catch(() => {});
                        setCopiedIncomingUrl(true);
                        window.setTimeout(() => setCopiedIncomingUrl(false), 1600);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15 text-[#1C1B18] dark:text-[#F5F2EB] hover:bg-[#FAF7F2] dark:hover:bg-[#29241E] cursor-pointer whitespace-nowrap"
                    >
                      {copiedIncomingUrl ? (
                        <Check className="w-3 h-3 text-[#1F4D3A] dark:text-[#7AC4A4]" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      <span>{copiedIncomingUrl ? 'Copied' : 'Copy link'}</span>
                    </button>
                  </div>

                  <div className="pt-2 border-t border-[#1C1B18]/8 dark:border-[#F5F2EB]/10 flex items-center justify-between text-xs tabular-nums">
                    <span className="text-[#6B675F] dark:text-[#A7A094]">
                      {incomingProducts.length}{' '}
                      {incomingProducts.length === 1 ? 'saved piece' : 'saved pieces'}
                    </span>
                    <span className="font-semibold text-sm text-[#1C1B18] dark:text-[#F5F2EB]">
                      Est. value {formatINR(incomingTotalValue)}
                    </span>
                  </div>
                </div>

                {/* Shared Wishlist Products */}
                <div className="space-y-3">
                  {incomingProducts.map((product) => (
                    <div
                      key={product.id}
                      data-testid="shared-wishlist-item"
                      className="flex gap-3.5 p-3.5 rounded-2xl bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/8 dark:border-[#F5F2EB]/10"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onDismissIncomingWishlist();
                          onClose();
                          onSelectProduct(product);
                        }}
                        className="w-20 aspect-[4/3] rounded-xl overflow-hidden shrink-0 bg-[#EFE9DD] dark:bg-[#24201A] cursor-pointer"
                      >
                        <SafeImage
                          src={product.image}
                          alt={product.title}
                          className="w-full h-full object-cover"
                        />
                      </button>
                      <div className="flex-1 min-w-0">
                        <button
                          type="button"
                          onClick={() => {
                            onDismissIncomingWishlist();
                            onClose();
                            onSelectProduct(product);
                          }}
                          className="text-left font-editorial text-sm font-medium text-[#1C1B18] dark:text-[#F5F2EB] hover:text-[#1F4D3A] dark:hover:text-[#F2A93B] truncate block w-full cursor-pointer"
                        >
                          {product.title}
                        </button>
                        <p className="mt-0.5 text-[11px] text-[#6B675F] dark:text-[#A7A094] tabular-nums">
                          {product.category} <span aria-hidden="true">·</span> Truth{' '}
                          {product.reviewTruth.truthScore}/100 <span aria-hidden="true">·</span>{' '}
                          {product.priceSignal.verdict}
                        </p>
                        <div className="mt-2 flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold tabular-nums text-[#1C1B18] dark:text-[#F5F2EB]">
                            {formatINR(product.price)}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              onAddToCart(product, product.variants[0]?.id ?? 'default')
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-[#FAF7F2] dark:bg-[#29241E] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15 text-[#1C1B18] dark:text-[#F5F2EB] hover:border-[#1F4D3A] cursor-pointer"
                          >
                            <ShoppingBag className="w-3 h-3" aria-hidden="true" />
                            <span>Add to cart</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Recipient Actions */}
                <div className="p-4 rounded-2xl bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/10 dark:border-[#F5F2EB]/10 space-y-2.5">
                  <button
                    type="button"
                    data-testid="shared-wishlist-merge-btn"
                    onClick={() => {
                      onMergeSharedWishlist(
                        incomingProducts.map((p) => p.id),
                        incomingWishlist.title
                      );
                      onDismissIncomingWishlist();
                      setMode('share');
                    }}
                    className="w-full py-2.5 px-4 rounded-xl text-xs font-medium bg-[#1F4D3A] hover:bg-[#173C2D] text-white transition-colors cursor-pointer"
                  >
                    Save all {incomingProducts.length}{' '}
                    {incomingProducts.length === 1 ? 'item' : 'items'} to my wishlist
                  </button>
                  <button
                    type="button"
                    data-testid="shared-wishlist-add-all-cart-btn"
                    onClick={() => {
                      onAddMultipleToCart(
                        incomingProducts.map((p) => ({
                          product: p,
                          variantId: p.variants[0]?.id ?? 'default',
                        }))
                      );
                      onDismissIncomingWishlist();
                      onClose();
                    }}
                    className="w-full py-2 px-3 rounded-xl text-xs font-medium border border-[#1C1B18]/15 dark:border-[#F5F2EB]/18 text-[#1C1B18] dark:text-[#F5F2EB] hover:bg-[#FAF7F2] dark:hover:bg-[#29241E] transition-colors cursor-pointer"
                  >
                    Add all {incomingProducts.length} items to my cart
                  </button>
                  <button
                    type="button"
                    onClick={handleDrawerClose}
                    className="w-full pt-1 text-[11px] text-[#6B675F] dark:text-[#A7A094] hover:text-[#1C1B18] dark:hover:text-[#F5F2EB] cursor-pointer"
                  >
                    Dismiss shared list &amp; browse catalog
                  </button>
                </div>
              </div>
            )
          ) : savedProducts.length === 0 ? (
            <div className="py-16 text-center space-y-2">
              <Heart className="w-7 h-7 text-[#6B675F] dark:text-[#A7A094] mx-auto" aria-hidden="true" />
              <p className="font-editorial text-xl text-[#1C1B18] dark:text-[#F5F2EB]">
                Your wishlist is empty.
              </p>
              <p className="text-sm text-[#6B675F] dark:text-[#A7A094]">
                Tap the heart icon on any product in the catalog to save it and create a shareable link.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Shareable Wishlist Link Card */}
              <AnimatePresence>
                <motion.div
                  key="share-wishlist-panel"
                  data-testid="share-wishlist-panel"
                  initial={prefersReduced ? false : { opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.18 }}
                  className="p-4 rounded-2xl bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1F4D3A]/22 dark:border-[#7AC4A4]/25 shadow-[0_12px_32px_-20px_rgba(28,27,24,0.2)] space-y-3"
                >
                  <div className="flex items-start gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-[#E8715A]/14 dark:bg-[#E8715A]/20 flex items-center justify-center text-[#C84A32] dark:text-[#F59D8C] shrink-0">
                      <Link2 className="w-4 h-4" aria-hidden="true" />
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-[#1C1B18] dark:text-[#F5F2EB]">
                        Shareable Wishlist Link
                      </p>
                      <p className="text-[11px] text-[#6B675F] dark:text-[#A7A094] tabular-nums">
                        Anyone with this link can view your {savedProducts.length} saved{' '}
                        {savedProducts.length === 1 ? 'piece' : 'pieces'} ({formatINR(savedTotalValue)})
                      </p>
                    </div>
                  </div>

                  {/* Customizable title + creator */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div className="sm:col-span-2">
                      <label htmlFor="share-wishlist-title-input" className="sr-only">
                        Wishlist title
                      </label>
                      <input
                        id="share-wishlist-title-input"
                        type="text"
                        value={wishlistTitle}
                        onChange={(e) => setWishlistTitle(e.target.value)}
                        placeholder="Wishlist title (e.g. Birthday Gift Ideas)"
                        maxLength={80}
                        className="w-full px-3 py-2 text-xs rounded-xl bg-[#FAF7F2] dark:bg-[#14120F] border border-[#1C1B18]/10 dark:border-[#F5F2EB]/12 text-[#1C1B18] dark:text-[#F5F2EB] focus:outline-none focus:border-[#1F4D3A]"
                      />
                    </div>
                    <div>
                      <label htmlFor="share-wishlist-author-input" className="sr-only">
                        Your name
                      </label>
                      <input
                        id="share-wishlist-author-input"
                        type="text"
                        value={creatorName}
                        onChange={(e) => setCreatorName(e.target.value)}
                        placeholder="Your name"
                        maxLength={40}
                        className="w-full px-3 py-2 text-xs rounded-xl bg-[#FAF7F2] dark:bg-[#14120F] border border-[#1C1B18]/10 dark:border-[#F5F2EB]/12 text-[#1C1B18] dark:text-[#F5F2EB] focus:outline-none focus:border-[#1F4D3A]"
                      />
                    </div>
                  </div>

                  {shareError && (
                    <p
                      role="alert"
                      className="text-xs text-[#B83B24] dark:text-[#F59D8C] flex items-center gap-1.5"
                    >
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{shareError}</span>
                    </p>
                  )}

                  {generating && !generatedUrl && (
                    <div className="flex items-center gap-2 text-xs text-[#6B675F] dark:text-[#A7A094] py-1">
                      <Loader2
                        className={`w-3.5 h-3.5 text-[#1F4D3A] dark:text-[#7AC4A4] ${
                          prefersReduced ? '' : 'animate-spin'
                        }`}
                        aria-hidden="true"
                      />
                      <span>Generating unique shareable wishlist URL…</span>
                    </div>
                  )}

                  {generatedUrl && generatedCode && (
                    <div className="space-y-2.5">
                      <div className="flex items-center gap-1.5">
                        <label htmlFor="share-wishlist-url-field" className="sr-only">
                          Unique shareable wishlist URL
                        </label>
                        <input
                          id="share-wishlist-url-field"
                          data-testid="share-wishlist-url-input"
                          type="text"
                          readOnly
                          value={generatedUrl}
                          onFocus={(e) => e.currentTarget.select()}
                          className="flex-1 px-3 py-2 text-xs font-mono rounded-xl bg-[#FAF7F2] dark:bg-[#14120F] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15 text-[#1C1B18] dark:text-[#F5F2EB] focus:outline-none focus:border-[#1F4D3A]"
                        />
                        <button
                          type="button"
                          onClick={handleCopyGeneratedUrl}
                          data-testid="copy-wishlist-url-btn"
                          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                            copiedUrl
                              ? 'bg-[#1F4D3A] text-white'
                              : 'bg-[#1C1B18] dark:bg-[#F5F2EB] text-[#FAF7F2] dark:text-[#14120F] hover:opacity-90'
                          }`}
                        >
                          {copiedUrl ? (
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          <span>{copiedUrl ? 'Copied' : 'Copy link'}</span>
                        </button>
                      </div>

                      {isLinkStale && (
                        <div
                          data-testid="share-wishlist-stale-banner"
                          className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#F2A93B]/14 border border-[#F2A93B]/35 text-[11px] text-[#8A5300] dark:text-[#F2A93B]"
                        >
                          <span>Your wishlist changed since this link was created.</span>
                          <button
                            type="button"
                            onClick={() => void handleGenerateShareUrl()}
                            disabled={generating}
                            data-testid="refresh-wishlist-url-btn"
                            className="inline-flex items-center gap-1 font-semibold underline underline-offset-2 cursor-pointer whitespace-nowrap"
                          >
                            <RefreshCw
                              className={`w-3 h-3 ${
                                generating && !prefersReduced ? 'animate-spin' : ''
                              }`}
                              aria-hidden="true"
                            />
                            <span>Update link</span>
                          </button>
                        </div>
                      )}

                      <div className="flex items-center justify-between text-[11px] text-[#6B675F] dark:text-[#A7A094]">
                        <span className="font-mono">Code: {generatedCode}</span>
                        <button
                          type="button"
                          onClick={() => void handleGenerateShareUrl()}
                          disabled={generating}
                          className="hover:text-[#1C1B18] dark:hover:text-[#F5F2EB] underline underline-offset-2 cursor-pointer"
                        >
                          Generate new link
                        </button>
                      </div>
                    </div>
                  )}
                </motion.div>
              </AnimatePresence>

              {/* Saved Products Included in the Shared Link */}
              <div className="space-y-3">
                <p className="text-xs font-medium text-[#6B675F] dark:text-[#A7A094]">
                  Included saved products ({savedProducts.length})
                </p>
                {savedProducts.map((product) => (
                  <div
                    key={product.id}
                    className="flex gap-3.5 p-3.5 rounded-2xl bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/8 dark:border-[#F5F2EB]/10"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onSelectProduct(product);
                      }}
                      className="w-20 aspect-[4/3] rounded-xl overflow-hidden shrink-0 bg-[#EFE9DD] dark:bg-[#24201A] cursor-pointer"
                    >
                      <SafeImage
                        src={product.image}
                        alt={product.title}
                        className="w-full h-full object-cover"
                      />
                    </button>
                    <div className="flex-1 min-w-0">
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onSelectProduct(product);
                        }}
                        className="text-left font-editorial text-sm font-medium text-[#1C1B18] dark:text-[#F5F2EB] hover:text-[#1F4D3A] dark:hover:text-[#F2A93B] truncate block w-full cursor-pointer"
                      >
                        {product.title}
                      </button>
                      <p className="mt-0.5 text-xs text-[#6B675F] dark:text-[#A7A094] tabular-nums">
                        {formatINR(product.price)} <span aria-hidden="true">·</span> Truth{' '}
                        {product.reviewTruth.truthScore}/100
                      </p>
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onAddToCart(product, product.variants[0]?.id ?? 'default')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-[#1F4D3A] hover:bg-[#173C2D] text-white cursor-pointer"
                        >
                          <ShoppingBag className="w-3 h-3" aria-hidden="true" />
                          <span>Add to cart</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleWishlist(product.id)}
                          aria-label={`Remove ${product.title} from wishlist`}
                          className="p-1.5 text-[#6B675F] hover:text-[#E8715A] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
