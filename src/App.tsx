/**
 * Kora — Trust-First AI Commerce Platform
 * Warm editorial storefront built with React, TypeScript, Tailwind CSS v4, and Framer Motion.
 */

import { useCallback, useEffect, useState } from 'react';
import { ShieldCheck, Sparkles, TrendingDown } from 'lucide-react';
import { BentoCatalog } from './components/BentoCatalog.tsx';
import { BundleBuilder } from './components/BundleBuilder.tsx';
import { CartDrawer } from './components/CartDrawer.tsx';
import { CompareView } from './components/CompareView.tsx';
import { ConciergeHero } from './components/ConciergeHero.tsx';
import { Header, type ActiveTab } from './components/Header.tsx';
import { OrdersAndPrivacyView } from './components/OrdersAndPrivacyView.tsx';
import { ProductDetail } from './components/ProductDetail.tsx';
import { ShareWishlistDrawer } from './components/ShareWishlistDrawer.tsx';
import { ToastProvider, useToast } from './components/ToastProvider.tsx';
import { VisualSearchModal } from './components/VisualSearchModal.tsx';
import { WorkspaceView } from './components/WorkspaceView.tsx';
import { LOCALE_NAMES, TRANSLATIONS } from './i18n/translations.ts';
import { apiFetch, formatINR, type EnrichedProduct } from './lib/api.ts';
import {
  extractSharedCartCodeFromSearch,
  mergeCartItems,
  stripSharedCartParamFromUrl,
} from './lib/shareCart.ts';
import {
  extractSharedWishlistCodeFromSearch,
  mergeWishlistIds,
  stripSharedWishlistParamFromUrl,
} from './lib/shareWishlist.ts';
import { evaluatePriceAlertTrigger } from './lib/toastQueue.ts';
import type { CartItem, Locale, OrderRecord } from './types/commerce.ts';

interface TrackedPriceAlert {
  id: string;
  productId: string;
  email: string;
  targetPrice: number;
  triggered: boolean;
}

function KoraStorefront() {
  const { notify } = useToast();
  const [activeTab, setActiveTab] = useState<ActiveTab>('shop');
  const [locale, setLocale] = useState<Locale>('en');
  const [darkMode, setDarkMode] = useState(false);

  const [products, setProducts] = useState<EnrichedProduct[]>([]);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [visualSearchOpen, setVisualSearchOpen] = useState(false);
  const [wishlistIds, setWishlistIds] = useState<Set<string>>(() => new Set(['prod-cricket-ball-stand']));
  const [wishlistFilterActive, setWishlistFilterActive] = useState(false);
  const [compareIds, setCompareIds] = useState<string[]>(['prod-cricket-ball-stand', 'prod-cricket-almanac']);
  const [cartItems, setCartItems] = useState<CartItem[]>([
    { productId: 'prod-cricket-ball-stand', variantId: 'v-ball-classic', quantity: 1 },
  ]);
  const [priceAlerts, setPriceAlerts] = useState<TrackedPriceAlert[]>([]);
  const [wishlistDrawerOpen, setWishlistDrawerOpen] = useState(false);
  const [incomingSharedCode, setIncomingSharedCode] = useState<string | null>(() =>
    typeof window !== 'undefined' ? extractSharedCartCodeFromSearch(window.location.search) : null
  );
  const [incomingWishlistCode, setIncomingWishlistCode] = useState<string | null>(() =>
    typeof window !== 'undefined' ? extractSharedWishlistCodeFromSearch(window.location.search) : null
  );

  const t = TRANSLATIONS[locale];

  // Auto-open CartDrawer when arriving via a unique /?shared=CODE link
  useEffect(() => {
    if (incomingSharedCode) {
      setCartOpen(true);
    }
  }, [incomingSharedCode]);

  // Auto-open ShareWishlistDrawer when arriving via a unique /?wishlist=CODE link
  useEffect(() => {
    if (incomingWishlistCode) {
      setWishlistDrawerOpen(true);
    }
  }, [incomingWishlistCode]);

  useEffect(() => {
    const handlePopState = () => {
      const code = extractSharedCartCodeFromSearch(window.location.search);
      if (code) {
        setIncomingSharedCode(code);
        setCartOpen(true);
      }
      const wishCode = extractSharedWishlistCodeFromSearch(window.location.search);
      if (wishCode) {
        setIncomingWishlistCode(wishCode);
        setWishlistDrawerOpen(true);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const handleDismissIncomingShared = useCallback(() => {
    setIncomingSharedCode(null);
    if (typeof window !== 'undefined' && extractSharedCartCodeFromSearch(window.location.search)) {
      const cleaned = stripSharedCartParamFromUrl(window.location.href);
      window.history.replaceState({}, '', cleaned);
    }
  }, []);

  const handleDismissIncomingWishlist = useCallback(() => {
    setIncomingWishlistCode(null);
    if (typeof window !== 'undefined' && extractSharedWishlistCodeFromSearch(window.location.search)) {
      const cleaned = stripSharedWishlistParamFromUrl(window.location.href);
      window.history.replaceState({}, '', cleaned);
    }
  }, []);

  const handleMergeSharedWishlist = useCallback(
    (incomingIds: string[], title: string) => {
      const { merged, addedCount } = mergeWishlistIds(wishlistIds, incomingIds);
      setWishlistIds(merged);
      notify({
        id: 'shared-wishlist-merged',
        variant: 'wishlist',
        title:
          addedCount > 0
            ? `Saved ${addedCount} new ${addedCount === 1 ? 'item' : 'items'} to your wishlist`
            : 'All shared items are already in your wishlist',
        description: `Imported from “${title}”.`,
      });
    },
    [notify, wishlistIds]
  );

  const handleMergeSharedItems = useCallback(
    (incoming: CartItem[]) => {
      const totalUnits = incoming.reduce((sum, item) => sum + item.quantity, 0);
      setCartItems((prev) => mergeCartItems(prev, incoming));
      notify({
        id: 'shared-cart-merged',
        variant: 'cart',
        title: `Added ${totalUnits} shared ${totalUnits === 1 ? 'item' : 'items'} to your bag`,
        description: 'Your existing bag items were preserved alongside the shared picks.',
      });
    },
    [notify]
  );

  // Sync Tailwind v4 .dark class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  const fetchCatalogAndOrders = useCallback(async () => {
    try {
      const [prodRes, ordRes] = await Promise.all([
        apiFetch<{ products: EnrichedProduct[] }>('/api/products'),
        apiFetch<{ orders: OrderRecord[] }>('/api/orders'),
      ]);
      setProducts(prodRes.products);
      setOrders(ordRes.orders);
      setCatalogError(null);
    } catch (err) {
      setCatalogError(err instanceof Error ? err.message : 'Unable to load storefront catalog.');
    } finally {
      setLoadingCatalog(false);
    }
  }, []);

  useEffect(() => {
    fetchCatalogAndOrders();
  }, [fetchCatalogAndOrders]);

  const selectedProduct = selectedProductId
    ? products.find((p) => p.id === selectedProductId) ?? null
    : null;

  const handleNavigate = (tab: ActiveTab) => {
    setActiveTab(tab);
    setSelectedProductId(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSelectProduct = (product: EnrichedProduct) => {
    setSelectedProductId(product.id);
    setActiveTab('shop');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleAddToCart = (product: EnrichedProduct, variantId: string, openDrawer = false) => {
    const variant = product.variants.find((v) => v.id === variantId) ?? product.variants[0];
    const unitPrice = product.price + (variant?.priceDelta ?? 0);

    setCartItems((prev) => {
      const idx = prev.findIndex((i) => i.productId === product.id && i.variantId === variantId);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: next[idx].quantity + 1 };
        return next;
      }
      return [...prev, { productId: product.id, variantId, quantity: 1 }];
    });

    notify({
      variant: 'cart',
      title: `Added to cart — ${product.title}`,
      description: variant ? `${variant.label} · ${formatINR(unitPrice)}` : formatINR(unitPrice),
      action: openDrawer
        ? undefined
        : {
            label: 'View cart',
            onClick: () => setCartOpen(true),
          },
    });

    if (openDrawer) setCartOpen(true);
  };

  const handleAddMultipleToCart = (entries: Array<{ product: EnrichedProduct; variantId: string }>) => {
    const totalValue = entries.reduce((sum, entry) => {
      const variant = entry.product.variants.find((v) => v.id === entry.variantId);
      return sum + entry.product.price + (variant?.priceDelta ?? 0);
    }, 0);

    setCartItems((prev) => {
      const next = [...prev];
      for (const entry of entries) {
        const idx = next.findIndex(
          (i) => i.productId === entry.product.id && i.variantId === entry.variantId
        );
        if (idx >= 0) {
          next[idx] = { ...next[idx], quantity: next[idx].quantity + 1 };
        } else {
          next.push({ productId: entry.product.id, variantId: entry.variantId, quantity: 1 });
        }
      }
      return next;
    });

    notify({
      variant: 'cart',
      title: `${entries.length} bundle pieces added to cart`,
      description: `Bundle subtotal ${formatINR(totalValue)} · Ready for checkout`,
    });

    setCartOpen(true);
  };

  const handleUpdateQty = (productId: string, variantId: string, delta: number) => {
    setCartItems((prev) =>
      prev
        .map((item) =>
          item.productId === productId && item.variantId === variantId
            ? { ...item, quantity: item.quantity + delta }
            : item
        )
        .filter((item) => item.quantity > 0)
    );
  };

  const handleRemoveItem = (productId: string, variantId: string) => {
    setCartItems((prev) =>
      prev.filter((item) => !(item.productId === productId && item.variantId === variantId))
    );
  };

  const handleToggleWishlist = (productId: string) => {
    const product = products.find((p) => p.id === productId);
    const wasSaved = wishlistIds.has(productId);

    setWishlistIds((prev) => {
      const next = new Set(prev);
      if (wasSaved) next.delete(productId);
      else next.add(productId);
      return next;
    });

    if (wasSaved) {
      notify({
        id: `wishlist-${productId}`,
        variant: 'wishlist',
        title: 'Removed from wishlist',
        description: product ? product.title : 'Item removed from your saved collection.',
        action: {
          label: 'Undo',
          onClick: () => {
            setWishlistIds((prev) => {
              const next = new Set(prev);
              next.add(productId);
              return next;
            });
          },
        },
      });
    } else {
      notify({
        id: `wishlist-${productId}`,
        variant: 'wishlist',
        title: 'Saved to wishlist',
        description: product
          ? `${product.title} · ${formatINR(product.price)}`
          : 'Added to your saved collection.',
        action: {
          label: 'View saved',
          onClick: () => {
            setSelectedProductId(null);
            setActiveTab('shop');
            setWishlistFilterActive(true);
          },
        },
      });
    }
  };

  const handlePriceAlertRegistered = (payload: {
    product: EnrichedProduct;
    targetPrice: number;
    email: string;
    currentPrice: number;
  }) => {
    const evaluation = evaluatePriceAlertTrigger(payload.targetPrice, payload.currentPrice);
    const alertId = `pa-local-${payload.product.id}-${Date.now()}`;

    setPriceAlerts((prev) => [
      ...prev.filter((a) => a.productId !== payload.product.id),
      {
        id: alertId,
        productId: payload.product.id,
        email: payload.email,
        targetPrice: payload.targetPrice,
        triggered: evaluation.triggered,
      },
    ]);

    if (evaluation.triggered) {
      notify({
        id: `price-alert-${payload.product.id}`,
        variant: 'price_alert',
        title: `Price alert triggered — ${payload.product.title}`,
        description:
          evaluation.deltaFromTarget > 0
            ? `Now ${formatINR(payload.currentPrice)} (${formatINR(evaluation.deltaFromTarget)} below your ${formatINR(payload.targetPrice)} target).`
            : `Already at your target price of ${formatINR(payload.currentPrice)}.`,
        action: {
          label: 'Add to cart',
          onClick: () =>
            handleAddToCart(
              payload.product,
              payload.product.variants[0]?.id ?? 'default',
              true
            ),
        },
      });
    } else {
      notify({
        id: `price-alert-${payload.product.id}`,
        variant: 'price_alert',
        title: `Price-drop alert active`,
        description: `Watching ${payload.product.title} — we will alert ${payload.email} at ${formatINR(payload.targetPrice)}.`,
      });
    }
  };

  // Automatically trigger live price-drop toast if a watched product's price drops on catalog refresh
  useEffect(() => {
    if (priceAlerts.length === 0 || products.length === 0) return;

    const newlyTriggered: Array<{ alert: TrackedPriceAlert; product: EnrichedProduct; delta: number }> = [];
    for (const alert of priceAlerts) {
      if (alert.triggered) continue;
      const prod = products.find((p) => p.id === alert.productId);
      if (!prod) continue;
      const check = evaluatePriceAlertTrigger(alert.targetPrice, prod.price);
      if (check.triggered) {
        newlyTriggered.push({ alert, product: prod, delta: check.deltaFromTarget });
      }
    }

    if (newlyTriggered.length === 0) return;

    setPriceAlerts((prev) =>
      prev.map((a) =>
        newlyTriggered.some((nt) => nt.alert.id === a.id) ? { ...a, triggered: true } : a
      )
    );

    for (const item of newlyTriggered) {
      notify({
        id: `price-alert-${item.product.id}`,
        variant: 'price_alert',
        title: `Price drop triggered — ${item.product.title}`,
        description: `Dropped to ${formatINR(item.product.price)} (target ${formatINR(item.alert.targetPrice)}).`,
        action: {
          label: 'Inspect deal',
          onClick: () => handleSelectProduct(item.product),
        },
      });
    }
  }, [products, priceAlerts, notify]);

  const handleToggleCompare = (productId: string) => {
    setCompareIds((prev) => {
      if (prev.includes(productId)) return prev.filter((id) => id !== productId);
      if (prev.length >= 3) return [...prev.slice(1), productId];
      return [...prev, productId];
    });
  };

  const cartCount = cartItems.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF7F2] dark:bg-[#14120F] text-[#1C1B18] dark:text-[#F5F2EB] transition-colors">
      <Header
        activeTab={activeTab}
        onNavigate={handleNavigate}
        cartCount={cartCount}
        compareCount={compareIds.length}
        onOpenCart={() => setCartOpen(true)}
        t={t}
      />

      <main className="flex-1">
        {catalogError && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6">
            <p role="alert" className="p-4 rounded-2xl bg-[#E8715A]/12 text-sm text-[#B83B24] dark:text-[#F59D8C]">
              {catalogError}
            </p>
          </div>
        )}

        {loadingCatalog ? (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 space-y-6">
            <div className="h-10 w-96 max-w-full bg-[#EFE9DD] dark:bg-[#24201A] rounded-xl animate-pulse mx-auto" />
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {[0, 1, 2].map((n) => (
                <div key={n} className="h-80 rounded-[18px] bg-[#EFE9DD] dark:bg-[#24201A] animate-pulse" />
              ))}
            </div>
          </div>
        ) : selectedProduct ? (
          <ProductDetail
            product={selectedProduct}
            orders={orders}
            isSaved={wishlistIds.has(selectedProduct.id)}
            isCompared={compareIds.includes(selectedProduct.id)}
            onBack={() => setSelectedProductId(null)}
            onToggleWishlist={handleToggleWishlist}
            onToggleCompare={handleToggleCompare}
            onAddToCart={handleAddToCart}
            onPriceAlertRegistered={handlePriceAlertRegistered}
            onRefreshProduct={fetchCatalogAndOrders}
            t={t}
          />
        ) : activeTab === 'shop' ? (
          <>
            <ConciergeHero
              products={products}
              locale={locale}
              onChangeLocale={setLocale}
              darkMode={darkMode}
              onToggleDarkMode={() => setDarkMode((d) => !d)}
              wishlistCount={wishlistIds.size}
              onToggleWishlistFilter={() => setWishlistFilterActive((v) => !v)}
              wishlistFilterActive={wishlistFilterActive}
              onOpenVisualSearch={() => setVisualSearchOpen(true)}
              onSelectProduct={handleSelectProduct}
              onAddToCart={handleAddToCart}
              t={t}
            />

            <BentoCatalog
              products={products}
              wishlistIds={wishlistIds}
              wishlistFilterActive={wishlistFilterActive}
              compareIds={compareIds}
              onToggleWishlist={handleToggleWishlist}
              onOpenShareWishlist={() => setWishlistDrawerOpen(true)}
              onToggleCompare={handleToggleCompare}
              onSelectProduct={handleSelectProduct}
              onAddToCart={handleAddToCart}
              t={t}
            />

            {/* Editorial Trust Proof Section (Claim-to-Proof Adjacency) */}
            <section className="py-16 border-t border-[#1C1B18]/8 dark:border-[#F5F2EB]/10 bg-[#F3EFE6]/60 dark:bg-[#1A1712]">
              <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                <div className="max-w-2xl">
                  <p className="text-xs font-medium text-[#6B675F] dark:text-[#A7A094]">
                    Why shoppers switch to Kora
                  </p>
                  <h2 className="mt-1 font-editorial text-3xl text-[#1C1B18] dark:text-[#F5F2EB]">
                    Built to protect your judgment, not push impulse carts.
                  </h2>
                </div>

                <div className="mt-10 grid grid-cols-1 md:grid-cols-3 gap-8">
                  <div className="space-y-2.5">
                    <ShieldCheck className="w-5 h-5 text-[#1F4D3A] dark:text-[#7AC4A4]" aria-hidden="true" />
                    <h3 className="font-editorial text-xl text-[#1C1B18] dark:text-[#F5F2EB]">
                      Review Truth Score
                    </h3>
                    <p className="text-sm leading-relaxed text-[#6B675F] dark:text-[#A7A094]">
                      We automatically isolate coordinated burst posts and incentivized 5-star praise so you read verified buyer evidence instead of noise.
                    </p>
                  </div>

                  <div className="space-y-2.5">
                    <TrendingDown className="w-5 h-5 text-[#1F4D3A] dark:text-[#7AC4A4]" aria-hidden="true" />
                    <h3 className="font-editorial text-xl text-[#1C1B18] dark:text-[#F5F2EB]">
                      Honest Price Intelligence
                    </h3>
                    <p className="text-sm leading-relaxed text-[#6B675F] dark:text-[#A7A094]">
                      Every listing publishes its 90-day ledger and calls out inflated MRPs directly. When waiting saves you ₹800, we tell you to wait.
                    </p>
                  </div>

                  <div className="space-y-2.5">
                    <Sparkles className="w-5 h-5 text-[#8A5300] dark:text-[#F2A93B]" aria-hidden="true" />
                    <h3 className="font-editorial text-xl text-[#1C1B18] dark:text-[#F5F2EB]">
                      Catalog-Grounded Concierge
                    </h3>
                    <p className="text-sm leading-relaxed text-[#6B675F] dark:text-[#A7A094]">
                      Our AI only recommends live, stock-verified items with strict prompt-injection isolation and one-click AI profile deletion.
                    </p>
                  </div>
                </div>
              </div>
            </section>
          </>
        ) : activeTab === 'bundles' ? (
          <BundleBuilder
            products={products}
            locale={locale}
            onAddMultipleToCart={handleAddMultipleToCart}
            onSelectProduct={handleSelectProduct}
          />
        ) : activeTab === 'compare' ? (
          <CompareView
            products={products}
            selectedIds={compareIds}
            locale={locale}
            onToggleCompare={handleToggleCompare}
            onSelectProduct={handleSelectProduct}
            onAddToCart={handleAddToCart}
          />
        ) : activeTab === 'orders' ? (
          <OrdersAndPrivacyView
            orders={orders}
            onOrderUpdated={(updated) =>
              setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)))
            }
            onOrdersSynced={(latest) => setOrders(latest)}
            onOpenProduct={(productId) => {
              const found = products.find((p) => p.id === productId);
              if (found) handleSelectProduct(found);
            }}
          />
        ) : (
          <WorkspaceView products={products} onRefreshCatalog={fetchCatalogAndOrders} />
        )}
      </main>

      {/* Quiet Editorial Footer */}
      <footer className="border-t border-[#1C1B18]/10 dark:border-[#F5F2EB]/10 py-10 bg-[#FAF7F2] dark:bg-[#14120F]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6 text-xs text-[#6B675F] dark:text-[#A7A094]">
          <div>
            <p className="font-editorial text-lg text-[#1C1B18] dark:text-[#F5F2EB]">Kora</p>
            <p className="mt-1">
              Trust-first shopping · OpenAPI spec at{' '}
              <a
                href="/api/openapi.json"
                target="_blank"
                rel="noreferrer"
                className="underline hover:text-[#1C1B18] dark:hover:text-[#F5F2EB]"
              >
                /api/openapi.json
              </a>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            {(['en', 'hi', 'bn'] as Locale[]).map((loc) => (
              <button
                key={loc}
                type="button"
                onClick={() => setLocale(loc)}
                className={`cursor-pointer hover:text-[#1C1B18] dark:hover:text-[#F5F2EB] ${
                  locale === loc ? 'font-semibold text-[#1C1B18] dark:text-[#F5F2EB]' : ''
                }`}
              >
                {LOCALE_NAMES[loc]}
              </button>
            ))}
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => handleNavigate('orders')}
              className="cursor-pointer hover:text-[#1C1B18] dark:hover:text-[#F5F2EB]"
            >
              AI Privacy
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('workspace')}
              className="cursor-pointer hover:text-[#1C1B18] dark:hover:text-[#F5F2EB]"
            >
              Seller & Admin
            </button>
          </div>
        </div>
      </footer>

      <VisualSearchModal
        open={visualSearchOpen}
        products={products}
        onClose={() => setVisualSearchOpen(false)}
        onSelectProduct={handleSelectProduct}
      />

      <CartDrawer
        open={cartOpen}
        items={cartItems}
        products={products}
        orders={orders}
        incomingSharedCode={incomingSharedCode}
        onDismissIncomingShared={handleDismissIncomingShared}
        onClose={() => setCartOpen(false)}
        onUpdateQty={handleUpdateQty}
        onRemoveItem={handleRemoveItem}
        onClearCart={() => setCartItems([])}
        onOrderComplete={(order) => setOrders((prev) => [order, ...prev])}
        onLoadSharedItems={(loaded) => setCartItems(loaded)}
        onMergeSharedItems={handleMergeSharedItems}
      />

      <ShareWishlistDrawer
        open={wishlistDrawerOpen}
        products={products}
        wishlistIds={wishlistIds}
        incomingWishlistCode={incomingWishlistCode}
        onDismissIncomingWishlist={handleDismissIncomingWishlist}
        onClose={() => setWishlistDrawerOpen(false)}
        onToggleWishlist={handleToggleWishlist}
        onMergeSharedWishlist={handleMergeSharedWishlist}
        onSelectProduct={handleSelectProduct}
        onAddToCart={handleAddToCart}
        onAddMultipleToCart={handleAddMultipleToCart}
      />
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <KoraStorefront />
    </ToastProvider>
  );
}
