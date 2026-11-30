import { useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  AlertCircle,
  Check,
  Copy,
  Link2,
  Loader2,
  RefreshCw,
  Share2,
  ShoppingBag,
  Users,
  X,
} from 'lucide-react';
import { formatINR, type EnrichedProduct } from '../lib/api.ts';
import { calculateCartTotals } from '../lib/commerce.ts';
import type { SharedCart } from '../types/commerce.ts';
import { SafeImage } from './SafeImage.tsx';

interface ShareCartLinkBoxProps {
  open: boolean;
  shareUrl: string | null;
  shareCode: string | null;
  shareTitle: string;
  onChangeShareTitle: (title: string) => void;
  itemCount: number;
  grandTotal: number;
  isGenerating: boolean;
  isStale: boolean;
  error: string | null;
  onGenerate: () => void;
  onCopy: () => void;
  copied: boolean;
  onClose: () => void;
  onOpenCollaborativeTab: () => void;
}

export function ShareCartLinkBox({
  open,
  shareUrl,
  shareCode,
  shareTitle,
  onChangeShareTitle,
  itemCount,
  grandTotal,
  isGenerating,
  isStale,
  error,
  onGenerate,
  onCopy,
  copied,
  onClose,
  onOpenCollaborativeTab,
}: ShareCartLinkBoxProps) {
  const prefersReduced = useReducedMotion();

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="share-cart-panel"
          data-testid="share-cart-panel"
          initial={prefersReduced ? false : { opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -4 }}
          transition={{ duration: 0.18 }}
          className="p-4 rounded-2xl bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1F4D3A]/22 dark:border-[#7AC4A4]/25 shadow-[0_12px_32px_-20px_rgba(28,27,24,0.2)] space-y-3"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-[#1F4D3A]/10 dark:bg-[#7AC4A4]/15 flex items-center justify-center text-[#1F4D3A] dark:text-[#7AC4A4] shrink-0">
                <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
              </div>
              <div>
                <p className="text-xs font-semibold text-[#1C1B18] dark:text-[#F5F2EB]">
                  Shareable Cart Link
                </p>
                <p className="text-[11px] text-[#6B675F] dark:text-[#A7A094] tabular-nums">
                  Anyone with this link can view your {itemCount}{' '}
                  {itemCount === 1 ? 'item' : 'items'} ({formatINR(grandTotal)})
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close share cart panel"
              className="p-1 rounded-lg text-[#6B675F] dark:text-[#A7A094] hover:text-[#1C1B18] dark:hover:text-[#F5F2EB] cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Optional custom cart label */}
          <div className="flex items-center gap-2">
            <label htmlFor="share-cart-title-input" className="sr-only">
              Shared cart title
            </label>
            <input
              id="share-cart-title-input"
              type="text"
              value={shareTitle}
              onChange={(e) => onChangeShareTitle(e.target.value)}
              placeholder="Name this cart (e.g. Dad’s Birthday Picks)"
              maxLength={80}
              className="flex-1 px-3 py-2 text-xs rounded-xl bg-[#FAF7F2] dark:bg-[#14120F] border border-[#1C1B18]/10 dark:border-[#F5F2EB]/12 text-[#1C1B18] dark:text-[#F5F2EB] focus:outline-none focus:border-[#1F4D3A]"
            />
            {!shareUrl && (
              <button
                type="button"
                onClick={onGenerate}
                disabled={isGenerating}
                data-testid="generate-share-url-btn"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium bg-[#1F4D3A] hover:bg-[#173C2D] disabled:opacity-60 text-white transition-colors cursor-pointer whitespace-nowrap"
              >
                {isGenerating ? (
                  <Loader2 className={`w-3.5 h-3.5 ${prefersReduced ? '' : 'animate-spin'}`} aria-hidden="true" />
                ) : (
                  <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>{isGenerating ? 'Creating…' : 'Create link'}</span>
              </button>
            )}
          </div>

          {error && (
            <p role="alert" className="text-xs text-[#B83B24] dark:text-[#F59D8C] flex items-center gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </p>
          )}

          {isGenerating && !shareUrl && (
            <div className="flex items-center gap-2 text-xs text-[#6B675F] dark:text-[#A7A094] py-1">
              <Loader2 className={`w-3.5 h-3.5 text-[#1F4D3A] dark:text-[#7AC4A4] ${prefersReduced ? '' : 'animate-spin'}`} aria-hidden="true" />
              <span>Generating unique shareable URL…</span>
            </div>
          )}

          {shareUrl && shareCode && (
            <div className="space-y-2.5">
              <div className="flex items-center gap-1.5">
                <label htmlFor="share-cart-url-field" className="sr-only">
                  Unique shareable cart URL
                </label>
                <input
                  id="share-cart-url-field"
                  data-testid="share-cart-url-input"
                  type="text"
                  readOnly
                  value={shareUrl}
                  onFocus={(e) => e.currentTarget.select()}
                  className="flex-1 px-3 py-2 text-xs font-mono rounded-xl bg-[#FAF7F2] dark:bg-[#14120F] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15 text-[#1C1B18] dark:text-[#F5F2EB] focus:outline-none focus:border-[#1F4D3A]"
                />
                <button
                  type="button"
                  onClick={onCopy}
                  data-testid="copy-share-url-btn"
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    copied
                      ? 'bg-[#1F4D3A] text-white'
                      : 'bg-[#1C1B18] dark:bg-[#F5F2EB] text-[#FAF7F2] dark:text-[#14120F] hover:opacity-90'
                  }`}
                >
                  {copied ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
                  <span>{copied ? 'Copied' : 'Copy link'}</span>
                </button>
              </div>

              {isStale && (
                <div
                  data-testid="share-cart-stale-banner"
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#F2A93B]/14 border border-[#F2A93B]/35 text-[11px] text-[#8A5300] dark:text-[#F2A93B]"
                >
                  <span>Your bag changed since this link was generated.</span>
                  <button
                    type="button"
                    onClick={onGenerate}
                    disabled={isGenerating}
                    data-testid="refresh-share-url-btn"
                    className="inline-flex items-center gap-1 font-semibold underline underline-offset-2 cursor-pointer whitespace-nowrap"
                  >
                    <RefreshCw className={`w-3 h-3 ${isGenerating && !prefersReduced ? 'animate-spin' : ''}`} aria-hidden="true" />
                    <span>Update link</span>
                  </button>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-[#6B675F] dark:text-[#A7A094]">
                <span className="font-mono">Code: {shareCode}</span>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={onGenerate}
                    disabled={isGenerating}
                    className="hover:text-[#1C1B18] dark:hover:text-[#F5F2EB] underline underline-offset-2 cursor-pointer"
                  >
                    New link
                  </button>
                  <button
                    type="button"
                    onClick={onOpenCollaborativeTab}
                    className="inline-flex items-center gap-1 font-medium text-[#1F4D3A] dark:text-[#7AC4A4] hover:underline underline-offset-2 cursor-pointer"
                  >
                    <Users className="w-3 h-3" aria-hidden="true" />
                    <span>Vote &amp; split</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

interface SharedCartLinkViewerProps {
  code: string;
  loading: boolean;
  error: string | null;
  sharedCart: SharedCart | null;
  products: EnrichedProduct[];
  shareUrl: string;
  onMergeIntoBag: () => void;
  onReplaceBag: () => void;
  onOpenCollaborative: () => void;
  onDismiss: () => void;
}

export function SharedCartLinkViewer({
  code,
  loading,
  error,
  sharedCart,
  products,
  shareUrl,
  onMergeIntoBag,
  onReplaceBag,
  onOpenCollaborative,
  onDismiss,
}: SharedCartLinkViewerProps) {
  const [copiedUrl, setCopiedUrl] = useState(false);

  if (loading || (sharedCart && products.length === 0)) {
    return (
      <div data-testid="shared-cart-loading" className="py-12 space-y-4">
        <div className="h-4 w-36 rounded bg-[#EFE9DD] dark:bg-[#24201A] animate-pulse" />
        <div className="h-7 w-2/3 rounded bg-[#EFE9DD] dark:bg-[#24201A] animate-pulse" />
        {[0, 1].map((idx) => (
          <div
            key={idx}
            className="h-24 rounded-2xl bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/8 dark:border-[#F5F2EB]/10 animate-pulse"
          />
        ))}
      </div>
    );
  }

  if (error || !sharedCart) {
    return (
      <div
        data-testid="shared-cart-error"
        role="alert"
        className="py-10 px-5 rounded-2xl bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#E8715A]/35 text-center space-y-3"
      >
        <AlertCircle className="w-7 h-7 text-[#C84A32] dark:text-[#F59D8C] mx-auto" aria-hidden="true" />
        <h3 className="font-editorial text-xl text-[#1C1B18] dark:text-[#F5F2EB]">
          Shared cart not found
        </h3>
        <p className="text-xs leading-relaxed text-[#6B675F] dark:text-[#A7A094]">
          {error && error.toLowerCase() !== 'shared cart not found.'
            ? error
            : `We could not find a shared cart for code ${code}. Double-check the URL or ask the sender to generate a fresh link.`}
        </p>
        <button
          type="button"
          onClick={onDismiss}
          data-testid="shared-cart-error-dismiss"
          className="mt-2 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-medium bg-[#1F4D3A] hover:bg-[#173C2D] text-white cursor-pointer"
        >
          <ShoppingBag className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Return to my bag</span>
        </button>
      </div>
    );
  }

  const resolvedSharedLines = sharedCart.items
    .map((item) => {
      const product = products.find((p) => p.id === item.productId);
      if (!product) return null;
      const variant = product.variants.find((v) => v.id === item.variantId) ?? product.variants[0];
      return {
        item,
        product,
        variant,
        variantPriceDelta: variant?.priceDelta ?? 0,
        quantity: item.quantity,
      };
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x));

  const sharedTotals = calculateCartTotals(resolvedSharedLines);
  const totalUnitCount = resolvedSharedLines.reduce((sum, line) => sum + line.quantity, 0);

  return (
    <div data-testid="shared-cart-viewer" className="space-y-4">
      <div className="p-4 rounded-2xl bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1F4D3A]/20 dark:border-[#7AC4A4]/25 space-y-2.5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#1F4D3A] dark:text-[#7AC4A4]">
              Shared Cart Snapshot
            </p>
            <h3 className="mt-0.5 font-editorial text-xl text-[#1C1B18] dark:text-[#F5F2EB]">
              {sharedCart.title}
            </h3>
            <p className="mt-0.5 text-xs text-[#6B675F] dark:text-[#A7A094]">
              Shared by <strong className="font-medium text-[#1C1B18] dark:text-[#F5F2EB]">{sharedCart.createdBy}</strong>{' '}
              <span aria-hidden="true">·</span> <span className="font-mono">{sharedCart.code}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(shareUrl).catch(() => {});
              setCopiedUrl(true);
              window.setTimeout(() => setCopiedUrl(false), 1600);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15 text-[#1C1B18] dark:text-[#F5F2EB] hover:bg-[#FAF7F2] dark:hover:bg-[#29241E] cursor-pointer whitespace-nowrap"
          >
            {copiedUrl ? <Check className="w-3 h-3 text-[#1F4D3A] dark:text-[#7AC4A4]" /> : <Copy className="w-3 h-3" />}
            <span>{copiedUrl ? 'Copied' : 'Copy link'}</span>
          </button>
        </div>

        <div className="pt-2 border-t border-[#1C1B18]/8 dark:border-[#F5F2EB]/10 flex items-center justify-between text-xs tabular-nums">
          <span className="text-[#6B675F] dark:text-[#A7A094]">
            {totalUnitCount} {totalUnitCount === 1 ? 'item' : 'items'} in shared cart
          </span>
          <span className="font-semibold text-sm text-[#1C1B18] dark:text-[#F5F2EB]">
            Est. total {formatINR(sharedTotals.grandTotal)}
          </span>
        </div>
      </div>

      {/* Shared Item List */}
      <div className="space-y-3">
        {resolvedSharedLines.map(({ item, product, variant, variantPriceDelta }) => {
          const unitPrice = product.price + variantPriceDelta;
          return (
            <div
              key={`${item.productId}-${item.variantId}`}
              data-testid="shared-cart-item"
              className="flex gap-3.5 p-3.5 rounded-2xl bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/8 dark:border-[#F5F2EB]/10"
            >
              <div className="w-20 aspect-[4/3] rounded-xl overflow-hidden shrink-0 bg-[#EFE9DD] dark:bg-[#24201A]">
                <SafeImage src={product.image} alt={product.title} className="w-full h-full object-cover" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-editorial text-sm font-medium text-[#1C1B18] dark:text-[#F5F2EB] truncate">
                  {product.title}
                </p>
                <p className="mt-0.5 text-xs text-[#6B675F] dark:text-[#A7A094]">
                  {variant?.label} <span aria-hidden="true">·</span> Qty {item.quantity}
                </p>
                <p className="mt-1.5 text-xs font-semibold tabular-nums text-[#1C1B18] dark:text-[#F5F2EB]">
                  {formatINR(unitPrice * item.quantity)}
                  {item.quantity > 1 && (
                    <span className="font-normal text-[#6B675F] dark:text-[#A7A094]">
                      {' '}
                      ({formatINR(unitPrice)} each)
                    </span>
                  )}
                </p>
              </div>
            </div>
          );
        })}
      </div>

      {/* Recipient Actions */}
      <div className="p-4 rounded-2xl bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/10 dark:border-[#F5F2EB]/10 space-y-2.5">
        <button
          type="button"
          onClick={onMergeIntoBag}
          data-testid="shared-cart-merge-btn"
          className="w-full py-2.5 px-4 rounded-xl text-xs font-medium bg-[#1F4D3A] hover:bg-[#173C2D] text-white transition-colors cursor-pointer"
        >
          Add all {totalUnitCount} {totalUnitCount === 1 ? 'item' : 'items'} to my bag
        </button>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onReplaceBag}
            data-testid="shared-cart-replace-btn"
            className="py-2 px-3 rounded-xl text-xs font-medium border border-[#1C1B18]/15 dark:border-[#F5F2EB]/18 text-[#1C1B18] dark:text-[#F5F2EB] hover:bg-[#FAF7F2] dark:hover:bg-[#29241E] transition-colors cursor-pointer"
          >
            Replace my bag
          </button>
          <button
            type="button"
            onClick={onOpenCollaborative}
            className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-medium border border-[#1C1B18]/15 dark:border-[#F5F2EB]/18 text-[#1C1B18] dark:text-[#F5F2EB] hover:bg-[#FAF7F2] dark:hover:bg-[#29241E] transition-colors cursor-pointer"
          >
            <Users className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Vote &amp; split</span>
          </button>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          className="w-full pt-1 text-[11px] text-[#6B675F] dark:text-[#A7A094] hover:text-[#1C1B18] dark:hover:text-[#F5F2EB] cursor-pointer"
        >
          Dismiss shared preview &amp; view my bag
        </button>
      </div>
    </div>
  );
}
