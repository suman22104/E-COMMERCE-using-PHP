/**
 * Core domain types for Kora — Trust-First AI Commerce.
 * Shared cleanly between the Express backend and React frontend.
 */

export type Locale = 'en' | 'hi' | 'bn';

export type UserRole = 'customer' | 'seller' | 'admin';

export type FitSurveyVerdict =
  | 'too_tight'
  | 'slightly_tight'
  | 'just_right'
  | 'slightly_loose'
  | 'too_loose';

export type FitAreaTag = 'Shoulders' | 'Chest' | 'Length' | 'Sleeves';

export interface FitFeedbackEntry {
  orderId: string;
  productId: string;
  productTitle: string;
  variantLabel: string;
  verdict: FitSurveyVerdict;
  fitAreas?: FitAreaTag[];
  notes?: string;
  submittedAt: string;
}

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  createdAt: string;
  aiProfile: {
    heightCm?: number;
    weightKg?: number;
    fitPreference: 'slim' | 'regular' | 'relaxed';
    pastSizes: Array<{
      category: string;
      size: string;
      returned: boolean;
      reason?: string;
      productId?: string;
      productTitle?: string;
      orderId?: string;
      fitVerdict?: FitSurveyVerdict;
      fitAreas?: FitAreaTag[];
      submittedAt?: string;
    }>;
    recentInterests: string[];
    personalizationEnabled: boolean;
  };
}

export interface SellerProfile {
  id: string;
  name: string;
  location: string;
  joinedYear: number;
  trustScore: number; // 0-100
  verifiedGst: boolean;
  fulfillmentRate: number; // percentage
  disputeRate: number; // percentage
  flags: string[];
  badge: 'Verified Craft Partner' | 'Trusted Seller' | 'Under Review';
}

export interface ProductVariant {
  id: string;
  label: string; // e.g., "M", "L", "Natural Oak", "Sage"
  kind: 'size' | 'finish' | 'edition';
  sku: string;
  priceDelta: number;
  stock: number;
}

export interface PricePoint {
  date: string; // YYYY-MM-DD
  price: number;
  event?: string;
}

export interface ProductReview {
  id: string;
  productId: string;
  author: string;
  rating: number; // 1-5
  title: string;
  body: string;
  createdAt: string;
  verifiedPurchase: boolean;
  helpfulCount: number;
  accountAgeDays: number;
  reviewBurstGroup?: string;
  incentivizedHint?: boolean;
}

export interface EcoImpact {
  available: boolean;
  carbonKg?: number;
  materials?: string;
  packaging?: string;
  repairabilityScore?: number; // 1-10
  origin?: string;
}

export interface Product {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  category: 'Gifts & Sport' | 'Study & Workspace' | 'Apparel' | 'Audio & Tech' | 'Home & Brew';
  collection: 'Father’s Day & Cricket' | 'Calm Study Desk' | 'Everyday Craft';
  description: string;
  image: string;
  gallery: string[];
  price: number; // INR current selling price
  mrp: number; // INR maximum retail price
  gstRate: number; // e.g., 0.12 or 0.18
  deliveryFee: number; // 0 when free
  sellerId: string;
  variants: ProductVariant[];
  specs: Record<string, string>;
  tags: string[];
  priceHistory: PricePoint[];
  eco: EcoImpact;
  aiSummary: string;
  sizingCategory?: 'apparel' | 'none';
  sizeChart?: Record<string, { chestCm: [number, number]; heightCm: [number, number]; weightKg: [number, number] }>;
  featuredSpan?: 'wide' | 'tall' | 'standard';
  active: boolean;
}

export interface PriceTransparency {
  baseExTax: number;
  gstAmount: number;
  gstRatePercent: number;
  deliveryFee: number;
  discountFromMrp: number;
  discountPercent: number;
  discountAuthenticity: 'genuine_drop' | 'standard_mrp_gap' | 'inflated_mrp_warning';
  authenticityNote: string;
  couponDiscount: number;
  finalTotal: number;
}

export interface PriceSignal {
  verdict: 'Buy now' | 'Fair price' | 'Wait for drop';
  confidence: number; // 0-100
  reasoning: string;
  lowest90d: number;
  highest90d: number;
  average90d: number;
  percentVsAverage: number;
}

export interface ReviewTruthAnalysis {
  truthScore: number; // 0-100
  grade: 'High Trust' | 'Mixed Signals' | 'Caution Advised';
  totalReviews: number;
  verifiedCount: number;
  flaggedCount: number;
  adjustedRating: number;
  rawRating: number;
  pros: Array<{ point: string; evidenceCount: number }>;
  cons: Array<{ point: string; evidenceCount: number }>;
  flaggedReviews: Array<{ reviewId: string; author: string; reasons: string[] }>;
  summary: string;
}

export interface SizeRecommendation {
  recommendedSize: string;
  confidence: number;
  returnRiskPercent: number;
  returnRiskLabel: 'Low' | 'Moderate' | 'High';
  reasoning: string;
  alternativeSize?: string;
}

export interface CartItem {
  productId: string;
  variantId: string;
  quantity: number;
  addedBy?: string;
}

export interface SharedCart {
  code: string;
  title: string;
  createdBy: string;
  createdAt: string;
  participants: string[];
  items: Array<
    CartItem & {
      votesUp: string[];
      votesDown: string[];
      assignedTo?: string;
    }
  >;
  splitMode: 'equal' | 'assigned';
}

export interface SharedWishlist {
  code: string;
  title: string;
  createdBy: string;
  createdAt: string;
  productIds: string[];
}

export type OrderStatus =
  | 'confirmed'
  | 'packed'
  | 'shipped'
  | 'out_for_delivery'
  | 'delivered'
  | 'return_requested'
  | 'refunded';

export interface OrderRecord {
  id: string;
  idempotencyKey: string;
  createdAt: string;
  customerEmail: string;
  customerName: string;
  shippingAddress: string;
  paymentMethod: 'upi' | 'card' | 'cod';
  paymentStatus: 'paid_test' | 'cod_pending' | 'refunded';
  couponCode?: string;
  subtotal: number;
  taxTotal: number;
  deliveryTotal: number;
  discountTotal: number;
  grandTotal: number;
  status: OrderStatus;
  timeline: Array<{ status: OrderStatus; label: string; timestamp: string; completed: boolean }>;
  items: Array<{
    productId: string;
    productTitle: string;
    variantLabel: string;
    quantity: number;
    unitPrice: number;
    image: string;
  }>;
  returnReason?: string;
  deliveryFeedback?: {
    rating: number;
    comment?: string;
    submittedAt: string;
  };
  fitFeedback?: FitFeedbackEntry[];
}

export interface ListingReport {
  id: string;
  productId: string;
  productTitle: string;
  sellerId: string;
  reason: 'counterfeit_suspect' | 'misleading_price' | 'fake_reviews' | 'phishing_link' | 'other';
  details: string;
  reporterEmail: string;
  status: 'open' | 'investigating' | 'resolved';
  createdAt: string;
}

export interface AIDecisionLog {
  id: string;
  feature: 'concierge' | 'visual_search' | 'compare' | 'bundle' | 'review_truth' | 'voice_transcribe';
  promptSnippet: string;
  recommendedIds: string[];
  provider: string;
  cached: boolean;
  latencyMs: number;
  estimatedCostInr: number;
  feedback?: 'up' | 'down';
  createdAt: string;
}

export interface ConciergeResponse {
  logId: string;
  aiGenerated: true;
  provider: string;
  cached: boolean;
  message: string;
  clarifyingQuestion?: string;
  picks: Array<{
    productId: string;
    whyItFits: string;
    honestCaveat: string;
  }>;
}

export interface CompareResponse {
  logId: string;
  aiGenerated: true;
  provider: string;
  headline: string;
  verdicts: Array<{
    productId: string;
    chooseIf: string;
    skipIf: string;
    bestForLabel: string;
  }>;
  bottomLine: string;
}

export interface BundleResponse {
  logId: string;
  aiGenerated: true;
  provider: string;
  goal: string;
  budget: number;
  totalPrice: number;
  summary: string;
  slots: Array<{
    slotName: string;
    selectedProductId: string;
    whyChosen: string;
    alternativeProductIds: string[];
  }>;
}
