import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Copy,
  Minus,
  Plus,
  Share2,
  ShieldCheck,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { apiFetch, formatINR, type EnrichedProduct } from '../lib/api.ts';
import {
  estimateSmartArrival,
  type ArrivalEstimationItemInput,
  type SmartArrivalEstimate,
} from '../lib/arrivalEstimation.ts';
import { calculateCartTotals, calculateSplitPayments } from '../lib/commerce.ts';
import { buildShareCartUrl, computeCartFingerprint } from '../lib/shareCart.ts';
import type { CartItem, OrderRecord, SharedCart } from '../types/commerce.ts';
import { SafeImage } from './SafeImage.tsx';
import { ShareCartLinkBox, SharedCartLinkViewer } from './ShareCartPanel.tsx';
import { SmartArrivalCard } from './SmartArrivalCard.tsx';
import { useToast } from './ToastProvider.tsx';

interface CartDrawerProps {
  open: boolean;
  items: CartItem[];
  products: EnrichedProduct[];
  orders?: OrderRecord[];
  incomingSharedCode?: string | null;
  onDismissIncomingShared?: () => void;
  onClose: () => void;
  onUpdateQty: (productId: string, variantId: string, delta: number) => void;
  onRemoveItem: (productId: string, variantId: string) => void;
  onClearCart: () => void;
  onOrderComplete: (order: OrderRecord) => void;
  onLoadSharedItems: (items: CartItem[]) => void;
  onMergeSharedItems: (items: CartItem[]) => void;
}

export function CartDrawer({
  open,
  items,
  products,
  orders = [],
  incomingSharedCode = null,
  onDismissIncomingShared,
  onClose,
  onUpdateQty,
  onRemoveItem,
  onClearCart,
  onOrderComplete,
  onLoadSharedItems,
  onMergeSharedItems,
}: CartDrawerProps) {
  const { notify } = useToast();
  const [mode, setMode] = useState<'cart' | 'shared' | 'shared_preview' | 'checkout' | 'done'>('cart');
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState('');

  // Shared Cart state
  const [sharedCart, setSharedCart] = useState<SharedCart | null>(null);
  const [shareCodeInput, setShareCodeInput] = useState('STUDY-ROOM-26');
  const [voterName, setVoterName] = useState('Aarav');
  const [splitMode, setSplitMode] = useState<'equal' | 'assigned'>('equal');
  const [copiedCode, setCopiedCode] = useState(false);

  // Share Cart URL generator state (Bag view)
  const [sharePanelOpen, setSharePanelOpen] = useState(false);
  const [shareTitle, setShareTitle] = useState('Aarav’s Kora Bag');
  const [generatedShareUrl, setGeneratedShareUrl] = useState<string | null>(null);
  const [generatedShareCode, setGeneratedShareCode] = useState<string | null>(null);
  const [generatedShareTitle, setGeneratedShareTitle] = useState<string | null>(null);
  const [generatedFingerprint, setGeneratedFingerprint] = useState<string | null>(null);
  const [generatingShare, setGeneratingShare] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);
  const [copiedShareUrl, setCopiedShareUrl] = useState(false);

  // Incoming ?shared=CODE recipient viewer state
  const [incomingSharedCart, setIncomingSharedCart] = useState<SharedCart | null>(null);
  const [loadingIncomingShared, setLoadingIncomingShared] = useState(false);
  const [incomingSharedError, setIncomingSharedError] = useState<string | null>(null);

  // Checkout state
  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [shippingAddress, setShippingAddress] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'upi' | 'card' | 'cod'>('upi');
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [completedOrder, setCompletedOrder] = useState<OrderRecord | null>(null);
  const [completedArrivalSnapshot, setCompletedArrivalSnapshot] = useState<{
    dateRangeLabel: string;
    confidence: number;
  } | null>(null);
  const [serverArrivalEstimate, setServerArrivalEstimate] = useState<SmartArrivalEstimate | null>(null);
  const [syncingArrival, setSyncingArrival] = useState(false);

  const resolvedLines = useMemo(() => {
    return items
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
  }, [items, products]);

  const totals = useMemo(
    () => calculateCartTotals(resolvedLines, appliedCoupon),
    [resolvedLines, appliedCoupon]
  );

  // Instant deterministic Smart Arrival Estimation from loaded seller & order history
  const localArrivalEstimate = useMemo<SmartArrivalEstimate>(() => {
    const arrivalItems: ArrivalEstimationItemInput[] = resolvedLines.map(({ product, variant }) => ({
      productId: product.id,
      title: product.title,
      category: product.category,
      sellerId: product.sellerId,
      sellerName: product.seller.name,
      sellerLocation: product.seller.location,
      sellerFulfillmentRate: product.seller.fulfillmentRate,
      sellerBadge: product.seller.badge,
      stock: variant?.stock,
    }));
    return estimateSmartArrival({
      items: arrivalItems,
      shippingAddress,
      paymentMethod,
      historicalOrders: orders,
    });
  }, [resolvedLines, shippingAddress, paymentMethod, orders]);

  // Sync with backend fulfillment endpoint whenever cart, address, or payment method changes in checkout
  useEffect(() => {
    if (!open || items.length === 0) {
      setServerArrivalEstimate(null);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setSyncingArrival(true);
      try {
        const res = await apiFetch<{ estimate: SmartArrivalEstimate }>(
          '/api/checkout/arrival-estimate',
          {
            method: 'POST',
            body: JSON.stringify({
              items: items.map((i) => ({
                productId: i.productId,
                variantId: i.variantId,
                quantity: i.quantity,
              })),
              shippingAddress,
              paymentMethod,
            }),
          }
        );
        if (!cancelled) {
          setServerArrivalEstimate(res.estimate);
        }
      } catch {
        // Keep instant local estimate as seamless fallback
      } finally {
        if (!cancelled) setSyncingArrival(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, items, shippingAddress, paymentMethod]);

  const arrivalEstimate = serverArrivalEstimate ?? localArrivalEstimate;
  const currentCartFingerprint = useMemo(() => computeCartFingerprint(items), [items]);
  const isShareLinkStale = Boolean(
    generatedShareUrl &&
      ((generatedFingerprint && generatedFingerprint !== currentCartFingerprint) ||
        (generatedShareTitle !== null && generatedShareTitle !== shareTitle.trim()))
  );

  // Auto-load incoming shared cart whenever the user arrives via a /?shared=CODE link
  useEffect(() => {
    if (!open || !incomingSharedCode) return;

    let cancelled = false;
    setMode('shared_preview');
    setLoadingIncomingShared(true);
    setIncomingSharedError(null);

    apiFetch<{ sharedCart: SharedCart }>(
      `/api/shared-carts/${encodeURIComponent(incomingSharedCode)}`
    )
      .then((data) => {
        if (cancelled) return;
        setIncomingSharedCart(data.sharedCart);
        setSharedCart(data.sharedCart);
        setShareCodeInput(data.sharedCart.code);
        setSplitMode(data.sharedCart.splitMode);
      })
      .catch((err) => {
        if (cancelled) return;
        setIncomingSharedCart(null);
        setIncomingSharedError(
          err instanceof Error
            ? err.message
            : `Shared cart ${incomingSharedCode} could not be found.`
        );
      })
      .finally(() => {
        if (!cancelled) setLoadingIncomingShared(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, incomingSharedCode]);

  const handleGenerateShareUrl = useCallback(async () => {
    if (items.length === 0) return;
    setGeneratingShare(true);
    setShareError(null);
    setCopiedShareUrl(false);

    try {
      const cleanTitle = shareTitle.trim().length >= 2 ? shareTitle.trim() : `${voterName || 'My'}’s Kora Cart`;
      const data = await apiFetch<{ sharedCart: SharedCart }>('/api/shared-carts', {
        method: 'POST',
        body: JSON.stringify({
          title: cleanTitle,
          createdBy: voterName.trim() || 'Aarav',
          participants: [voterName.trim() || 'Aarav', 'Meera', 'Rohan'],
          items: items.map((i) => ({
            productId: i.productId,
            variantId: i.variantId,
            quantity: i.quantity,
          })),
          splitMode,
        }),
      });

      const url = buildShareCartUrl(window.location.origin, data.sharedCart.code);
      setSharedCart(data.sharedCart);
      setShareCodeInput(data.sharedCart.code);
      setGeneratedShareCode(data.sharedCart.code);
      setGeneratedShareUrl(url);
      setGeneratedShareTitle(cleanTitle);
      setGeneratedFingerprint(computeCartFingerprint(items));
    } catch (err) {
      setShareError(err instanceof Error ? err.message : 'Unable to generate shareable cart link.');
    } finally {
      setGeneratingShare(false);
    }
  }, [items, shareTitle, splitMode, voterName]);

  const handleOpenSharePanel = () => {
    const nextOpen = !sharePanelOpen;
    setSharePanelOpen(nextOpen);
    if (nextOpen && (!generatedShareUrl || isShareLinkStale)) {
      void handleGenerateShareUrl();
    }
  };

  const handleCopyShareUrl = () => {
    if (!generatedShareUrl) return;
    navigator.clipboard?.writeText(generatedShareUrl).catch(() => {});
    setCopiedShareUrl(true);
    notify({
      id: 'share-cart-copied',
      variant: 'info',
      title: 'Shareable cart link copied',
      description: `Anyone with this link can view your ${items.reduce((s, i) => s + i.quantity, 0)} cart items.`,
    });
    window.setTimeout(() => setCopiedShareUrl(false), 1800);
  };

  if (!open) return null;

  const handleCreateSharedCart = async () => {
    if (items.length === 0) return;
    const data = await apiFetch<{ sharedCart: SharedCart }>('/api/shared-carts', {
      method: 'POST',
      body: JSON.stringify({
        title: `${voterName || 'Family'}’s Kora Cart`,
        createdBy: voterName || 'Aarav',
        participants: [voterName || 'Aarav', 'Meera', 'Rohan'],
        items,
        splitMode,
      }),
    });
    setSharedCart(data.sharedCart);
    setShareCodeInput(data.sharedCart.code);
    setGeneratedShareCode(data.sharedCart.code);
    setGeneratedShareUrl(buildShareCartUrl(window.location.origin, data.sharedCart.code));
    setGeneratedFingerprint(computeCartFingerprint(items));
  };

  const handleLoadSharedCart = async (codeToLoad: string) => {
    try {
      const data = await apiFetch<{ sharedCart: SharedCart }>(`/api/shared-carts/${encodeURIComponent(codeToLoad.trim())}`);
      setSharedCart(data.sharedCart);
      setSplitMode(data.sharedCart.splitMode);
      onLoadSharedItems(
        data.sharedCart.items.map((i) => ({
          productId: i.productId,
          variantId: i.variantId,
          quantity: i.quantity,
          addedBy: i.addedBy,
        }))
      );
    } catch (err) {
      setCheckoutError(err instanceof Error ? err.message : 'Shared cart code not found.');
    }
  };

  const handleVote = async (productId: string, direction: 'up' | 'down') => {
    if (!sharedCart) return;
    const data = await apiFetch<{ sharedCart: SharedCart }>(`/api/shared-carts/${sharedCart.code}/vote`, {
      method: 'POST',
      body: JSON.stringify({
        productId,
        participant: voterName || 'Aarav',
        direction,
        splitMode,
      }),
    });
    setSharedCart(data.sharedCart);
  };

  const handleCheckout = async (e: FormEvent) => {
    e.preventDefault();
    setCheckoutError(null);
    setSubmitting(true);
    try {
      const idempotencyKey = `web-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const resp = await apiFetch<{ order: OrderRecord }>('/api/checkout', {
        method: 'POST',
        headers: { 'Idempotency-Key': idempotencyKey },
        body: JSON.stringify({
          customerName,
          customerEmail,
          shippingAddress,
          paymentMethod,
          couponCode: totals.couponApplied?.code,
          items,
        }),
      });
      setCompletedOrder(resp.order);
      setCompletedArrivalSnapshot({
        dateRangeLabel: arrivalEstimate.recommendedWindow.dateRangeLabel,
        confidence: arrivalEstimate.recommendedWindow.confidence,
      });
      onOrderComplete(resp.order);
      onClearCart();
      setMode('done');
    } catch (err) {
      setCheckoutError(err instanceof Error ? err.message : 'Checkout failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const sharedSplits = sharedCart
    ? calculateSplitPayments({
        participants: sharedCart.participants,
        grandTotal: totals.grandTotal,
        mode: splitMode,
      })
    : [];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Shopping cart and checkout"
      className="fixed inset-0 z-50 flex justify-end bg-[#14120F]/55"
    >
      <div className="w-full max-w-lg h-full bg-[#FAF7F2] dark:bg-[#14120F] border-l border-[#1C1B18]/12 dark:border-[#F5F2EB]/12 flex flex-col">
        {/* Drawer Header */}
        <div className="px-6 py-4 border-b border-[#1C1B18]/10 dark:border-[#F5F2EB]/10 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMode('cart')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                mode === 'cart'
                  ? 'bg-[#1F4D3A] text-white'
                  : 'text-[#6B675F] dark:text-[#A7A094]'
              }`}
            >
              Bag ({items.reduce((s, i) => s + i.quantity, 0)})
            </button>
            <button
              type="button"
              onClick={() => setMode('shared')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                mode === 'shared' || mode === 'shared_preview'
                  ? 'bg-[#1F4D3A] text-white'
                  : 'text-[#6B675F] dark:text-[#A7A094]'
              }`}
            >
              <Users className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Shared Cart</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              if (mode === 'shared_preview') {
                onDismissIncomingShared?.();
                setMode('cart');
              }
              onClose();
            }}
            aria-label="Close shopping cart"
            className="p-2 rounded-xl hover:bg-[#1C1B18]/8 dark:hover:bg-[#F5F2EB]/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {mode === 'done' && completedOrder && (
            <div className="py-8 space-y-5">
              <div className="flex items-center gap-3 text-[#1F4D3A] dark:text-[#7AC4A4]">
                <CheckCircle2 className="w-7 h-7" aria-hidden="true" />
                <div>
                  <p className="text-xs font-medium">Order {completedOrder.id} Confirmed</p>
                  <h3 className="font-editorial text-2xl text-[#1C1B18] dark:text-[#F5F2EB]">
                    Thank you, {completedOrder.customerName}
                  </h3>
                </div>
              </div>
              <p className="text-sm text-[#6B675F] dark:text-[#A7A094]">
                Your receipt and live courier timeline are now available under <strong>Orders</strong>.
                Payment method: <span className="uppercase">{completedOrder.paymentMethod}</span> (Test Mode).
              </p>
              <div className="p-4 rounded-2xl bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/8 dark:border-[#F5F2EB]/10 text-xs space-y-1.5 tabular-nums">
                <div className="flex justify-between">
                  <span className="text-[#6B675F] dark:text-[#A7A094]">Order total paid</span>
                  <span className="font-semibold text-sm">{formatINR(completedOrder.grandTotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B675F] dark:text-[#A7A094]">Delivery address</span>
                  <span className="text-right max-w-[240px]">{completedOrder.shippingAddress}</span>
                </div>
                {completedArrivalSnapshot && (
                  <div className="flex justify-between">
                    <span className="text-[#6B675F] dark:text-[#A7A094]">Smart arrival window</span>
                    <span className="font-medium text-[#1F4D3A] dark:text-[#7AC4A4]">
                      {completedArrivalSnapshot.dateRangeLabel} ({completedArrivalSnapshot.confidence}% conf.)
                    </span>
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-full py-3 rounded-xl text-sm font-medium bg-[#1F4D3A] text-white cursor-pointer"
              >
                Continue exploring Kora
              </button>
            </div>
          )}

          {mode === 'shared_preview' && incomingSharedCode && (
            <SharedCartLinkViewer
              code={incomingSharedCode}
              loading={loadingIncomingShared}
              error={incomingSharedError}
              sharedCart={incomingSharedCart}
              products={products}
              shareUrl={buildShareCartUrl(window.location.origin, incomingSharedCode)}
              onMergeIntoBag={() => {
                if (!incomingSharedCart) return;
                onMergeSharedItems(
                  incomingSharedCart.items.map((i) => ({
                    productId: i.productId,
                    variantId: i.variantId,
                    quantity: i.quantity,
                    addedBy: i.addedBy,
                  }))
                );
                onDismissIncomingShared?.();
                setMode('cart');
              }}
              onReplaceBag={() => {
                if (!incomingSharedCart) return;
                onLoadSharedItems(
                  incomingSharedCart.items.map((i) => ({
                    productId: i.productId,
                    variantId: i.variantId,
                    quantity: i.quantity,
                    addedBy: i.addedBy,
                  }))
                );
                notify({
                  id: 'shared-cart-replaced',
                  variant: 'cart',
                  title: 'Loaded shared cart into your bag',
                  description: `${incomingSharedCart.title} (${incomingSharedCart.items.length} products)`,
                });
                onDismissIncomingShared?.();
                setMode('cart');
              }}
              onOpenCollaborative={() => setMode('shared')}
              onDismiss={() => {
                onDismissIncomingShared?.();
                setMode('cart');
              }}
            />
          )}

          {mode === 'cart' && (
            <>
              {resolvedLines.length === 0 ? (
                <div className="py-16 text-center">
                  <p className="font-editorial text-xl text-[#1C1B18] dark:text-[#F5F2EB]">
                    Your bag is empty.
                  </p>
                  <p className="mt-2 text-sm text-[#6B675F] dark:text-[#A7A094]">
                    Add items from the catalog or load a family Shared Cart.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Bag Header & Share Cart Action */}
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-xs font-medium text-[#6B675F] dark:text-[#A7A094] tabular-nums">
                      {items.reduce((sum, i) => sum + i.quantity, 0)}{' '}
                      {items.reduce((sum, i) => sum + i.quantity, 0) === 1 ? 'item' : 'items'} ready in your bag
                    </p>
                    <button
                      type="button"
                      data-testid="share-cart-btn"
                      onClick={handleOpenSharePanel}
                      aria-expanded={sharePanelOpen}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                        sharePanelOpen
                          ? 'bg-[#1F4D3A] border-[#1F4D3A] text-white'
                          : 'bg-[#FFFFFF] dark:bg-[#1E1B16] border-[#1F4D3A]/25 dark:border-[#7AC4A4]/30 text-[#1F4D3A] dark:text-[#9FD8BE] hover:bg-[#F2F7F4] dark:hover:bg-[#1A2620]'
                      }`}
                    >
                      <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Share Cart</span>
                    </button>
                  </div>

                  {/* Collapsible Shareable Cart Link Box */}
                  <ShareCartLinkBox
                    open={sharePanelOpen}
                    shareUrl={generatedShareUrl}
                    shareCode={generatedShareCode}
                    shareTitle={shareTitle}
                    onChangeShareTitle={setShareTitle}
                    itemCount={items.reduce((sum, i) => sum + i.quantity, 0)}
                    grandTotal={totals.grandTotal}
                    isGenerating={generatingShare}
                    isStale={isShareLinkStale}
                    error={shareError}
                    onGenerate={() => void handleGenerateShareUrl()}
                    onCopy={handleCopyShareUrl}
                    copied={copiedShareUrl}
                    onClose={() => setSharePanelOpen(false)}
                    onOpenCollaborativeTab={() => {
                      setSharePanelOpen(false);
                      setMode('shared');
                    }}
                  />

                  {resolvedLines.map(({ item, product, variant, variantPriceDelta }) => (
                    <div
                      key={`${item.productId}-${item.variantId}`}
                      className="flex gap-4 p-3.5 rounded-2xl bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/8 dark:border-[#F5F2EB]/10"
                    >
                      <div className="w-20 aspect-[4/3] rounded-xl overflow-hidden shrink-0">
                        <SafeImage src={product.image} alt={product.title} className="w-full h-full object-cover" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="font-editorial text-sm font-medium text-[#1C1B18] dark:text-[#F5F2EB] truncate">
                          {product.title}
                        </p>
                        <p className="text-xs text-[#6B675F] dark:text-[#A7A094]">
                          {variant?.label} · {formatINR(product.price + variantPriceDelta)}
                        </p>
                        <div className="mt-2.5 flex items-center justify-between">
                          <div className="inline-flex items-center gap-2 rounded-lg border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15 px-1.5 py-0.5">
                            <button
                              type="button"
                              onClick={() => onUpdateQty(item.productId, item.variantId, -1)}
                              aria-label={`Decrease quantity of ${product.title}`}
                              className="p-1 cursor-pointer"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className="text-xs font-medium tabular-nums min-w-[18px] text-center">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => onUpdateQty(item.productId, item.variantId, 1)}
                              aria-label={`Increase quantity of ${product.title}`}
                              className="p-1 cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => onRemoveItem(item.productId, item.variantId)}
                            aria-label={`Remove ${product.title} from cart`}
                            className="p-1.5 text-[#6B675F] hover:text-[#E8715A] cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}

                  {/* Coupon Box */}
                  <div className="pt-2">
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={couponInput}
                        onChange={(e) => setCouponInput(e.target.value)}
                        placeholder="Coupon: TRUST10, STUDY500, WELCOME200"
                        aria-label="Coupon code"
                        className="flex-1 px-3.5 py-2 text-xs rounded-xl bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15"
                      />
                      <button
                        type="button"
                        onClick={() => setAppliedCoupon(couponInput)}
                        className="px-4 py-2 rounded-xl text-xs font-medium bg-[#1C1B18] dark:bg-[#F5F2EB] text-[#FAF7F2] dark:text-[#14120F] cursor-pointer"
                      >
                        Apply
                      </button>
                    </div>
                    {totals.couponApplied && (
                      <p className="mt-1.5 text-xs text-[#1F4D3A] dark:text-[#7AC4A4]">
                        Applied {totals.couponApplied.code}: saved {formatINR(totals.discountTotal)}
                      </p>
                    )}
                    {totals.couponError && (
                      <p className="mt-1.5 text-xs text-[#E8715A]">{totals.couponError}</p>
                    )}
                  </div>

                  {/* Compact Smart Arrival Preview in Bag */}
                  <SmartArrivalCard
                    estimate={arrivalEstimate}
                    variant="compact"
                    syncing={syncingArrival}
                    onInspectInCheckout={() => setMode('checkout')}
                  />
                </div>
              )}
            </>
          )}

          {mode === 'shared' && (
            <div className="space-y-5">
              <div>
                <h3 className="font-editorial text-xl text-[#1C1B18] dark:text-[#F5F2EB]">
                  Collaborative Shared Cart
                </h3>
                <p className="mt-1 text-xs text-[#6B675F] dark:text-[#A7A094]">
                  Shop together with family or teammates — vote on items and split the total cleanly.
                </p>
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={voterName}
                  onChange={(e) => setVoterName(e.target.value)}
                  placeholder="Your name"
                  aria-label="Your collaborator name"
                  className="w-32 px-3 py-2 text-xs rounded-xl bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15"
                />
                <input
                  type="text"
                  value={shareCodeInput}
                  onChange={(e) => setShareCodeInput(e.target.value)}
                  placeholder="Code e.g. STUDY-ROOM-26"
                  aria-label="Shared cart code"
                  className="flex-1 px-3 py-2 text-xs font-mono rounded-xl bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15"
                />
                <button
                  type="button"
                  onClick={() => handleLoadSharedCart(shareCodeInput)}
                  className="px-3.5 py-2 rounded-xl text-xs font-medium bg-[#1F4D3A] text-white cursor-pointer"
                >
                  Join
                </button>
              </div>

              {items.length > 0 && !sharedCart && (
                <button
                  type="button"
                  onClick={handleCreateSharedCart}
                  className="w-full py-2.5 rounded-xl text-xs font-medium border border-[#1F4D3A] text-[#1F4D3A] dark:border-[#7AC4A4] dark:text-[#7AC4A4] cursor-pointer"
                >
                  Turn my current bag into a shareable cart link
                </button>
              )}

              {sharedCart && (
                <div className="p-4 rounded-2xl bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/10 dark:border-[#F5F2EB]/10 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-[#1C1B18] dark:text-[#F5F2EB]">{sharedCart.title}</p>
                      <p className="text-xs font-mono text-[#6B675F] dark:text-[#A7A094]">Code: {sharedCart.code}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(`${window.location.origin}/?shared=${sharedCart.code}`).catch(() => {});
                        setCopiedCode(true);
                        window.setTimeout(() => setCopiedCode(false), 1500);
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" aria-hidden="true" />
                      <span>{copiedCode ? 'Copied' : 'Copy link'}</span>
                    </button>
                  </div>

                  {/* Voting List */}
                  <div className="space-y-3">
                    {sharedCart.items.map((ci) => {
                      const prod = products.find((p) => p.id === ci.productId);
                      if (!prod) return null;
                      return (
                        <div key={ci.productId} className="flex items-center justify-between gap-3 text-xs pt-2 border-t border-[#1C1B18]/8 dark:border-[#F5F2EB]/10">
                          <div className="min-w-0">
                            <p className="font-medium text-[#1C1B18] dark:text-[#F5F2EB] truncate">{prod.title}</p>
                            <p className="text-[#6B675F] dark:text-[#A7A094] tabular-nums">
                              {formatINR(prod.price)} · Added by {ci.addedBy}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleVote(ci.productId, 'up')}
                              aria-label={`Upvote ${prod.title}`}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#FAF7F2] dark:bg-[#24201A] cursor-pointer"
                            >
                              <ThumbsUp className="w-3 h-3 text-[#1F4D3A] dark:text-[#7AC4A4]" />
                              <span className="tabular-nums">{ci.votesUp.length}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleVote(ci.productId, 'down')}
                              aria-label={`Downvote ${prod.title}`}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#FAF7F2] dark:bg-[#24201A] cursor-pointer"
                            >
                              <ThumbsDown className="w-3 h-3 text-[#E8715A]" />
                              <span className="tabular-nums">{ci.votesDown.length}</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Split Payment Preview */}
                  <div className="pt-3 border-t border-[#1C1B18]/8 dark:border-[#F5F2EB]/10">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium">Optional split payment</span>
                      <div className="inline-flex gap-1">
                        <button
                          type="button"
                          onClick={() => setSplitMode('equal')}
                          className={`px-2 py-1 rounded ${splitMode === 'equal' ? 'bg-[#1F4D3A] text-white' : ''}`}
                        >
                          Equal split
                        </button>
                        <button
                          type="button"
                          onClick={() => setSplitMode('assigned')}
                          className={`px-2 py-1 rounded ${splitMode === 'assigned' ? 'bg-[#1F4D3A] text-white' : ''}`}
                        >
                          By item
                        </button>
                      </div>
                    </div>
                    <div className="mt-2 space-y-1 text-xs tabular-nums">
                      {sharedSplits.map((s) => (
                        <div key={s.participant} className="flex justify-between text-[#6B675F] dark:text-[#A7A094]">
                          <span>{s.participant}</span>
                          <span className="font-medium text-[#1C1B18] dark:text-[#F5F2EB]">{formatINR(s.amount)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {mode === 'checkout' && (
            <form id="kora-checkout-form" onSubmit={handleCheckout} className="space-y-4">
              {/* Phishing-safe Checkout Shield */}
              <div className="p-3.5 rounded-2xl bg-[#1F4D3A]/8 dark:bg-[#7AC4A4]/10 flex items-start gap-2.5 text-xs">
                <ShieldCheck className="w-4 h-4 text-[#1F4D3A] dark:text-[#7AC4A4] shrink-0 mt-0.5" aria-hidden="true" />
                <p className="text-[#1C1B18] dark:text-[#F5F2EB]">
                  <strong>Phishing-safe verified checkout:</strong> Payments process in tokenized test mode (Razorpay/Stripe compatible). Kora never stores card numbers or asks for OTPs outside payment prompts.
                </p>
              </div>

              <div>
                <label htmlFor="chk-name" className="block text-xs font-medium text-[#6B675F] dark:text-[#A7A094]">
                  Full name
                </label>
                <input
                  id="chk-name"
                  type="text"
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Aarav Sharma"
                  className="mt-1 w-full px-3.5 py-2.5 text-sm rounded-xl bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15"
                />
              </div>

              <div>
                <label htmlFor="chk-email" className="block text-xs font-medium text-[#6B675F] dark:text-[#A7A094]">
                  Email for order tracking & invoice
                </label>
                <input
                  id="chk-email"
                  type="email"
                  required
                  value={customerEmail}
                  onChange={(e) => setCustomerEmail(e.target.value)}
                  placeholder="aarav@example.com"
                  className="mt-1 w-full px-3.5 py-2.5 text-sm rounded-xl bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15"
                />
              </div>

              <div>
                <label htmlFor="chk-addr" className="block text-xs font-medium text-[#6B675F] dark:text-[#A7A094]">
                  Delivery address & PIN code
                </label>
                <textarea
                  id="chk-addr"
                  rows={2}
                  required
                  minLength={8}
                  value={shippingAddress}
                  onChange={(e) => setShippingAddress(e.target.value)}
                  placeholder="42 Indiranagar 100ft Road, Bengaluru 560038"
                  className="mt-1 w-full px-3.5 py-2.5 text-sm rounded-xl bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15"
                />
              </div>

              <div>
                <p className="text-xs font-medium text-[#6B675F] dark:text-[#A7A094]">
                  Payment method (Test mode)
                </p>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'upi', label: 'UPI' },
                      { id: 'card', label: 'Card' },
                      { id: 'cod', label: 'Cash on Delivery' },
                    ] as const
                  ).map((pm) => (
                    <button
                      key={pm.id}
                      type="button"
                      onClick={() => setPaymentMethod(pm.id)}
                      aria-pressed={paymentMethod === pm.id}
                      className={`py-2.5 px-2 rounded-xl text-xs font-medium border cursor-pointer ${
                        paymentMethod === pm.id
                          ? 'border-[#1F4D3A] bg-[#1F4D3A] text-white'
                          : 'border-[#1C1B18]/12 dark:border-[#F5F2EB]/15 bg-[#FFFFFF] dark:bg-[#1E1B16]'
                      }`}
                    >
                      {pm.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Smart Arrival Estimation powered by historical fulfillment data */}
              <SmartArrivalCard
                estimate={arrivalEstimate}
                variant="detailed"
                syncing={syncingArrival}
              />

              {checkoutError && (
                <p role="alert" className="text-xs font-medium text-[#B83B24] dark:text-[#F59D8C]">
                  {checkoutError}
                </p>
              )}
            </form>
          )}
        </div>

        {/* Drawer Footer Totals & Action */}
        {mode !== 'done' && mode !== 'shared_preview' && resolvedLines.length > 0 && (
          <div className="px-6 py-4 border-t border-[#1C1B18]/10 dark:border-[#F5F2EB]/10 bg-[#FFFFFF] dark:bg-[#1E1B16] space-y-3">
            <dl className="space-y-1 text-xs tabular-nums">
              <div className="flex justify-between text-[#6B675F] dark:text-[#A7A094]">
                <span>Base price (ex-GST)</span>
                <span>{formatINR(totals.baseExTax)}</span>
              </div>
              <div className="flex justify-between text-[#6B675F] dark:text-[#A7A094]">
                <span>GST included</span>
                <span>{formatINR(totals.taxTotal)}</span>
              </div>
              {totals.discountTotal > 0 && (
                <div className="flex justify-between text-[#1F4D3A] dark:text-[#7AC4A4]">
                  <span>Coupon savings</span>
                  <span>−{formatINR(totals.discountTotal)}</span>
                </div>
              )}
              <div className="flex justify-between text-[#6B675F] dark:text-[#A7A094]">
                <span>Delivery</span>
                <span>{totals.deliveryTotal === 0 ? 'Free' : formatINR(totals.deliveryTotal)}</span>
              </div>
              <div className="flex justify-between pt-2 border-t border-[#1C1B18]/8 dark:border-[#F5F2EB]/10 text-base font-semibold text-[#1C1B18] dark:text-[#F5F2EB]">
                <span>Grand total</span>
                <span>{formatINR(totals.grandTotal)}</span>
              </div>
            </dl>

            {mode === 'checkout' ? (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setMode('cart')}
                  className="px-4 py-3 rounded-xl text-xs font-medium border border-[#1C1B18]/15 dark:border-[#F5F2EB]/15 cursor-pointer"
                >
                  Back
                </button>
                <button
                  type="submit"
                  form="kora-checkout-form"
                  disabled={submitting}
                  className="flex-1 py-3 rounded-xl text-sm font-medium bg-[#1F4D3A] hover:bg-[#173C2D] disabled:opacity-60 text-white cursor-pointer"
                >
                  {submitting ? 'Confirming order…' : `Place order (${formatINR(totals.grandTotal)})`}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setMode('checkout')}
                className="w-full py-3 rounded-xl text-sm font-medium bg-[#1F4D3A] hover:bg-[#173C2D] text-white cursor-pointer"
              >
                Proceed to verified checkout
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
