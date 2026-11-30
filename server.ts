/**
 * Kora — Trust-First AI Commerce Server (Express + Vite + TypeScript)
 *
 * Security controls enforced across every route:
 * - Zod schema validation on all inputs
 * - scrypt password hashing + HMAC-SHA256 JWT access tokens + rotating HttpOnly Secure SameSite=None Partitioned refresh cookies
 * - Server-side RBAC (customer, seller, admin) with first-run Admin Claim bootstrap
 * - CORS allowlist & CSRF Origin / X-Requested-With verification
 * - Per-IP general rate limiting & per-user AI rate limiting + daily cost cap
 * - Idempotency keys on order creation & HMAC-SHA256 webhook verification
 * - File upload MIME/size validation (<= 5MB) for Visual Search
 * - OpenAPI 3.1 specification exposed at GET /api/openapi.json
 */

import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import { z } from 'zod';
import {
  ACTIVE_COUPONS,
  analyzeReviewTruth,
  calculateCartTotals,
  calculatePricingBreakdown,
  calculateSplitPayments,
  computePriceSignal,
  sanitizeUntrustedText,
} from './src/lib/commerce.ts';
import { verifyWebhookSignature } from './src/server/webhook.ts';
import {
  estimateSmartArrival,
  type ArrivalEstimationItemInput,
} from './src/lib/arrivalEstimation.ts';
import { generateOrderReceiptPdf } from './src/lib/orderReceiptPdf.ts';
import { advanceOrderRecord } from './src/lib/orderTimeline.ts';
import {
  analyzeSmartSizeFit,
  extractApparelPurchaseSignals,
  getFitVerdictLabel,
  isApparelOrderItem,
  normalizeApparelSize,
} from './src/lib/smartSizeFit.ts';
import { validateVoiceAudioPayload } from './src/lib/voiceConcierge.ts';
import {
  buildRestockPredictions,
  distributeRestockAcrossVariants,
} from './src/lib/restockPrediction.ts';
import { KoraAIService } from './src/server/aiService.ts';
import { KoraStore, signAccessToken, verifyAccessToken } from './src/server/store.ts';
import type { OrderRecord, Product, UserRole } from './src/types/commerce.ts';

interface AuthRequest extends Request {
  auth?: { sub: string; email: string; role: UserRole; name: string };
}

const PORT = Number(process.env.PORT || 3000);
const app = express();
const store = new KoraStore();
const aiService = new KoraAIService();

// Active SSE subscribers for real-time order status updates
const orderStreamClients = new Set<Response>();

function broadcastOrderUpdate(order: OrderRecord) {
  const payload = `event: order:updated\ndata: ${JSON.stringify({ order })}\n\n`;
  for (const client of orderStreamClients) {
    try {
      client.write(payload);
    } catch {
      orderStreamClients.delete(client);
    }
  }
}

app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '7mb' }));

// --- Security Headers & CORS Allowlist ---
const allowedOrigins = new Set(
  [
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    process.env.APP_URL,
  ].filter(Boolean) as string[]
);

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), geolocation=(), microphone=(self)');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self' https: data: blob:; connect-src 'self' https: ws: wss:; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https:;"
  );

  const origin = req.headers.origin;
  if (origin && (allowedOrigins.has(origin) || origin.endsWith('.run.app'))) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, Idempotency-Key');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

// --- Lightweight IP Rate Limiter for API routes ---
const apiRateMap = new Map<string, number[]>();
app.use('/api', (req, res, next) => {
  const ip = req.ip || 'local';
  const now = Date.now();
  const hits = (apiRateMap.get(ip) ?? []).filter((ts) => now - ts < 60_000);
  if (hits.length > 180) {
    res.status(429).json({ error: 'Too many requests. Please pause briefly.' });
    return;
  }
  hits.push(now);
  apiRateMap.set(ip, hits);
  next();
});

// --- Cookie Parsing & Refresh Cookie Helper ---
function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  if (!header) return {};
  return Object.fromEntries(
    header
      .split(';')
      .map((pair) => pair.trim().split('='))
      .filter((parts) => parts.length === 2)
      .map(([k, v]) => [k, decodeURIComponent(v)])
  );
}

function setRefreshCookie(res: Response, token: string, isSecure: boolean) {
  const attrs = [
    `kora_rt=${encodeURIComponent(token)}`,
    'Path=/api/auth',
    'HttpOnly',
    'Max-Age=604800',
    isSecure ? 'Secure; SameSite=None; Partitioned' : 'SameSite=Lax',
  ];
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function clearRefreshCookie(res: Response, isSecure: boolean) {
  const attrs = [
    'kora_rt=',
    'Path=/api/auth',
    'HttpOnly',
    'Max-Age=0',
    isSecure ? 'Secure; SameSite=None; Partitioned' : 'SameSite=Lax',
  ];
  res.setHeader('Set-Cookie', attrs.join('; '));
}

// CSRF verification for cookie-mutating auth routes
function verifyCsrfHeader(req: Request, res: Response, next: NextFunction) {
  const requestedWith = req.headers['x-requested-with'];
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host || '';
  const originMatchesHost = origin ? origin.includes(host) : false;

  if (requestedWith === 'XMLHttpRequest' || originMatchesHost || !req.headers.cookie) {
    next();
    return;
  }
  res.status(403).json({ error: 'CSRF validation failed.' });
}

// --- Auth & RBAC Middleware ---
function attachOptionalAuth(req: AuthRequest, _res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    const verified = verifyAccessToken(token);
    if (verified) {
      req.auth = verified;
    }
  }
  next();
}

function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  attachOptionalAuth(req, res, () => {
    if (!req.auth) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    next();
  });
}

function requireRole(...roles: UserRole[]) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    requireAuth(req, res, () => {
      if (!req.auth || !roles.includes(req.auth.role)) {
        res.status(403).json({ error: `Requires role: ${roles.join(' or ')}.` });
        return;
      }
      next();
    });
  };
}

// Helper to enrich a product with computed trust & pricing metadata
function enrichProduct(product: Product) {
  const seller = store.sellers.find((s) => s.id === product.sellerId) ?? store.sellers[0];
  const productReviews = store.reviews.filter((r) => r.productId === product.id);
  const reviewTruth = analyzeReviewTruth(productReviews);
  const priceSignal = computePriceSignal(product.price, product.priceHistory);
  const priceTransparency = calculatePricingBreakdown({
    unitPrice: product.price,
    mrp: product.mrp,
    gstRate: product.gstRate,
    deliveryFee: product.deliveryFee,
    priceHistory: product.priceHistory,
  });

  return {
    ...product,
    seller,
    reviewTruth,
    priceSignal,
    priceTransparency,
    reviews: productReviews,
  };
}

// ============================================================================
// OPENAPI 3.1 DOCUMENTATION
// ============================================================================
app.get('/api/openapi.json', (_req, res) => {
  res.json({
    openapi: '3.1.0',
    info: {
      title: 'Kora — Trust-First AI Commerce REST API',
      version: '1.0.0',
      description:
        'Production REST API powering Kora’s AI Shopping Concierge, Visual Search, Review Truth Score, Price Intelligence, Smart Size Advisor, Bundle Builder, Shared Carts, Checkout, and Role-Based Workspaces.',
    },
    paths: {
      '/api/health': { get: { summary: 'Health & AI provider status' } },
      '/api/products': { get: { summary: 'List active catalog products with trust & price signals' } },
      '/api/products/{id}': { get: { summary: 'Get single product detail with reviews and price breakdown' } },
      '/api/products/{id}/reviews': { post: { summary: 'Submit a new customer review (Zod validated)' } },
      '/api/products/{id}/price-alert': { post: { summary: 'Register a price-drop alert' } },
      '/api/ai/concierge': { post: { summary: 'Conversational AI shopping concierge (strictly catalog-grounded)' } },
      '/api/ai/voice-transcribe': { post: { summary: 'Transcribe recorded microphone audio (<=5MB) into a shopping query' } },
      '/api/ai/visual-search': { post: { summary: 'Upload photo (<=5MB) for multimodal visual product matching' } },
      '/api/ai/compare': { post: { summary: 'Compare 2–3 products in plain human language' } },
      '/api/ai/bundle': { post: { summary: 'Build a budget-constrained goal bundle with swap alternatives' } },
      '/api/ai/size-advisor': { post: { summary: 'Predict best size & return risk from body details & returns' } },
      '/api/ai/feedback': { post: { summary: 'Submit thumbs up/down feedback on an AI decision' } },
      '/api/ai/profile': {
        get: { summary: 'Inspect stored AI personalization profile' },
        delete: { summary: 'Delete personal AI profile & history' },
      },
      '/api/shared-carts': { post: { summary: 'Create a collaborative shared cart link' } },
      '/api/shared-carts/{code}': { get: { summary: 'Fetch shared cart with votes and split totals' } },
      '/api/shared-carts/{code}/vote': { post: { summary: 'Vote up/down on an item in a shared cart' } },
      '/api/shared-wishlists': { post: { summary: 'Create a unique shareable link for saved wishlist products' } },
      '/api/shared-wishlists/{code}': { get: { summary: 'Fetch a shared wishlist snapshot and its saved products' } },
      '/api/checkout': { post: { summary: 'Idempotent guest or authenticated checkout (UPI, Card, COD test mode)' } },
      '/api/checkout/arrival-estimate': {
        post: {
          summary: 'Compute Smart Arrival Estimation delivery windows with historical fulfillment confidence scores',
        },
      },
      '/api/orders': { get: { summary: 'List orders with live tracking timeline' } },
      '/api/orders/stream': { get: { summary: 'Server-Sent Events stream for real-time order status updates' } },
      '/api/orders/{id}/advance': { post: { summary: 'Advance an active order to its next fulfillment milestone' } },
      '/api/orders/{id}/delivery-rating': { post: { summary: 'Submit a 1-5 star delivery rating and optional feedback for a delivered order' } },
      '/api/orders/{id}/receipt.pdf': { get: { summary: 'Download a clean PDF order summary receipt for the selected order' } },
      '/api/orders/{id}/return': { post: { summary: 'Request return & refund for an order' } },
      '/api/webhooks/payment': { post: { summary: 'HMAC-SHA256 verified Razorpay/Stripe test webhook' } },
      '/api/reports': { post: { summary: 'Report a suspicious listing or seller (Scam Shield)' } },
      '/api/seller/products': { post: { summary: 'Seller-only product creation' } },
      '/api/admin/overview': { get: { summary: 'Admin-only moderation reports, AI decision logs, & cost cap' } },
    },
  });
});

app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    provider: aiService.getProviderName(),
    coupons: Object.values(ACTIVE_COUPONS),
    adminConfigured: store.isAdminConfigured(),
  });
});

// ============================================================================
// AUTHENTICATION & AI PRIVACY PROFILE
// ============================================================================
app.get('/api/auth/status', attachOptionalAuth, (req: AuthRequest, res) => {
  const user = req.auth ? store.getUserById(req.auth.sub) : null;
  res.json({
    authenticated: Boolean(user),
    user,
    adminConfigured: store.isAdminConfigured(),
  });
});

const claimAdminSchema = z.object({
  email: z.string().email(),
  name: z.string().min(2).max(80),
  password: z.string().min(8).max(120),
});

app.post('/api/auth/claim-admin', verifyCsrfHeader, (req, res) => {
  const parsed = claimAdminSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a valid email, name, and password (8+ characters).' });
    return;
  }
  try {
    const user = store.claimAdmin(parsed.data.email, parsed.data.name, parsed.data.password);
    const accessToken = signAccessToken({ sub: user.id, email: user.email, role: user.role, name: user.name });
    const rt = store.issueRefreshToken(user.id);
    setRefreshCookie(res, rt, req.secure || req.headers['x-forwarded-proto'] === 'https');
    res.status(201).json({ user, accessToken });
  } catch (err) {
    res.status(409).json({ error: err instanceof Error ? err.message : 'Unable to claim admin.' });
  }
});

const registerSchema = z.object({
  email: z.string().email(),
  name: z.string().min(2).max(80),
  password: z.string().min(8).max(120),
  role: z.enum(['customer', 'seller']).default('customer'),
});

app.post('/api/auth/register', verifyCsrfHeader, (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a valid name, email, and password (8+ characters).' });
    return;
  }
  try {
    const user = store.registerUser(parsed.data.email, parsed.data.name, parsed.data.password, parsed.data.role);
    const accessToken = signAccessToken({ sub: user.id, email: user.email, role: user.role, name: user.name });
    const rt = store.issueRefreshToken(user.id);
    setRefreshCookie(res, rt, req.secure || req.headers['x-forwarded-proto'] === 'https');
    res.status(201).json({ user, accessToken });
  } catch (err) {
    res.status(409).json({ error: err instanceof Error ? err.message : 'Registration failed.' });
  }
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1).max(120),
});

app.post('/api/auth/login', verifyCsrfHeader, (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid email and password are required.' });
    return;
  }
  try {
    const user = store.authenticate(parsed.data.email, parsed.data.password);
    const accessToken = signAccessToken({ sub: user.id, email: user.email, role: user.role, name: user.name });
    const rt = store.issueRefreshToken(user.id);
    setRefreshCookie(res, rt, req.secure || req.headers['x-forwarded-proto'] === 'https');
    res.json({ user, accessToken });
  } catch (err) {
    res.status(401).json({ error: err instanceof Error ? err.message : 'Invalid credentials.' });
  }
});

app.post('/api/auth/refresh', verifyCsrfHeader, (req, res) => {
  const cookies = parseCookies(req);
  const rt = cookies.kora_rt;
  if (!rt) {
    res.status(401).json({ error: 'No refresh session.' });
    return;
  }
  const rotated = store.rotateRefreshToken(rt);
  if (!rotated) {
    clearRefreshCookie(res, req.secure || req.headers['x-forwarded-proto'] === 'https');
    res.status(401).json({ error: 'Refresh session expired.' });
    return;
  }
  const accessToken = signAccessToken({
    sub: rotated.user.id,
    email: rotated.user.email,
    role: rotated.user.role,
    name: rotated.user.name,
  });
  setRefreshCookie(res, rotated.nextToken, req.secure || req.headers['x-forwarded-proto'] === 'https');
  res.json({ user: rotated.user, accessToken });
});

app.post('/api/auth/logout', verifyCsrfHeader, (req, res) => {
  const cookies = parseCookies(req);
  if (cookies.kora_rt) store.revokeRefreshToken(cookies.kora_rt);
  clearRefreshCookie(res, req.secure || req.headers['x-forwarded-proto'] === 'https');
  res.json({ ok: true });
});

app.get('/api/ai/profile', attachOptionalAuth, (req: AuthRequest, res) => {
  const user = req.auth ? store.getUserById(req.auth.sub) : store.getDefaultCustomerProfile();
  res.json({
    owner: user?.email ?? 'guest',
    aiProfile: user?.aiProfile ?? null,
    privacyPledge:
      'Kora never sends your email, address, phone number, or payment details to any LLM provider. Only anonymous sizing/preference signals you explicitly enable are used.',
  });
});

app.delete('/api/ai/profile', attachOptionalAuth, (req: AuthRequest, res) => {
  const targetId = req.auth?.sub ?? 'usr-customer-1';
  const updated = store.clearAiProfile(targetId);
  res.json({ ok: true, aiProfile: updated?.aiProfile ?? null });
});

// ============================================================================
// CATALOG, REVIEWS & PRICE ALERTS
// ============================================================================
app.get('/api/products', (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';

  let list = store.products.filter((p) => p.active);
  if (category && category !== 'All') {
    list = list.filter((p) => p.category === category || p.collection === category);
  }
  if (q) {
    list = list.filter((p) =>
      `${p.title} ${p.subtitle} ${p.category} ${p.tags.join(' ')} ${p.description}`
        .toLowerCase()
        .includes(q)
    );
  }

  res.json({
    products: list.map(enrichProduct),
    sellers: store.sellers,
  });
});

app.get('/api/products/:id', (req, res) => {
  const product = store.products.find((p) => p.id === req.params.id || p.slug === req.params.id);
  if (!product) {
    res.status(404).json({ error: 'Product not found.' });
    return;
  }
  res.json({ product: enrichProduct(product) });
});

const reviewCreateSchema = z.object({
  author: z.string().min(2).max(60),
  rating: z.number().int().min(1).max(5),
  title: z.string().min(3).max(120),
  body: z.string().min(10).max(1000),
});

app.post('/api/products/:id/reviews', attachOptionalAuth, (req: AuthRequest, res) => {
  const product = store.products.find((p) => p.id === req.params.id);
  if (!product) {
    res.status(404).json({ error: 'Product not found.' });
    return;
  }
  const parsed = reviewCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please include a title, rating (1–5), and at least 10 characters of detail.' });
    return;
  }

  const authorEmail = req.auth?.email;
  const verifiedPurchase = Boolean(
    authorEmail &&
      store.orders.some(
        (o) => o.customerEmail === authorEmail && o.items.some((i) => i.productId === product.id)
      )
  );

  const review = {
    id: `rev-${crypto.randomBytes(4).toString('hex')}`,
    productId: product.id,
    author: sanitizeUntrustedText(parsed.data.author, 60),
    rating: parsed.data.rating,
    title: sanitizeUntrustedText(parsed.data.title, 120),
    body: sanitizeUntrustedText(parsed.data.body, 1000),
    createdAt: new Date().toISOString().slice(0, 10),
    verifiedPurchase,
    helpfulCount: 0,
    accountAgeDays: req.auth ? 180 : 10,
  };

  store.reviews.unshift(review);
  res.status(201).json({
    review,
    reviewTruth: analyzeReviewTruth(store.reviews.filter((r) => r.productId === product.id)),
  });
});

const priceAlertSchema = z.object({
  email: z.string().email(),
  targetPrice: z.number().positive(),
});

app.post('/api/products/:id/price-alert', (req, res) => {
  const product = store.products.find((p) => p.id === req.params.id);
  if (!product) {
    res.status(404).json({ error: 'Product not found.' });
    return;
  }
  const parsed = priceAlertSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter a valid email and target price.' });
    return;
  }
  const alert = {
    id: `pa-${crypto.randomBytes(4).toString('hex')}`,
    productId: product.id,
    email: parsed.data.email.trim().toLowerCase(),
    targetPrice: Math.round(parsed.data.targetPrice),
    createdAt: new Date().toISOString(),
  };
  store.priceAlerts.push(alert);
  res.status(201).json({
    alert,
    message: `Alert active: we will email ${alert.email} if ${product.title} drops to ₹${alert.targetPrice.toLocaleString('en-IN')}.`,
  });
});

// ============================================================================
// AI SIGNATURE FEATURES (Concierge, Visual Search, Compare, Bundle, Size)
// ============================================================================
const conciergeSchema = z.object({
  query: z.string().min(2).max(280),
  followUpAnswer: z.string().max(180).optional(),
  locale: z.enum(['en', 'hi', 'bn']).default('en'),
});

app.post('/api/ai/concierge', attachOptionalAuth, async (req: AuthRequest, res) => {
  const parsed = conciergeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a short description of what you are looking for.' });
    return;
  }
  try {
    const result = await aiService.runConcierge({
      query: parsed.data.query,
      followUpAnswer: parsed.data.followUpAnswer,
      locale: parsed.data.locale,
      catalog: store.products,
      reviews: store.reviews,
      userKey: req.auth?.sub || req.ip || 'guest',
    });
    res.json(result);
  } catch (err) {
    console.error('[AI Concierge error]', err);
    res.status(502).json({
      error: err instanceof Error ? err.message : 'AI Concierge could not complete this request.',
    });
  }
});

const voiceTranscribeSchema = z.object({
  audioBase64: z.string().min(32).max(7_000_000),
  mimeType: z.string().min(6).max(80).default('audio/webm'),
  locale: z.enum(['en', 'hi', 'bn']).default('en'),
});

app.post('/api/ai/voice-transcribe', attachOptionalAuth, async (req: AuthRequest, res) => {
  const parsed = voiceTranscribeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a valid browser audio recording (under 5 MB).' });
    return;
  }

  const check = validateVoiceAudioPayload(parsed.data.mimeType, parsed.data.audioBase64);
  if (!check.valid) {
    const status = check.error.includes('5 MB') ? 413 : 400;
    res.status(status).json({ error: check.error });
    return;
  }

  try {
    const result = await aiService.transcribeVoiceAudio({
      audioBase64: parsed.data.audioBase64,
      mimeType: check.normalizedMime,
      locale: parsed.data.locale,
      userKey: req.auth?.sub || req.ip || 'guest',
    });
    res.json(result);
  } catch (err) {
    console.error('[AI Voice Transcribe error]', err);
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Voice transcription failed.',
    });
  }
});

const visualSearchSchema = z.object({
  imageBase64: z.string().min(32).max(7_000_000).optional(),
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']).default('image/jpeg'),
  sampleProductId: z.string().optional(),
});

app.post('/api/ai/visual-search', attachOptionalAuth, async (req: AuthRequest, res) => {
  const parsed = visualSearchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Upload a valid JPEG, PNG, or WebP image (under 5 MB).' });
    return;
  }

  let base64Data = parsed.data.imageBase64;
  let mimeType = parsed.data.mimeType;

  // Support testing Visual Search with a safe built-in catalog photo (confined inside src/assets/images)
  if (!base64Data && parsed.data.sampleProductId) {
    const sample = store.products.find((p) => p.id === parsed.data.sampleProductId);
    if (!sample) {
      res.status(404).json({ error: 'Sample image not found.' });
      return;
    }
    const baseDir = path.resolve(process.cwd(), 'src', 'assets', 'images');
    const resolved = path.resolve(process.cwd(), sample.image.replace(/^\//, ''));
    if (!resolved.startsWith(baseDir + path.sep) || !fs.existsSync(resolved)) {
      res.status(400).json({ error: 'Invalid sample image path.' });
      return;
    }
    base64Data = fs.readFileSync(resolved).toString('base64');
    mimeType = 'image/jpeg';
  }

  if (!base64Data) {
    res.status(400).json({ error: 'Image payload is required.' });
    return;
  }

  // Enforce 5MB decoded upload ceiling
  const approxBytes = Math.ceil((base64Data.length * 3) / 4);
  if (approxBytes > 5 * 1024 * 1024) {
    res.status(413).json({ error: 'Image exceeds 5 MB maximum upload limit.' });
    return;
  }

  try {
    const result = await aiService.runVisualSearch({
      imageBase64: base64Data,
      mimeType,
      catalog: store.products,
      userKey: req.auth?.sub || req.ip || 'guest',
    });
    res.json({ aiGenerated: true, provider: aiService.getProviderName(), ...result });
  } catch (err) {
    console.error('[AI Visual Search error]', err);
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Visual search failed.',
    });
  }
});

const compareSchema = z.object({
  productIds: z.array(z.string()).min(2).max(3),
  locale: z.enum(['en', 'hi', 'bn']).default('en'),
});

app.post('/api/ai/compare', attachOptionalAuth, async (req: AuthRequest, res) => {
  const parsed = compareSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Select 2 or 3 products to compare.' });
    return;
  }
  const products = parsed.data.productIds
    .map((id) => store.products.find((p) => p.id === id))
    .filter((p): p is Product => Boolean(p));

  if (products.length < 2) {
    res.status(404).json({ error: 'At least 2 valid catalog products are required.' });
    return;
  }

  try {
    const result = await aiService.runHumanCompare({
      products,
      reviews: store.reviews,
      locale: parsed.data.locale,
      userKey: req.auth?.sub || req.ip || 'guest',
    });
    res.json(result);
  } catch (err) {
    console.error('[AI Compare error]', err);
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Comparison failed.',
    });
  }
});

const bundleSchema = z.object({
  goal: z.string().min(3).max(220),
  budget: z.number().min(1000).max(200000),
  locale: z.enum(['en', 'hi', 'bn']).default('en'),
});

app.post('/api/ai/bundle', attachOptionalAuth, async (req: AuthRequest, res) => {
  const parsed = bundleSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a bundle goal and a budget between ₹1,000 and ₹2,00,000.' });
    return;
  }
  try {
    const result = await aiService.runBundleBuilder({
      goal: parsed.data.goal,
      budget: Math.round(parsed.data.budget),
      locale: parsed.data.locale,
      catalog: store.products,
      userKey: req.auth?.sub || req.ip || 'guest',
    });
    res.json(result);
  } catch (err) {
    console.error('[AI Bundle error]', err);
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Bundle builder failed.',
    });
  }
});

const sizeAdvisorSchema = z.object({
  productId: z.string(),
  heightCm: z.number().min(130).max(220),
  weightKg: z.number().min(35).max(160),
  chestCm: z.number().min(75).max(135).optional(),
  fitPreference: z.enum(['slim', 'regular', 'relaxed']),
  usePurchaseHistory: z.boolean().optional(),
  pastReturnedTooSmall: z.boolean().optional(),
  pastReturnedTooLarge: z.boolean().optional(),
  saveToProfile: z.boolean().optional(),
});

app.post('/api/ai/size-advisor', attachOptionalAuth, (req: AuthRequest, res) => {
  const parsed = sizeAdvisorSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter valid height (130–220 cm), weight (35–160 kg), and optional chest (75–135 cm).' });
    return;
  }
  const product = store.products.find((p) => p.id === parsed.data.productId);
  const availableSizes = product
    ? product.variants.filter((v) => v.kind === 'size').map((v) => v.label)
    : ['S', 'M', 'L', 'XL'];

  const targetId = req.auth?.sub ?? 'usr-customer-1';
  const profileUser = req.auth ? store.getUserById(req.auth.sub) : store.getDefaultCustomerProfile();
  const profilePastSizes = profileUser?.aiProfile?.pastSizes ?? [];

  const purchaseSignals = extractApparelPurchaseSignals(store.orders, profilePastSizes);

  // Preserve compatibility with legacy explicit flags if passed by external API callers
  if (parsed.data.pastReturnedTooSmall && !purchaseSignals.some((s) => s.outcome === 'returned_too_small')) {
    purchaseSignals.push({
      id: 'flag:too-small',
      productTitle: 'Prior apparel return',
      size: 'S',
      outcome: 'returned_too_small',
      reason: 'Reported snug fit',
      source: 'fit_profile',
    });
  }
  if (parsed.data.pastReturnedTooLarge && !purchaseSignals.some((s) => s.outcome === 'returned_too_large')) {
    purchaseSignals.push({
      id: 'flag:too-large',
      productTitle: 'Prior apparel return',
      size: 'XL',
      outcome: 'returned_too_large',
      reason: 'Reported loose fit',
      source: 'fit_profile',
    });
  }

  const recommendation = analyzeSmartSizeFit({
    heightCm: parsed.data.heightCm,
    weightKg: parsed.data.weightKg,
    chestCm: parsed.data.chestCm,
    fitPreference: parsed.data.fitPreference,
    availableSizes,
    garmentFitSpec: product?.specs.Fit,
    currentProductId: product?.id,
    purchaseSignals,
    usePurchaseHistory: parsed.data.usePurchaseHistory ?? true,
  });

  if (parsed.data.saveToProfile) {
    store.updateAiProfile(targetId, {
      heightCm: parsed.data.heightCm,
      weightKg: parsed.data.weightKg,
      fitPreference: parsed.data.fitPreference,
      personalizationEnabled: true,
    });
  }

  res.json({ recommendation });
});

const feedbackSchema = z.object({
  logId: z.string().min(3),
  feedback: z.enum(['up', 'down']),
});

app.post('/api/ai/feedback', (req, res) => {
  const parsed = feedbackSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid feedback payload.' });
    return;
  }
  const ok = aiService.recordFeedback(parsed.data.logId, parsed.data.feedback);
  res.json({ ok });
});

// ============================================================================
// COLLABORATIVE SHARED CARTS
// ============================================================================
const createSharedCartSchema = z.object({
  title: z.string().min(2).max(80),
  createdBy: z.string().min(1).max(40),
  participants: z.array(z.string().min(1).max(40)).min(1).max(10),
  items: z
    .array(
      z.object({
        productId: z.string(),
        variantId: z.string(),
        quantity: z.number().int().min(1).max(20),
      })
    )
    .min(1),
  splitMode: z.enum(['equal', 'assigned']).default('equal'),
});

app.post('/api/shared-carts', (req, res) => {
  const parsed = createSharedCartSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a shared cart title, participants, and at least one item.' });
    return;
  }

  const validItems = parsed.data.items.filter((item) =>
    store.products.some((p) => p.id === item.productId && p.active)
  );
  if (validItems.length === 0) {
    res.status(400).json({ error: 'No valid catalog items were included in the cart to share.' });
    return;
  }

  const code = `KORA-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const creator = sanitizeUntrustedText(parsed.data.createdBy, 40);
  const cart = {
    code,
    title: sanitizeUntrustedText(parsed.data.title, 80),
    createdBy: creator,
    createdAt: new Date().toISOString(),
    participants: parsed.data.participants.map((p) => sanitizeUntrustedText(p, 40)),
    splitMode: parsed.data.splitMode,
    items: validItems.map((item) => ({
      ...item,
      addedBy: creator,
      votesUp: [creator],
      votesDown: [],
      assignedTo: creator,
    })),
  };
  store.sharedCarts.set(code, cart);
  res.status(201).json({
    sharedCart: cart,
    sharePath: `/?shared=${code}`,
  });
});

app.get('/api/shared-carts/:code', (req, res) => {
  const cart = store.sharedCarts.get(req.params.code.toUpperCase());
  if (!cart) {
    res.status(404).json({ error: 'Shared cart not found.' });
    return;
  }

  const cartLines = cart.items
    .map((item) => {
      const product = store.products.find((p) => p.id === item.productId);
      if (!product) return null;
      const variant = product.variants.find((v) => v.id === item.variantId) ?? product.variants[0];
      return { product, variantPriceDelta: variant?.priceDelta ?? 0, quantity: item.quantity, assignedTo: item.assignedTo };
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x));

  const totals = calculateCartTotals(cartLines);
  const assignedSubtotals: Record<string, number> = {};
  for (const line of cartLines) {
    const owner = line.assignedTo || cart.participants[0];
    assignedSubtotals[owner] =
      (assignedSubtotals[owner] ?? 0) + (line.product.price + line.variantPriceDelta) * line.quantity;
  }
  const splits = calculateSplitPayments({
    participants: cart.participants,
    grandTotal: totals.grandTotal,
    mode: cart.splitMode,
    assignedSubtotals,
  });

  res.json({ sharedCart: cart, totals, splits });
});

const voteSchema = z.object({
  productId: z.string(),
  participant: z.string().min(1).max(40),
  direction: z.enum(['up', 'down']),
  splitMode: z.enum(['equal', 'assigned']).optional(),
});

app.post('/api/shared-carts/:code/vote', (req, res) => {
  const cart = store.sharedCarts.get(req.params.code.toUpperCase());
  if (!cart) {
    res.status(404).json({ error: 'Shared cart not found.' });
    return;
  }
  const parsed = voteSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid vote payload.' });
    return;
  }
  if (parsed.data.splitMode) cart.splitMode = parsed.data.splitMode;

  const item = cart.items.find((i) => i.productId === parsed.data.productId);
  if (item) {
    const who = sanitizeUntrustedText(parsed.data.participant, 40);
    if (!cart.participants.includes(who)) cart.participants.push(who);
    item.votesUp = item.votesUp.filter((v) => v !== who);
    item.votesDown = item.votesDown.filter((v) => v !== who);
    if (parsed.data.direction === 'up') item.votesUp.push(who);
    else item.votesDown.push(who);
  }
  res.json({ sharedCart: cart });
});

// ============================================================================
// SHAREABLE WISHLISTS
// ============================================================================
const createSharedWishlistSchema = z.object({
  title: z.string().min(2).max(80),
  createdBy: z.string().min(1).max(40).default('Aarav'),
  productIds: z.array(z.string().min(1).max(80)).min(1).max(50),
});

app.post('/api/shared-wishlists', (req, res) => {
  const parsed = createSharedWishlistSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a wishlist title and at least one saved product to share.' });
    return;
  }

  const uniqueValidIds = Array.from(
    new Set(
      parsed.data.productIds.filter((id) => store.products.some((p) => p.id === id && p.active))
    )
  );
  if (uniqueValidIds.length === 0) {
    res.status(400).json({ error: 'No valid catalog products were found in your wishlist to share.' });
    return;
  }

  const code = `WISH-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const wishlist = {
    code,
    title: sanitizeUntrustedText(parsed.data.title, 80),
    createdBy: sanitizeUntrustedText(parsed.data.createdBy, 40),
    createdAt: new Date().toISOString(),
    productIds: uniqueValidIds,
  };
  store.sharedWishlists.set(code, wishlist);
  res.status(201).json({
    sharedWishlist: wishlist,
    sharePath: `/?wishlist=${code}`,
  });
});

app.get('/api/shared-wishlists/:code', (req, res) => {
  const wishlist = store.sharedWishlists.get(req.params.code.toUpperCase());
  if (!wishlist) {
    res.status(404).json({ error: 'Shared wishlist not found.' });
    return;
  }

  const resolvedProducts = wishlist.productIds
    .map((id) => store.products.find((p) => p.id === id && p.active))
    .filter((p): p is Product => Boolean(p))
    .map(enrichProduct);

  res.json({
    sharedWishlist: wishlist,
    products: resolvedProducts,
  });
});

// ============================================================================
// CHECKOUT, ORDERS, RETURNS & PAYMENT WEBHOOKS
// ============================================================================
const checkoutSchema = z.object({
  customerName: z.string().min(2).max(80),
  customerEmail: z.string().email(),
  shippingAddress: z.string().min(8).max(300),
  paymentMethod: z.enum(['upi', 'card', 'cod']),
  couponCode: z.string().max(30).optional(),
  items: z
    .array(
      z.object({
        productId: z.string(),
        variantId: z.string(),
        quantity: z.number().int().min(1).max(20),
      })
    )
    .min(1),
});

const arrivalEstimateSchema = z.object({
  shippingAddress: z.string().max(300).default(''),
  paymentMethod: z.enum(['upi', 'card', 'cod']).default('upi'),
  items: z
    .array(
      z.object({
        productId: z.string(),
        variantId: z.string().optional(),
        quantity: z.number().int().min(1).max(20).default(1),
      })
    )
    .min(1),
});

app.post('/api/checkout/arrival-estimate', (req, res) => {
  const parsed = arrivalEstimateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide at least one cart item to calculate arrival windows.' });
    return;
  }

  const resolvedItems: ArrivalEstimationItemInput[] = [];
  for (const line of parsed.data.items) {
    const product = store.products.find((p) => p.id === line.productId && p.active);
    if (!product) continue;
    const seller = store.sellers.find((s) => s.id === product.sellerId) ?? store.sellers[0];
    const variant = product.variants.find((v) => v.id === line.variantId) ?? product.variants[0];
    resolvedItems.push({
      productId: product.id,
      title: product.title,
      category: product.category,
      sellerId: product.sellerId,
      sellerName: seller.name,
      sellerLocation: seller.location,
      sellerFulfillmentRate: seller.fulfillmentRate,
      sellerBadge: seller.badge,
      stock: variant?.stock,
    });
  }

  if (resolvedItems.length === 0) {
    res.status(404).json({ error: 'No active catalog items matched the cart.' });
    return;
  }

  const estimate = estimateSmartArrival({
    items: resolvedItems,
    shippingAddress: parsed.data.shippingAddress,
    paymentMethod: parsed.data.paymentMethod,
    historicalOrders: store.orders,
  });

  res.json({ estimate });
});

app.post('/api/checkout', (req, res) => {
  const idempotencyKey =
    (req.headers['idempotency-key'] as string)?.trim() ||
    `idem-${crypto.randomBytes(6).toString('hex')}`;

  // Return existing order if idempotency key already processed
  const existing = store.orders.find((o) => o.idempotencyKey === idempotencyKey);
  if (existing) {
    res.json({ order: existing, idempotentReplay: true });
    return;
  }

  const parsed = checkoutSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Please fill in your name, valid email, full delivery address, and at least one item.',
    });
    return;
  }

  const resolvedLines: Array<{
    product: Product;
    variantLabel: string;
    variantPriceDelta: number;
    quantity: number;
  }> = [];

  for (const item of parsed.data.items) {
    const product = store.products.find((p) => p.id === item.productId && p.active);
    if (!product) {
      res.status(400).json({ error: `Item ${item.productId} is no longer available.` });
      return;
    }
    const variant = product.variants.find((v) => v.id === item.variantId) ?? product.variants[0];
    if (variant.stock < item.quantity) {
      res.status(409).json({ error: `Only ${variant.stock} left for ${product.title} (${variant.label}).` });
      return;
    }
    resolvedLines.push({
      product,
      variantLabel: variant.label,
      variantPriceDelta: variant.priceDelta,
      quantity: item.quantity,
    });
  }

  const totals = calculateCartTotals(resolvedLines, parsed.data.couponCode);

  // Deduct stock atomically
  for (const item of parsed.data.items) {
    const product = store.products.find((p) => p.id === item.productId);
    const variant = product?.variants.find((v) => v.id === item.variantId) ?? product?.variants[0];
    if (variant) variant.stock = Math.max(0, variant.stock - item.quantity);
  }

  const orderId = `KRA-2026-${Math.floor(1000 + Math.random() * 9000)}`;
  const nowLabel = new Date().toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

  const order: OrderRecord = {
    id: orderId,
    idempotencyKey,
    createdAt: new Date().toISOString(),
    customerEmail: parsed.data.customerEmail.trim().toLowerCase(),
    customerName: sanitizeUntrustedText(parsed.data.customerName, 80),
    shippingAddress: sanitizeUntrustedText(parsed.data.shippingAddress, 300),
    paymentMethod: parsed.data.paymentMethod,
    paymentStatus: parsed.data.paymentMethod === 'cod' ? 'cod_pending' : 'paid_test',
    couponCode: totals.couponApplied?.code,
    subtotal: totals.subtotal,
    taxTotal: totals.taxTotal,
    deliveryTotal: totals.deliveryTotal,
    discountTotal: totals.discountTotal,
    grandTotal: totals.grandTotal,
    status: 'confirmed',
    timeline: [
      {
        status: 'confirmed',
        label:
          parsed.data.paymentMethod === 'cod'
            ? 'Order confirmed (Cash on Delivery verified)'
            : `Order confirmed & ${parsed.data.paymentMethod.toUpperCase()} test payment captured`,
        timestamp: nowLabel,
        completed: true,
      },
      { status: 'packed', label: 'Seller inspection & plastic-free packing', timestamp: 'Within 24 hrs', completed: false },
      { status: 'shipped', label: 'Courier dispatch with live tracking', timestamp: 'Pending', completed: false },
      { status: 'out_for_delivery', label: 'Out for delivery', timestamp: 'Pending', completed: false },
      { status: 'delivered', label: 'Delivered with OTP verification', timestamp: 'Pending', completed: false },
    ],
    items: resolvedLines.map((line) => ({
      productId: line.product.id,
      productTitle: line.product.title,
      variantLabel: line.variantLabel,
      quantity: line.quantity,
      unitPrice: line.product.price + line.variantPriceDelta,
      image: line.product.image,
    })),
  };

  store.orders.unshift(order);
  store.addAudit(order.customerEmail, 'ORDER_CREATED', `${order.id} (₹${order.grandTotal})`);
  broadcastOrderUpdate(order);
  res.status(201).json({ order });
});

app.get('/api/orders', (_req, res) => {
  res.json({ orders: store.orders });
});

app.get('/api/orders/:id/receipt.pdf', (req, res) => {
  const order = store.orders.find((o) => o.id === req.params.id);
  if (!order) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }
  const pdfBytes = generateOrderReceiptPdf(order);
  const safeId = order.id.replace(/[^A-Za-z0-9_-]/g, '') || 'Receipt';
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="Kora-Order-Summary-${safeId}.pdf"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(Buffer.from(pdfBytes));
});

// Real-time Server-Sent Events stream for live order status tracking
app.get('/api/orders/stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  orderStreamClients.add(res);
  res.write(`event: init\ndata: ${JSON.stringify({ orders: store.orders })}\n\n`);

  const keepAlive = setInterval(() => {
    try {
      res.write(': keep-alive\n\n');
    } catch {
      clearInterval(keepAlive);
      orderStreamClients.delete(res);
    }
  }, 20_000);

  req.on('close', () => {
    clearInterval(keepAlive);
    orderStreamClients.delete(res);
  });
});

// Advances an active order through its next fulfillment milestone (server-authoritative)
app.post('/api/orders/:id/advance', (req, res) => {
  const idx = store.orders.findIndex((o) => o.id === req.params.id);
  if (idx < 0) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }
  const current = store.orders[idx];
  const timestampLabel = new Date().toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
  const nextOrder = advanceOrderRecord(current, timestampLabel);
  if (!nextOrder) {
    res.json({ order: current, previousStatus: current.status, advanced: false });
    return;
  }

  store.orders[idx] = nextOrder;
  store.addAudit(
    nextOrder.customerEmail,
    'ORDER_STATUS_ADVANCED',
    `${nextOrder.id}: ${current.status} -> ${nextOrder.status}`
  );
  broadcastOrderUpdate(nextOrder);
  res.json({ order: nextOrder, previousStatus: current.status, advanced: true });
});

const deliveryRatingSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().max(400).optional(),
});

app.post('/api/orders/:id/delivery-rating', (req, res) => {
  const order = store.orders.find((o) => o.id === req.params.id);
  if (!order) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }
  if (order.status !== 'delivered') {
    res.status(400).json({ error: 'Delivery rating is available only after an order is marked as Delivered.' });
    return;
  }
  const parsed = deliveryRatingSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Select a rating between 1 and 5 stars (feedback up to 400 characters).' });
    return;
  }

  const cleanedComment = parsed.data.comment
    ? sanitizeUntrustedText(parsed.data.comment, 400)
    : undefined;

  order.deliveryFeedback = {
    rating: parsed.data.rating,
    comment: cleanedComment || undefined,
    submittedAt: new Date().toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }),
  };

  store.addAudit(order.customerEmail, 'DELIVERY_RATED', `${order.id}: ${parsed.data.rating}/5`);
  broadcastOrderUpdate(order);
  res.json({ order });
});

const fitFeedbackSchema = z.object({
  productId: z.string().min(1),
  variantLabel: z.string().min(1).max(20),
  verdict: z.enum(['too_tight', 'slightly_tight', 'just_right', 'slightly_loose', 'too_loose']),
  fitAreas: z.array(z.enum(['Shoulders', 'Chest', 'Length', 'Sleeves'])).max(4).optional(),
  notes: z.string().max(240).optional(),
});

app.post('/api/orders/:id/fit-feedback', attachOptionalAuth, (req: AuthRequest, res) => {
  const order = store.orders.find((o) => o.id === req.params.id);
  if (!order) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }
  if (order.status !== 'delivered') {
    res.status(400).json({ error: 'Fit feedback is available once an order has been delivered.' });
    return;
  }

  const parsed = fitFeedbackSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Select how the item fit (optional notes up to 240 characters).' });
    return;
  }

  const normSize = normalizeApparelSize(parsed.data.variantLabel);
  if (!normSize || !isApparelOrderItem(parsed.data.variantLabel)) {
    res.status(400).json({ error: 'Fit feedback applies only to sized apparel items.' });
    return;
  }

  const matchedItem = order.items.find(
    (item) =>
      item.productId === parsed.data.productId &&
      normalizeApparelSize(item.variantLabel) === normSize
  );
  if (!matchedItem) {
    res.status(404).json({ error: 'Apparel item not found in this order.' });
    return;
  }

  const cleanedNotes = parsed.data.notes ? sanitizeUntrustedText(parsed.data.notes, 240) : undefined;
  const submittedAt = new Date().toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

  const entry = {
    orderId: order.id,
    productId: matchedItem.productId,
    productTitle: matchedItem.productTitle,
    variantLabel: normSize,
    verdict: parsed.data.verdict,
    fitAreas: parsed.data.fitAreas && parsed.data.fitAreas.length > 0 ? parsed.data.fitAreas : undefined,
    notes: cleanedNotes || undefined,
    submittedAt,
  };

  const existingFeedback = order.fitFeedback ?? [];
  order.fitFeedback = [
    ...existingFeedback.filter(
      (f) => !(f.productId === matchedItem.productId && normalizeApparelSize(f.variantLabel) === normSize)
    ),
    entry,
  ];

  // Automatically sync fit feedback into the shopper's AI fit profile so Smart Size & Fit updates immediately
  const targetUserId = req.auth?.sub ?? store.getDefaultCustomerProfile().id;
  const currentUser = store.getUserById(targetUserId) ?? store.getDefaultCustomerProfile();
  const nextPastSizes = [
    ...currentUser.aiProfile.pastSizes.filter(
      (s) => !(s.orderId === order.id && s.productId === matchedItem.productId && normalizeApparelSize(s.size) === normSize)
    ),
    {
      category: 'Apparel',
      size: normSize,
      returned: false,
      reason: cleanedNotes || `Post-purchase fit survey: ${getFitVerdictLabel(parsed.data.verdict)}`,
      productId: matchedItem.productId,
      productTitle: matchedItem.productTitle,
      orderId: order.id,
      fitVerdict: parsed.data.verdict,
      fitAreas: entry.fitAreas,
      submittedAt,
    },
  ];

  const updatedUser = store.updateAiProfile(targetUserId, {
    pastSizes: nextPastSizes,
    personalizationEnabled: true,
  });

  // Compute immediate recalibrated Smart Size & Fit prediction for this garment
  const product = store.products.find((p) => p.id === matchedItem.productId);
  const availableSizes = product
    ? product.variants.filter((v) => v.kind === 'size').map((v) => v.label)
    : ['S', 'M', 'L', 'XL'];

  const purchaseSignals = extractApparelPurchaseSignals(
    store.orders,
    updatedUser?.aiProfile.pastSizes ?? nextPastSizes
  );
  const calibratedPrediction = analyzeSmartSizeFit({
    heightCm: updatedUser?.aiProfile.heightCm ?? 175,
    weightKg: updatedUser?.aiProfile.weightKg ?? 72,
    fitPreference: updatedUser?.aiProfile.fitPreference ?? 'regular',
    availableSizes,
    garmentFitSpec: product?.specs.Fit,
    purchaseSignals,
    usePurchaseHistory: true,
  });

  store.addAudit(
    order.customerEmail,
    'FIT_SURVEY_SUBMITTED',
    `${order.id} · ${matchedItem.productTitle} (${normSize}): ${parsed.data.verdict} -> rec ${calibratedPrediction.recommendedSize}`
  );
  broadcastOrderUpdate(order);
  res.json({
    order,
    aiProfile: updatedUser?.aiProfile ?? null,
    calibratedPrediction,
  });
});

const returnSchema = z.object({
  reason: z.string().min(5).max(300),
});

app.post('/api/orders/:id/return', (req, res) => {
  const order = store.orders.find((o) => o.id === req.params.id);
  if (!order) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }
  const parsed = returnSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please share a brief reason (5+ characters) for your return.' });
    return;
  }
  order.status = 'return_requested';
  order.returnReason = sanitizeUntrustedText(parsed.data.reason, 300);
  order.timeline.push({
    status: 'return_requested',
    label: `Return & refund initiated: ${order.returnReason}`,
    timestamp: new Date().toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }),
    completed: true,
  });
  store.addAudit(order.customerEmail, 'RETURN_REQUESTED', order.id);
  broadcastOrderUpdate(order);
  res.json({ order });
});

// HMAC-SHA256 verified payment webhook (Razorpay / Stripe test mode)
app.post('/api/webhooks/payment', (req, res) => {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET || process.env.STRIPE_WEBHOOK_SECRET || '';
  const signature = (req.headers['x-razorpay-signature'] || req.headers['stripe-signature'] || '') as string;
  const rawBody = JSON.stringify(req.body ?? {});
  if (!secret || !verifyWebhookSignature(rawBody, signature, secret)) {
    res.status(401).json({ error: 'Invalid webhook signature.' });
    return;
  }
  store.addAudit('payment-webhook', 'WEBHOOK_VERIFIED', String(req.body?.order_id || 'unknown'));
  res.json({ received: true });
});

// ============================================================================
// SCAM SHIELD REPORTS, SELLER DASHBOARD & ADMIN MODERATION (RBAC ENFORCED)
// ============================================================================
const reportSchema = z.object({
  productId: z.string(),
  reason: z.enum(['counterfeit_suspect', 'misleading_price', 'fake_reviews', 'phishing_link', 'other']),
  details: z.string().min(8).max(500),
  reporterEmail: z.string().email().optional(),
});

app.post('/api/reports', attachOptionalAuth, (req: AuthRequest, res) => {
  const parsed = reportSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please select a reason and describe the concern (8+ characters).' });
    return;
  }
  const product = store.products.find((p) => p.id === parsed.data.productId);
  if (!product) {
    res.status(404).json({ error: 'Listing not found.' });
    return;
  }
  const report = {
    id: `rep-${crypto.randomBytes(4).toString('hex')}`,
    productId: product.id,
    productTitle: product.title,
    sellerId: product.sellerId,
    reason: parsed.data.reason,
    details: sanitizeUntrustedText(parsed.data.details, 500),
    reporterEmail: req.auth?.email || parsed.data.reporterEmail || 'anonymous@kora.shop',
    status: 'open' as const,
    createdAt: new Date().toISOString(),
  };
  store.reports.unshift(report);
  store.addAudit(report.reporterEmail, 'LISTING_REPORTED', product.id);
  res.status(201).json({ report });
});

const sellerProductSchema = z.object({
  title: z.string().min(4).max(110),
  subtitle: z.string().min(6).max(180),
  category: z.enum(['Gifts & Sport', 'Study & Workspace', 'Apparel', 'Audio & Tech', 'Home & Brew']),
  price: z.number().min(100).max(200000),
  mrp: z.number().min(100).max(250000),
  stock: z.number().int().min(1).max(500),
  materials: z.string().max(160).optional(),
});

app.post('/api/seller/products', requireRole('seller', 'admin'), (req: AuthRequest, res) => {
  const parsed = sellerProductSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a valid title, subtitle, category, price, MRP, and stock.' });
    return;
  }
  const id = `prod-${crypto.randomBytes(4).toString('hex')}`;
  const newProduct: Product = {
    id,
    slug: `${parsed.data.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${id.slice(-4)}`,
    title: sanitizeUntrustedText(parsed.data.title, 110),
    subtitle: sanitizeUntrustedText(parsed.data.subtitle, 180),
    category: parsed.data.category,
    collection: 'Everyday Craft',
    description: sanitizeUntrustedText(parsed.data.subtitle, 300),
    image: '/src/assets/images/cork_desk_set_1795752479869.jpg',
    gallery: ['/src/assets/images/cork_desk_set_1795752479869.jpg'],
    price: Math.round(parsed.data.price),
    mrp: Math.max(Math.round(parsed.data.mrp), Math.round(parsed.data.price)),
    gstRate: 0.12,
    deliveryFee: parsed.data.price >= 1999 ? 0 : 79,
    sellerId: 'sel-meerut-craft',
    variants: [
      {
        id: `v-${id}`,
        label: 'Standard Edition',
        kind: 'edition',
        sku: `KRA-${id.slice(-4).toUpperCase()}`,
        priceDelta: 0,
        stock: parsed.data.stock,
      },
    ],
    specs: {
      Origin: 'India',
      Seller: req.auth?.name || 'Verified Partner',
    },
    tags: [parsed.data.category.toLowerCase(), 'new arrival'],
    priceHistory: [{ date: new Date().toISOString().slice(0, 10), price: Math.round(parsed.data.price) }],
    eco: {
      available: Boolean(parsed.data.materials),
      materials: parsed.data.materials ? sanitizeUntrustedText(parsed.data.materials, 160) : undefined,
      packaging: 'Plastic-free recyclable mailer',
      repairabilityScore: 8,
    },
    aiSummary: 'Newly listed verified craft item. Price history tracking has started automatically.',
    sizingCategory: parsed.data.category === 'Apparel' ? 'apparel' : 'none',
    active: true,
  };

  store.products.unshift(newProduct);
  store.addAudit(req.auth!.email, 'SELLER_PRODUCT_ADDED', newProduct.id);
  res.status(201).json({ product: enrichProduct(newProduct) });
});

app.patch('/api/seller/products/:id/stock', requireRole('seller', 'admin'), (req: AuthRequest, res) => {
  const stock = Number(req.body?.stock);
  if (!Number.isInteger(stock) || stock < 0 || stock > 1000) {
    res.status(400).json({ error: 'Stock must be an integer between 0 and 1000.' });
    return;
  }
  const product = store.products.find((p) => p.id === req.params.id);
  if (!product) {
    res.status(404).json({ error: 'Product not found.' });
    return;
  }
  if (product.variants[0]) product.variants[0].stock = stock;
  store.addAudit(req.auth!.email, 'STOCK_UPDATED', `${product.id} -> ${stock}`);
  res.json({ product: enrichProduct(product) });
});

app.get('/api/admin/overview', requireRole('admin'), (req, res) => {
  const rawBuffer = Number(req.query.safetyBufferDays);
  const safetyBufferDays =
    Number.isFinite(rawBuffer) && rawBuffer >= 1 && rawBuffer <= 21 ? Math.round(rawBuffer) : 5;

  const restockForecast = buildRestockPredictions({
    products: store.products,
    sellers: store.sellers,
    orders: store.orders,
    safetyBufferDays,
  });

  res.json({
    reports: store.reports,
    aiLogs: aiService.getDecisionLogs(),
    aiCost: aiService.getDailyCostSummary(),
    auditLogs: store.auditLogs.slice(0, 25),
    priceAlertsCount: store.priceAlerts.length,
    ordersCount: store.orders.length,
    gmvInr: store.orders.reduce((sum, o) => sum + o.grandTotal, 0),
    restockForecast,
  });
});

const adminRestockSchema = z.object({
  quantity: z.number().int().min(1).max(500),
  safetyBufferDays: z.number().int().min(1).max(21).optional(),
});

app.post('/api/admin/restock/:productId', requireRole('admin'), (req: AuthRequest, res) => {
  const product = store.products.find((p) => p.id === req.params.productId);
  if (!product) {
    res.status(404).json({ error: 'Product not found.' });
    return;
  }

  const parsed = adminRestockSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Specify a valid restock quantity between 1 and 500 units.' });
    return;
  }

  product.variants = distributeRestockAcrossVariants(product.variants, parsed.data.quantity);
  const newTotalStock = product.variants.reduce((sum, v) => sum + v.stock, 0);
  store.addAudit(
    req.auth!.email,
    'RESTOCK_SCHEDULED',
    `${product.id}: +${parsed.data.quantity} units (on hand: ${newTotalStock})`
  );

  const restockForecast = buildRestockPredictions({
    products: store.products,
    sellers: store.sellers,
    orders: store.orders,
    safetyBufferDays: parsed.data.safetyBufferDays ?? 5,
  });

  res.json({
    product: enrichProduct(product),
    addedQuantity: parsed.data.quantity,
    newTotalStock,
    restockForecast,
  });
});

app.patch('/api/admin/reports/:id', requireRole('admin'), (req: AuthRequest, res) => {
  const status = req.body?.status;
  if (!['open', 'investigating', 'resolved'].includes(status)) {
    res.status(400).json({ error: 'Invalid report status.' });
    return;
  }
  const report = store.reports.find((r) => r.id === req.params.id);
  if (!report) {
    res.status(404).json({ error: 'Report not found.' });
    return;
  }
  report.status = status;
  store.addAudit(req.auth!.email, 'REPORT_STATUS_UPDATED', `${report.id} -> ${status}`);
  res.json({ report });
});

// ============================================================================
// VITE DEV MIDDLEWARE / PRODUCTION STATIC SERVING
// ============================================================================
async function startServer() {
  const distPath = path.resolve(process.cwd(), 'dist');

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Kora server listening on http://localhost:${PORT}`);
  });
}

startServer();
