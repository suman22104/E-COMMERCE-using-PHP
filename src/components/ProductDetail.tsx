import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  Check,
  Flag,
  Heart,
  Leaf,
  Ruler,
  Scale,
  ShieldCheck,
  ShoppingBag,
  Star,
} from 'lucide-react';
import { apiFetch, formatINR, type EnrichedProduct } from '../lib/api.ts';
import type { Translations } from '../i18n/translations.ts';
import type { OrderRecord, ReviewTruthAnalysis } from '../types/commerce.ts';
import { ProductImageZoom } from './ProductImageZoom.tsx';
import { SafeImage } from './SafeImage.tsx';
import { SmartSizeFitHelper } from './SmartSizeFitHelper.tsx';
import { useToast } from './ToastProvider.tsx';

interface ProductDetailProps {
  product: EnrichedProduct;
  orders?: OrderRecord[];
  isSaved: boolean;
  isCompared: boolean;
  onBack: () => void;
  onToggleWishlist: (productId: string) => void;
  onToggleCompare: (productId: string) => void;
  onAddToCart: (product: EnrichedProduct, variantId: string, openCart?: boolean) => void;
  onPriceAlertRegistered?: (payload: {
    product: EnrichedProduct;
    targetPrice: number;
    email: string;
    currentPrice: number;
  }) => void;
  onRefreshProduct: () => void;
  t: Translations;
}

/**
 * Custom SVG semicircular gauge for Review Truth Score (0-100).
 */
function TruthGauge({ score, grade }: { score: number; grade: string }) {
  const radius = 44;
  const circumference = Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, score));
  const offset = circumference - (clamped / 100) * circumference;
  const strokeColor = clamped >= 80 ? '#1F4D3A' : clamped >= 58 ? '#F2A93B' : '#E8715A';

  return (
    <div className="flex flex-col items-center">
      <svg width="120" height="72" viewBox="0 0 120 72" aria-label={`Review Truth Score ${score} out of 100`}>
        <path
          d="M 16 60 A 44 44 0 0 1 104 60"
          fill="none"
          stroke="currentColor"
          strokeWidth="10"
          strokeLinecap="round"
          className="text-[#EFE9DD] dark:text-[#2B2620]"
        />
        <path
          d="M 16 60 A 44 44 0 0 1 104 60"
          fill="none"
          stroke={strokeColor}
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        />
        <text
          x="60"
          y="54"
          textAnchor="middle"
          className="fill-[#1C1B18] dark:fill-[#F5F2EB] font-semibold text-xl tabular-nums"
        >
          {score}
        </text>
      </svg>
      <span className="text-xs font-medium text-[#6B675F] dark:text-[#A7A094]">{grade}</span>
    </div>
  );
}

/**
 * Custom responsive SVG sparkline for 90-day Price History.
 */
function PriceSparkline({ points }: { points: Array<{ date: string; price: number }> }) {
  if (points.length < 2) return null;
  const width = 340;
  const height = 96;
  const padX = 12;
  const padY = 14;
  const prices = points.map((p) => p.price);
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const span = Math.max(1, max - min);

  const coords = points.map((pt, idx) => {
    const x = padX + (idx / (points.length - 1)) * (width - padX * 2);
    const y = height - padY - ((pt.price - min) / span) * (height - padY * 2);
    return { x, y, ...pt };
  });

  const polyline = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const last = coords[coords.length - 1];

  return (
    <div className="w-full overflow-hidden">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-24" role="img" aria-label="90-day price history chart">
        <line
          x1={padX}
          y1={height - padY}
          x2={width - padX}
          y2={height - padY}
          stroke="currentColor"
          strokeDasharray="3 3"
          className="text-[#1C1B18]/12 dark:text-[#F5F2EB]/15"
        />
        <polyline
          fill="none"
          stroke="#1F4D3A"
          strokeWidth="2.5"
          strokeLinejoin="round"
          strokeLinecap="round"
          points={polyline}
          className="dark:stroke-[#7AC4A4]"
        />
        {coords.map((c) => (
          <circle
            key={c.date}
            cx={c.x}
            cy={c.y}
            r={c.date === last.date ? 4.5 : 2.8}
            className={
              c.date === last.date
                ? 'fill-[#F2A93B] stroke-[#1C1B18] dark:stroke-[#FAF7F2]'
                : 'fill-[#1F4D3A] dark:fill-[#7AC4A4]'
            }
            strokeWidth={c.date === last.date ? 1.5 : 0}
          >
            <title>
              {c.date}: {formatINR(c.price)}
            </title>
          </circle>
        ))}
      </svg>
      <div className="flex justify-between text-[11px] text-[#6B675F] dark:text-[#A7A094] tabular-nums mt-1">
        <span>{points[0].date}</span>
        <span>90-day range: {formatINR(min)} – {formatINR(max)}</span>
        <span>{points[points.length - 1].date}</span>
      </div>
    </div>
  );
}

export function ProductDetail({
  product,
  orders = [],
  isSaved,
  isCompared,
  onBack,
  onToggleWishlist,
  onToggleCompare,
  onAddToCart,
  onPriceAlertRegistered,
  onRefreshProduct,
  t,
}: ProductDetailProps) {
  const { notify } = useToast();
  const [selectedVariantId, setSelectedVariantId] = useState(product.variants[0]?.id ?? '');
  const [activeImage, setActiveImage] = useState(product.image);
  const [recommendedSize, setRecommendedSize] = useState<string | null>(null);
  const isApparel = product.sizingCategory === 'apparel' || product.category === 'Apparel';

  useEffect(() => {
    setActiveImage(product.image);
    setSelectedVariantId(product.variants[0]?.id ?? '');
    if (!isApparel) {
      setRecommendedSize(null);
    }
  }, [isApparel, product.id, product.image, product.variants]);

  // Price-drop alert state
  const [alertEmail, setAlertEmail] = useState('');
  const [alertPrice, setAlertPrice] = useState(String(Math.max(100, Math.round(product.price * 0.9))));
  const [alertStatus, setAlertStatus] = useState<string | null>(null);

  // Write a review state
  const [reviewAuthor, setReviewAuthor] = useState('');
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewTitle, setReviewTitle] = useState('');
  const [reviewBody, setReviewBody] = useState('');
  const [reviewFeedback, setReviewFeedback] = useState<string | null>(null);
  const [liveTruth, setLiveTruth] = useState<ReviewTruthAnalysis>(product.reviewTruth);

  // Scam Shield Report Listing state
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState<'counterfeit_suspect' | 'misleading_price' | 'fake_reviews' | 'phishing_link' | 'other'>('misleading_price');
  const [reportDetails, setReportDetails] = useState('');
  const [reportDone, setReportDone] = useState<string | null>(null);

  const selectedVariant = product.variants.find((v) => v.id === selectedVariantId) ?? product.variants[0];
  const displayPrice = product.price + (selectedVariant?.priceDelta ?? 0);

  const handlePriceAlert = async (e: FormEvent) => {
    e.preventDefault();
    setAlertStatus(null);
    const trimmedEmail = alertEmail.trim();
    const numericTarget = Number(alertPrice);
    try {
      const resp = await apiFetch<{ message: string }>(`/api/products/${product.id}/price-alert`, {
        method: 'POST',
        body: JSON.stringify({ email: trimmedEmail, targetPrice: numericTarget }),
      });
      setAlertStatus(resp.message);
      setAlertEmail('');
      if (onPriceAlertRegistered) {
        onPriceAlertRegistered({
          product,
          targetPrice: numericTarget,
          email: trimmedEmail,
          currentPrice: displayPrice,
        });
      } else {
        notify({
          variant: 'price_alert',
          title: 'Price-drop alert active',
          description: resp.message,
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not set alert.';
      setAlertStatus(msg);
      notify({
        variant: 'error',
        title: 'Could not activate price alert',
        description: msg,
      });
    }
  };

  const handleSubmitReview = async (e: FormEvent) => {
    e.preventDefault();
    setReviewFeedback(null);
    try {
      const resp = await apiFetch<{ reviewTruth: ReviewTruthAnalysis }>(`/api/products/${product.id}/reviews`, {
        method: 'POST',
        body: JSON.stringify({
          author: reviewAuthor,
          rating: reviewRating,
          title: reviewTitle,
          body: reviewBody,
        }),
      });
      setLiveTruth(resp.reviewTruth);
      setReviewAuthor('');
      setReviewTitle('');
      setReviewBody('');
      setReviewFeedback('Review published and analysed by Kora Review Truth.');
      onRefreshProduct();
    } catch (err) {
      setReviewFeedback(err instanceof Error ? err.message : 'Could not submit review.');
    }
  };

  const handleSubmitReport = async (e: FormEvent) => {
    e.preventDefault();
    setReportDone(null);
    try {
      await apiFetch('/api/reports', {
        method: 'POST',
        body: JSON.stringify({
          productId: product.id,
          reason: reportReason,
          details: reportDetails,
        }),
      });
      setReportDone('Report logged with Kora Trust & Safety moderation.');
      setReportDetails('');
      setReportOpen(false);
    } catch (err) {
      setReportDone(err instanceof Error ? err.message : 'Report could not be sent.');
    }
  };

  return (
    <div className="pb-24 md:pb-16">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-sm font-medium text-[#6B675F] dark:text-[#A7A094] hover:text-[#1C1B18] dark:hover:text-[#F5F2EB] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Back to catalog</span>
        </button>

        {/* Primary Split: Large Gallery + Contiguous Purchase Module */}
        <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          {/* Gallery with Hover-to-Zoom Material Inspector */}
          <div className="lg:col-span-7 space-y-4">
            <ProductImageZoom
              src={activeImage}
              alt={product.title}
              materialHint={product.specs.Material || product.specs.Fabric || product.eco.materials}
            />

            {product.gallery.length > 1 && (
              <div className="flex items-center gap-3">
                {product.gallery.map((imgUrl, idx) => (
                  <button
                    key={imgUrl}
                    type="button"
                    onClick={() => setActiveImage(imgUrl)}
                    aria-label={`View photo ${idx + 1} of ${product.title}`}
                    className={`w-24 aspect-[4/3] rounded-xl overflow-hidden border-2 cursor-pointer ${
                      activeImage === imgUrl
                        ? 'border-[#1F4D3A] dark:border-[#F2A93B]'
                        : 'border-transparent opacity-70 hover:opacity-100'
                    }`}
                  >
                    <SafeImage src={imgUrl} alt={`${product.title} angle ${idx + 1}`} className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            )}

            {/* AI Plain-Language Summary Box */}
            <div className="p-6 rounded-[18px] bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/8 dark:border-[#F5F2EB]/10">
              <p className="text-xs font-medium text-[#8A5300] dark:text-[#F2A93B]">
                Kora AI Summary <span aria-hidden="true">·</span> Honest take before you buy
              </p>
              <p className="mt-2 text-base leading-relaxed text-[#1C1B18] dark:text-[#F5F2EB]">
                {product.aiSummary}
              </p>
              <p className="mt-3 text-sm leading-relaxed text-[#6B675F] dark:text-[#A7A094]">
                {product.description}
              </p>

              {/* Key Specifications */}
              <dl className="mt-5 pt-5 border-t border-[#1C1B18]/8 dark:border-[#F5F2EB]/10 grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                {Object.entries(product.specs).map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-xs text-[#6B675F] dark:text-[#A7A094]">{k}</dt>
                    <dd className="mt-0.5 font-medium text-[#1C1B18] dark:text-[#F5F2EB]">{v}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>

          {/* Contiguous Purchase Module */}
          <div className="lg:col-span-5 lg:sticky lg:top-24 space-y-6">
            <div className="p-6 sm:p-7 rounded-[20px] bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/10 dark:border-[#F5F2EB]/10">
              <p className="text-xs text-[#6B675F] dark:text-[#A7A094] tabular-nums">
                {product.category} <span aria-hidden="true">·</span> {product.seller.name}{' '}
                <span aria-hidden="true">·</span> Truth {liveTruth.truthScore}/100
              </p>

              <h1 className="mt-2 font-editorial text-3xl text-[#1C1B18] dark:text-[#F5F2EB] leading-tight">
                {product.title}
              </h1>
              <p className="mt-2 text-sm text-[#6B675F] dark:text-[#A7A094]">{product.subtitle}</p>

              {/* Pricing & Signal */}
              <div className="mt-5 flex items-baseline gap-3 tabular-nums">
                <span className="text-3xl font-semibold text-[#1C1B18] dark:text-[#F5F2EB]">
                  {formatINR(displayPrice)}
                </span>
                {product.mrp > displayPrice && (
                  <span className="text-sm line-through text-[#6B675F] dark:text-[#A7A094]">
                    MRP {formatINR(product.mrp)}
                  </span>
                )}
                <span className="text-xs text-[#6B675F] dark:text-[#A7A094]">incl. GST</span>
              </div>

              <p
                className={`mt-2 text-xs font-medium ${
                  product.priceSignal.verdict === 'Wait for drop'
                    ? 'text-[#B83B24] dark:text-[#F59D8C]'
                    : 'text-[#1F4D3A] dark:text-[#7AC4A4]'
                }`}
              >
                {product.priceSignal.verdict} ({product.priceSignal.confidence}% confidence) —{' '}
                {product.priceTransparency.authenticityNote}
              </p>

              {/* Variant Selector */}
              <div className="mt-6">
                <div className="flex items-center justify-between text-xs text-[#6B675F] dark:text-[#A7A094]">
                  <span className="font-medium text-[#1C1B18] dark:text-[#F5F2EB]">
                    Choose {selectedVariant?.kind ?? 'option'}
                  </span>
                  <span className="tabular-nums">
                    {selectedVariant && selectedVariant.stock > 0
                      ? `${selectedVariant.stock} in stock`
                      : 'Out of stock'}
                  </span>
                </div>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {product.variants.map((variant) => {
                    const active = variant.id === selectedVariant?.id;
                    const isBestFit =
                      isApparel &&
                      variant.kind === 'size' &&
                      recommendedSize !== null &&
                      variant.label === recommendedSize;
                    return (
                      <button
                        key={variant.id}
                        type="button"
                        onClick={() => setSelectedVariantId(variant.id)}
                        aria-pressed={active}
                        aria-label={
                          isBestFit ? `Size ${variant.label}, recommended best fit` : variant.label
                        }
                        data-recommended={isBestFit ? 'true' : undefined}
                        className={`px-3.5 py-2 rounded-xl text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                          active
                            ? 'border-[#1F4D3A] dark:border-[#F2A93B] bg-[#1F4D3A] dark:bg-[#F2A93B] text-white dark:text-[#14120F]'
                            : isBestFit
                            ? 'border-[#1F4D3A] dark:border-[#7AC4A4] bg-[#1F4D3A]/6 dark:bg-[#7AC4A4]/12 text-[#1F4D3A] dark:text-[#7AC4A4] hover:bg-[#1F4D3A]/12'
                            : 'border-[#1C1B18]/15 dark:border-[#F5F2EB]/15 text-[#1C1B18] dark:text-[#F5F2EB] hover:border-[#1F4D3A]'
                        }`}
                      >
                        <span>
                          {variant.label}
                          {variant.priceDelta !== 0 &&
                            ` (${variant.priceDelta > 0 ? '+' : ''}${formatINR(variant.priceDelta)})`}
                        </span>
                        {isBestFit && (
                          <span
                            className={`text-[10px] font-semibold ${
                              active
                                ? 'text-[#FAF7F2]/90 dark:text-[#14120F]/80'
                                : 'text-[#1F4D3A] dark:text-[#7AC4A4]'
                            }`}
                          >
                            · Best fit
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Inline Smart Size & Fit Helper for Apparel Items */}
                {isApparel && (
                  <SmartSizeFitHelper
                    product={product}
                    orders={orders}
                    selectedVariantId={selectedVariant?.id ?? ''}
                    onSelectVariantId={setSelectedVariantId}
                    onRecommendedSizeChange={setRecommendedSize}
                  />
                )}
              </div>

              {/* Primary CTAs */}
              <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => onAddToCart(product, selectedVariant?.id ?? 'default', false)}
                  className="inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl text-sm font-medium bg-[#1F4D3A] hover:bg-[#173C2D] text-[#FAF7F2] transition-colors cursor-pointer"
                >
                  <ShoppingBag className="w-4 h-4" aria-hidden="true" />
                  <span>{t.addToCart}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onAddToCart(product, selectedVariant?.id ?? 'default', true)}
                  className="inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl text-sm font-medium bg-[#F2A93B] hover:bg-[#E09727] text-[#1C1B18] transition-colors cursor-pointer"
                >
                  <span>{t.buyNow}</span>
                </button>
              </div>

              <div className="mt-3 flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => onToggleCompare(product.id)}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs font-medium border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15 text-[#1C1B18] dark:text-[#F5F2EB] hover:bg-[#1C1B18]/5 cursor-pointer"
                >
                  <Scale className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{isCompared ? 'In Compare list' : 'Add to Compare'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onToggleWishlist(product.id)}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs font-medium border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15 text-[#1C1B18] dark:text-[#F5F2EB] hover:bg-[#1C1B18]/5 cursor-pointer"
                >
                  <Heart className={`w-3.5 h-3.5 ${isSaved ? 'fill-[#E8715A] text-[#E8715A]' : ''}`} aria-hidden="true" />
                  <span>{isSaved ? 'Saved' : 'Save for later'}</span>
                </button>
              </div>

              {/* Why-This-Price Transparency */}
              <div className="mt-6 pt-5 border-t border-[#1C1B18]/8 dark:border-[#F5F2EB]/10">
                <h2 className="text-sm font-semibold text-[#1C1B18] dark:text-[#F5F2EB]">
                  {t.whyThisPriceTitle}
                </h2>
                <dl className="mt-3 space-y-1.5 text-xs tabular-nums">
                  <div className="flex justify-between">
                    <dt className="text-[#6B675F] dark:text-[#A7A094]">Base craft price (ex-tax)</dt>
                    <dd className="text-[#1C1B18] dark:text-[#F5F2EB]">{formatINR(product.priceTransparency.baseExTax)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[#6B675F] dark:text-[#A7A094]">
                      GST ({product.priceTransparency.gstRatePercent}%)
                    </dt>
                    <dd className="text-[#1C1B18] dark:text-[#F5F2EB]">{formatINR(product.priceTransparency.gstAmount)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[#6B675F] dark:text-[#A7A094]">Delivery (free above ₹1,999)</dt>
                    <dd className="text-[#1C1B18] dark:text-[#F5F2EB]">
                      {product.priceTransparency.deliveryFee === 0 ? 'Free' : formatINR(product.priceTransparency.deliveryFee)}
                    </dd>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-[#1C1B18]/8 dark:border-[#F5F2EB]/10 font-semibold text-sm">
                    <dt className="text-[#1C1B18] dark:text-[#F5F2EB]">Transparent total</dt>
                    <dd className="text-[#1C1B18] dark:text-[#F5F2EB]">{formatINR(product.priceTransparency.finalTotal)}</dd>
                  </div>
                </dl>
              </div>
            </div>
          </div>
        </div>

        {/* Trust & Intelligence Grid: Price Intelligence + Smart Size Advisor + Eco & Seller Shield */}
        <div className="mt-12 grid grid-cols-1 lg:grid-cols-2 gap-8">
          {/* Price Intelligence + History Sparkline + Drop Alert */}
          <section className="p-6 sm:p-7 rounded-[20px] bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/8 dark:border-[#F5F2EB]/10">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs text-[#6B675F] dark:text-[#A7A094]">90-day audited ledger</p>
                <h2 className="mt-1 font-editorial text-2xl text-[#1C1B18] dark:text-[#F5F2EB]">
                  {t.priceIntelligenceTitle}
                </h2>
              </div>
              <div className="text-right tabular-nums">
                <p
                  className={`text-sm font-semibold ${
                    product.priceSignal.verdict === 'Wait for drop'
                      ? 'text-[#E8715A]'
                      : 'text-[#1F4D3A] dark:text-[#7AC4A4]'
                  }`}
                >
                  {product.priceSignal.verdict}
                </p>
                <p className="text-xs text-[#6B675F] dark:text-[#A7A094]">
                  {product.priceSignal.confidence}% confidence
                </p>
              </div>
            </div>

            <p className="mt-3 text-sm text-[#6B675F] dark:text-[#A7A094] leading-relaxed">
              {product.priceSignal.reasoning}
            </p>

            <div className="mt-5">
              <PriceSparkline points={product.priceHistory} />
            </div>

            <form onSubmit={handlePriceAlert} className="mt-6 pt-5 border-t border-[#1C1B18]/8 dark:border-[#F5F2EB]/10">
              <p className="text-xs font-medium text-[#1C1B18] dark:text-[#F5F2EB] flex items-center gap-1.5">
                <Bell className="w-3.5 h-3.5 text-[#F2A93B]" aria-hidden="true" />
                <span>Set a price-drop alert</span>
              </p>
              <div className="mt-2.5 flex flex-col sm:flex-row gap-2">
                <input
                  type="email"
                  required
                  value={alertEmail}
                  onChange={(e) => setAlertEmail(e.target.value)}
                  placeholder="you@example.com"
                  aria-label="Email for price drop alert"
                  className="flex-1 px-3.5 py-2 text-sm rounded-xl bg-[#FAF7F2] dark:bg-[#14120F] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15 text-[#1C1B18] dark:text-[#F5F2EB]"
                />
                <input
                  type="number"
                  required
                  min={100}
                  value={alertPrice}
                  onChange={(e) => setAlertPrice(e.target.value)}
                  aria-label="Target alert price in rupees"
                  className="w-28 px-3 py-2 text-sm rounded-xl tabular-nums bg-[#FAF7F2] dark:bg-[#14120F] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15 text-[#1C1B18] dark:text-[#F5F2EB]"
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl text-xs font-medium bg-[#1F4D3A] text-white hover:bg-[#173C2D] cursor-pointer whitespace-nowrap"
                >
                  Notify me
                </button>
              </div>
              {alertStatus && (
                <p role="status" className="mt-2 text-xs text-[#1F4D3A] dark:text-[#7AC4A4]">
                  {alertStatus}
                </p>
              )}
            </form>
          </section>

          {/* Smart Size & Fit Advisor + Eco Impact */}
          <div className="space-y-8">
            <section className="p-6 sm:p-7 rounded-[20px] bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/8 dark:border-[#F5F2EB]/10">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs text-[#6B675F] dark:text-[#A7A094]">
                    {isApparel
                      ? 'Garment cut & care notes'
                      : 'Return-risk prediction before checkout'}
                  </p>
                  <h2 className="mt-1 font-editorial text-2xl text-[#1C1B18] dark:text-[#F5F2EB]">
                    {isApparel ? 'Garment Fit & Care' : t.sizeAdvisorTitle}
                  </h2>
                </div>
                <Ruler className="w-5 h-5 text-[#1F4D3A] dark:text-[#7AC4A4]" aria-hidden="true" />
              </div>

              {isApparel ? (
                <div className="mt-4 space-y-3 text-sm text-[#6B675F] dark:text-[#A7A094] leading-relaxed">
                  <p>
                    <strong className="font-medium text-[#1C1B18] dark:text-[#F5F2EB]">Cut profile:</strong>{' '}
                    {product.specs.Fit || 'True-to-size regular drape, pre-washed to minimize post-wash shrinkage.'}
                  </p>
                  {product.specs.Care && (
                    <p>
                      <strong className="font-medium text-[#1C1B18] dark:text-[#F5F2EB]">Care:</strong>{' '}
                      {product.specs.Care}
                    </p>
                  )}
                  <p className="text-xs text-[#1F4D3A] dark:text-[#7AC4A4]">
                    Use the Smart Size &amp; Fit helper directly beside the size selector above to match this cut against your past Kora apparel orders and measurements.
                  </p>
                </div>
              ) : (
                <p className="mt-3 text-sm text-[#6B675F] dark:text-[#A7A094] leading-relaxed">
                  This piece is standard-sized ({product.specs.Dimensions || product.specs.Weight || product.specs.Format || 'universal fit'}). Low fit-related return risk (4% historical category average).
                </p>
              )}
            </section>

            {/* Eco & Material Impact */}
            {product.eco.available && (
              <section className="p-6 rounded-[20px] bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/8 dark:border-[#F5F2EB]/10">
                <div className="flex items-center justify-between">
                  <h2 className="font-editorial text-xl text-[#1C1B18] dark:text-[#F5F2EB]">
                    {t.ecoImpactTitle}
                  </h2>
                  <Leaf className="w-4 h-4 text-[#1F4D3A] dark:text-[#7AC4A4]" aria-hidden="true" />
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <dt className="text-[#6B675F] dark:text-[#A7A094]">Estimated footprint</dt>
                    <dd className="mt-0.5 font-medium tabular-nums text-[#1C1B18] dark:text-[#F5F2EB]">
                      {product.eco.carbonKg ?? '—'} kg CO₂e
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#6B675F] dark:text-[#A7A094]">Repairability</dt>
                    <dd className="mt-0.5 font-medium tabular-nums text-[#1C1B18] dark:text-[#F5F2EB]">
                      {product.eco.repairabilityScore ?? '—'} / 10
                    </dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-[#6B675F] dark:text-[#A7A094]">Materials & Packaging</dt>
                    <dd className="mt-0.5 text-[#1C1B18] dark:text-[#F5F2EB]">
                      {product.eco.materials} · {product.eco.packaging}
                    </dd>
                  </div>
                </dl>
              </section>
            )}
          </div>
        </div>

        {/* Review Truth Score + Verified Reviews + Write Review */}
        <section className="mt-12 p-6 sm:p-8 rounded-[20px] bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/8 dark:border-[#F5F2EB]/10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-4 flex flex-col items-start gap-4">
              <div>
                <p className="text-xs text-[#6B675F] dark:text-[#A7A094]">AI authenticity audit</p>
                <h2 className="mt-1 font-editorial text-2xl text-[#1C1B18] dark:text-[#F5F2EB]">
                  {t.reviewTruthTitle}
                </h2>
              </div>

              <div className="flex items-center gap-6">
                <TruthGauge score={liveTruth.truthScore} grade={liveTruth.grade} />
                <div className="text-xs space-y-1.5 tabular-nums text-[#6B675F] dark:text-[#A7A094]">
                  <p>
                    Adjusted rating:{' '}
                    <strong className="text-[#1C1B18] dark:text-[#F5F2EB]">{liveTruth.adjustedRating} / 5</strong>
                  </p>
                  <p>Raw rating: {liveTruth.rawRating} / 5</p>
                  <p>Verified buyers: {liveTruth.verifiedCount} / {liveTruth.totalReviews}</p>
                  {liveTruth.flaggedCount > 0 && (
                    <p className="font-medium text-[#B83B24] dark:text-[#F59D8C]">
                      {liveTruth.flaggedCount} suspicious {liveTruth.flaggedCount === 1 ? 'review' : 'reviews'} filtered
                    </p>
                  )}
                </div>
              </div>

              <p className="text-sm text-[#6B675F] dark:text-[#A7A094] leading-relaxed">{liveTruth.summary}</p>
            </div>

            <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-6">
              <div>
                <h3 className="text-sm font-semibold text-[#1F4D3A] dark:text-[#7AC4A4]">
                  Real buyer pros (with evidence)
                </h3>
                <ul className="mt-3 space-y-2 text-sm text-[#1C1B18] dark:text-[#F5F2EB]">
                  {liveTruth.pros.map((pro) => (
                    <li key={pro.point} className="flex items-start gap-2">
                      <Check className="w-4 h-4 mt-0.5 text-[#1F4D3A] dark:text-[#7AC4A4] shrink-0" aria-hidden="true" />
                      <span>
                        {pro.point}{' '}
                        <span className="text-xs text-[#6B675F] dark:text-[#A7A094] tabular-nums">
                          ({pro.evidenceCount} mention{pro.evidenceCount > 1 ? 's' : ''})
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                <h3 className="text-sm font-semibold text-[#8A5300] dark:text-[#F2A93B]">
                  Honest cons & watch-outs
                </h3>
                <ul className="mt-3 space-y-2 text-sm text-[#1C1B18] dark:text-[#F5F2EB]">
                  {liveTruth.cons.map((con) => (
                    <li key={con.point} className="flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 mt-0.5 text-[#E8715A] shrink-0" aria-hidden="true" />
                      <span>
                        {con.point}{' '}
                        <span className="text-xs text-[#6B675F] dark:text-[#A7A094] tabular-nums">
                          ({con.evidenceCount})
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>

          {/* Individual Reviews + Suspicious Flag Transparency */}
          <div className="mt-8 pt-6 border-t border-[#1C1B18]/8 dark:border-[#F5F2EB]/10 grid grid-cols-1 lg:grid-cols-12 gap-8">
            <div className="lg:col-span-7 space-y-5">
              {product.reviews.map((rev) => {
                const flagged = liveTruth.flaggedReviews.find((f) => f.reviewId === rev.id);
                return (
                  <article
                    key={rev.id}
                    className={`pb-5 border-b border-[#1C1B18]/8 dark:border-[#F5F2EB]/10 last:border-b-0 ${
                      flagged ? 'opacity-70' : ''
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#6B675F] dark:text-[#A7A094]">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-[#1C1B18] dark:text-[#F5F2EB]">{rev.author}</span>
                        <span aria-hidden="true">·</span>
                        <span>{rev.verifiedPurchase ? 'Verified purchase' : 'Unverified reviewer'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{rev.createdAt}</span>
                      </div>
                      <span className="inline-flex items-center gap-1 font-medium text-[#1C1B18] dark:text-[#F5F2EB] tabular-nums">
                        <Star className="w-3.5 h-3.5 fill-[#F2A93B] text-[#F2A93B]" aria-hidden="true" />
                        {rev.rating}.0
                      </span>
                    </div>
                    <h4 className="mt-1.5 text-sm font-semibold text-[#1C1B18] dark:text-[#F5F2EB]">{rev.title}</h4>
                    <p className="mt-1 text-sm text-[#6B675F] dark:text-[#A7A094] leading-relaxed">{rev.body}</p>
                    {flagged && (
                      <p className="mt-2 text-xs font-medium text-[#B83B24] dark:text-[#F59D8C]">
                        Excluded from Truth Score: {flagged.reasons.join('; ')}.
                      </p>
                    )}
                  </article>
                );
              })}
            </div>

            {/* Submit Review Form */}
            <form
              onSubmit={handleSubmitReview}
              className="lg:col-span-5 p-5 rounded-2xl bg-[#FAF7F2] dark:bg-[#24201A] space-y-3"
            >
              <h3 className="font-editorial text-lg text-[#1C1B18] dark:text-[#F5F2EB]">
                Share an honest review
              </h3>
              <div>
                <label htmlFor="rev-author" className="block text-xs text-[#6B675F] dark:text-[#A7A094]">
                  Your name
                </label>
                <input
                  id="rev-author"
                  type="text"
                  required
                  value={reviewAuthor}
                  onChange={(e) => setReviewAuthor(e.target.value)}
                  placeholder="e.g. Priya Sen"
                  className="mt-1 w-full px-3 py-2 text-sm rounded-xl bg-[#FFFFFF] dark:bg-[#14120F] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15"
                />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label htmlFor="rev-title" className="block text-xs text-[#6B675F] dark:text-[#A7A094]">
                    Headline
                  </label>
                  <input
                    id="rev-title"
                    type="text"
                    required
                    value={reviewTitle}
                    onChange={(e) => setReviewTitle(e.target.value)}
                    placeholder="What stood out?"
                    className="mt-1 w-full px-3 py-2 text-sm rounded-xl bg-[#FFFFFF] dark:bg-[#14120F] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15"
                  />
                </div>
                <div>
                  <label htmlFor="rev-rating" className="block text-xs text-[#6B675F] dark:text-[#A7A094]">
                    Rating
                  </label>
                  <select
                    id="rev-rating"
                    value={reviewRating}
                    onChange={(e) => setReviewRating(Number(e.target.value))}
                    className="mt-1 w-full px-3 py-2 text-sm rounded-xl bg-[#FFFFFF] dark:bg-[#14120F] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15"
                  >
                    {[5, 4, 3, 2, 1].map((n) => (
                      <option key={n} value={n}>
                        {n} ★
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label htmlFor="rev-body" className="block text-xs text-[#6B675F] dark:text-[#A7A094]">
                  Your experience (mention fit, materials, or trade-offs)
                </label>
                <textarea
                  id="rev-body"
                  rows={3}
                  required
                  value={reviewBody}
                  onChange={(e) => setReviewBody(e.target.value)}
                  className="mt-1 w-full px-3 py-2 text-sm rounded-xl bg-[#FFFFFF] dark:bg-[#14120F] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2.5 px-4 rounded-xl text-xs font-medium bg-[#1F4D3A] hover:bg-[#173C2D] text-white cursor-pointer"
              >
                Publish review
              </button>
              {reviewFeedback && (
                <p role="status" className="text-xs text-[#1F4D3A] dark:text-[#7AC4A4]">
                  {reviewFeedback}
                </p>
              )}
            </form>
          </div>
        </section>

        {/* Seller Trust & Scam Shield */}
        <section className="mt-8 p-6 sm:p-7 rounded-[20px] bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/8 dark:border-[#F5F2EB]/10">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-6 h-6 text-[#1F4D3A] dark:text-[#7AC4A4] shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <p className="text-xs text-[#6B675F] dark:text-[#A7A094]">
                  {t.sellerTrustTitle} <span aria-hidden="true">·</span> {product.seller.badge}
                </p>
                <h2 className="font-editorial text-xl text-[#1C1B18] dark:text-[#F5F2EB]">
                  {product.seller.name} — Trust {product.seller.trustScore}/100
                </h2>
                <p className="mt-1 text-xs text-[#6B675F] dark:text-[#A7A094] tabular-nums">
                  {product.seller.location} · Joined {product.seller.joinedYear} · GSTIN verified ·{' '}
                  {product.seller.fulfillmentRate}% on-time dispatch · {product.seller.disputeRate}% dispute rate
                </p>
                {product.seller.flags.length > 0 && (
                  <p className="mt-2 text-xs font-medium text-[#B83B24] dark:text-[#F59D8C]">
                    Active safety notice: {product.seller.flags.join(' ')}
                  </p>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setReportOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium border border-[#E8715A]/40 text-[#B83B24] dark:text-[#F59D8C] hover:bg-[#E8715A]/10 cursor-pointer whitespace-nowrap self-start md:self-center"
            >
              <Flag className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t.reportListing}</span>
            </button>
          </div>

          {reportDone && (
            <p role="status" className="mt-3 text-xs text-[#1F4D3A] dark:text-[#7AC4A4]">
              {reportDone}
            </p>
          )}

          {reportOpen && (
            <form onSubmit={handleSubmitReport} className="mt-5 pt-5 border-t border-[#1C1B18]/8 dark:border-[#F5F2EB]/10 grid grid-cols-1 md:grid-cols-3 gap-3">
              <select
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value as typeof reportReason)}
                aria-label="Reason for reporting listing"
                className="px-3 py-2 text-sm rounded-xl bg-[#FAF7F2] dark:bg-[#14120F] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15"
              >
                <option value="misleading_price">Inflated MRP / misleading price</option>
                <option value="fake_reviews">Suspected fake reviews</option>
                <option value="counterfeit_suspect">Counterfeit or misbranded item</option>
                <option value="phishing_link">Suspicious external link / scam</option>
                <option value="other">Other safety concern</option>
              </select>
              <input
                type="text"
                required
                minLength={8}
                value={reportDetails}
                onChange={(e) => setReportDetails(e.target.value)}
                placeholder="Describe what looks suspicious..."
                aria-label="Report details"
                className="px-3 py-2 text-sm rounded-xl bg-[#FAF7F2] dark:bg-[#14120F] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-xl text-xs font-medium bg-[#E8715A] hover:bg-[#D65D46] text-white cursor-pointer"
              >
                Submit to Scam Shield
              </button>
            </form>
          )}
        </section>
      </div>

      {/* Compact Sticky Buy Bar on Mobile (<= 15% mobile viewport height) */}
      <div className="md:hidden fixed bottom-0 inset-x-0 z-30 h-16 px-4 bg-[#FAF7F2]/95 dark:bg-[#14120F]/95 backdrop-blur-md border-t border-[#1C1B18]/10 dark:border-[#F5F2EB]/10 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs text-[#6B675F] dark:text-[#A7A094] truncate">{product.title}</p>
          <p className="text-base font-semibold tabular-nums text-[#1C1B18] dark:text-[#F5F2EB]">
            {formatINR(displayPrice)}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onAddToCart(product, selectedVariant?.id ?? 'default', true)}
          className="px-5 py-2.5 rounded-xl text-xs font-medium bg-[#1F4D3A] text-white whitespace-nowrap shrink-0 cursor-pointer"
        >
          {t.buyNow}
        </button>
      </div>
    </div>
  );
}
