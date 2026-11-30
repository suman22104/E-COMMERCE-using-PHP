/**
 * Server-side application store & security primitives for Kora.
 *
 * Implements:
 * - Password hashing with Node crypto.scrypt + timingSafeEqual
 * - HMAC-SHA256 JWT access tokens (short-lived) + rotating refresh tokens
 * - Brute-force login lockout tracking
 * - First-run Admin Claim bootstrap (when ADMIN_PASSCODE env var is unset)
 * - In-memory relational tables mirroring /db/mysql_schema.sql
 */

import crypto from 'node:crypto';
import {
  SEED_ORDERS,
  SEED_PRODUCTS,
  SEED_REVIEWS,
  SEED_SELLERS,
  SEED_SHARED_CART,
} from '../data/catalog.ts';
import type {
  ListingReport,
  OrderRecord,
  Product,
  ProductReview,
  SellerProfile,
  SharedCart,
  SharedWishlist,
  UserProfile,
  UserRole,
} from '../types/commerce.ts';

interface StoredUser extends UserProfile {
  passwordHash: string;
}

export interface PriceAlert {
  id: string;
  productId: string;
  email: string;
  targetPrice: number;
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  actor: string;
  action: string;
  target: string;
  timestamp: string;
}

// Signing secret read from env or cryptographically generated per boot (never hardcoded)
const JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function signAccessToken(payload: { sub: string; email: string; role: UserRole; name: string }): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 60 * 30; // 30 minutes
  const body = Buffer.from(JSON.stringify({ ...payload, exp })).toString('base64url');
  const signature = crypto
    .createHmac('sha256', JWT_SECRET)
    .update(`${header}.${body}`)
    .digest('base64url');
  return `${header}.${body}.${signature}`;
}

export function verifyAccessToken(
  token: string
): { sub: string; email: string; role: UserRole; name: string; exp: number } | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expected = crypto
    .createHmac('sha256', JWT_SECRET)
    .update(`${header}.${body}`)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as {
      sub: string;
      email: string;
      role: UserRole;
      name: string;
      exp: number;
    };
    if (parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export class KoraStore {
  products: Product[] = structuredClone(SEED_PRODUCTS);
  sellers: SellerProfile[] = structuredClone(SEED_SELLERS);
  reviews: ProductReview[] = structuredClone(SEED_REVIEWS);
  orders: OrderRecord[] = structuredClone(SEED_ORDERS);
  sharedCarts = new Map<string, SharedCart>([[SEED_SHARED_CART.code, structuredClone(SEED_SHARED_CART)]]);
  sharedWishlists = new Map<string, SharedWishlist>([
    [
      'WISH-GIFT-26',
      {
        code: 'WISH-GIFT-26',
        title: 'Thoughtful Gift Shortlist',
        createdBy: 'Aarav',
        createdAt: '2026-11-20T09:30:00.000Z',
        productIds: ['prod-cricket-ball-stand', 'prod-cricket-almanac'],
      },
    ],
  ]);
  priceAlerts: PriceAlert[] = [];
  reports: ListingReport[] = [
    {
      id: 'rep-101',
      productId: 'prod-walnut-headphones',
      productTitle: 'Aria Studio Walnut ANC Headphones',
      sellerId: 'sel-acoustica-hub',
      reason: 'fake_reviews',
      details: 'Two 5-star reviews posted within 4 minutes mentioning gift vouchers.',
      reporterEmail: 'trust-system@kora.shop',
      status: 'investigating',
      createdAt: '2026-11-18T14:20:00.000Z',
    },
  ];
  auditLogs: AuditLogEntry[] = [
    {
      id: 'aud-1',
      actor: 'trust-engine',
      action: 'REVIEW_BURST_FILTERED',
      target: 'prod-walnut-headphones',
      timestamp: '2026-11-18T14:20:05.000Z',
    },
  ];

  // Auth tables
  private users = new Map<string, StoredUser>();
  private refreshTokens = new Map<string, { userId: string; expiresAt: number }>();
  private failedLogins = new Map<string, { count: number; lockedUntil: number }>();
  private claimedAdminHash: string | null = null;

  constructor() {
    // Seed a standard customer profile (not privileged admin) so AI Size Profile & Order history work smoothly
    const customer: StoredUser = {
      id: 'usr-customer-1',
      email: 'customer@kora.shop',
      name: 'Aarav Sharma',
      role: 'customer',
      createdAt: '2026-01-12T00:00:00.000Z',
      passwordHash: hashPassword('kora-customer-demo'),
      aiProfile: {
        heightCm: 175,
        weightKg: 72,
        fitPreference: 'regular',
        pastSizes: [
          { category: 'Apparel', size: 'M', returned: false },
          { category: 'Apparel', size: 'S', returned: true, reason: 'Snug around shoulders' },
        ],
        recentInterests: ['Cricket gifts', 'Solid wood study desk', 'Pour-over coffee'],
        personalizationEnabled: true,
      },
    };
    this.users.set(customer.email, customer);

    const seller: StoredUser = {
      id: 'usr-seller-1',
      email: 'seller@kora.shop',
      name: 'Meerut Willow & Leather Co.',
      role: 'seller',
      createdAt: '2025-06-01T00:00:00.000Z',
      passwordHash: hashPassword('kora-seller-demo'),
      aiProfile: {
        fitPreference: 'regular',
        pastSizes: [],
        recentInterests: [],
        personalizationEnabled: false,
      },
    };
    this.users.set(seller.email, seller);
  }

  isAdminConfigured(): boolean {
    return Boolean(process.env.ADMIN_PASSCODE?.trim()) || this.claimedAdminHash !== null;
  }

  /**
   * One-time first-run Admin bootstrap when ADMIN_PASSCODE env var is not configured.
   * Atomically locks once claimed; a configured env ADMIN_PASSCODE always takes precedence.
   */
  claimAdmin(email: string, name: string, password: string): UserProfile {
    if (this.isAdminConfigured()) {
      throw new Error('Admin account is already configured.');
    }
    const cleanEmail = email.trim().toLowerCase();
    const hash = hashPassword(password);
    this.claimedAdminHash = hash;

    const adminUser: StoredUser = {
      id: `usr-admin-${crypto.randomBytes(4).toString('hex')}`,
      email: cleanEmail,
      name: name.trim() || 'Store Admin',
      role: 'admin',
      createdAt: new Date().toISOString(),
      passwordHash: hash,
      aiProfile: {
        fitPreference: 'regular',
        pastSizes: [],
        recentInterests: [],
        personalizationEnabled: false,
      },
    };
    this.users.set(cleanEmail, adminUser);
    this.addAudit(cleanEmail, 'ADMIN_CLAIMED', adminUser.id);
    return this.stripPassword(adminUser);
  }

  registerUser(email: string, name: string, password: string, role: 'customer' | 'seller' = 'customer'): UserProfile {
    const cleanEmail = email.trim().toLowerCase();
    if (this.users.has(cleanEmail)) {
      throw new Error('An account with this email already exists.');
    }
    const user: StoredUser = {
      id: `usr-${crypto.randomBytes(5).toString('hex')}`,
      email: cleanEmail,
      name: name.trim(),
      role,
      createdAt: new Date().toISOString(),
      passwordHash: hashPassword(password),
      aiProfile: {
        fitPreference: 'regular',
        pastSizes: [],
        recentInterests: [],
        personalizationEnabled: true,
      },
    };
    this.users.set(cleanEmail, user);
    this.addAudit(cleanEmail, 'USER_REGISTERED', role);
    return this.stripPassword(user);
  }

  authenticate(email: string, password: string): UserProfile {
    const cleanEmail = email.trim().toLowerCase();
    const lock = this.failedLogins.get(cleanEmail);
    if (lock && lock.lockedUntil > Date.now()) {
      const waitSec = Math.ceil((lock.lockedUntil - Date.now()) / 1000);
      throw new Error(`Account temporarily locked after repeated failures. Retry in ${waitSec}s.`);
    }

    // Environment-configured ADMIN_PASSCODE overrides claimed hash
    const envPasscode = process.env.ADMIN_PASSCODE?.trim();
    if (envPasscode && cleanEmail === 'admin@kora.shop') {
      const a = Buffer.from(password, 'utf8');
      const b = Buffer.from(envPasscode, 'utf8');
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        this.failedLogins.delete(cleanEmail);
        let admin = this.users.get(cleanEmail);
        if (!admin) {
          admin = {
            id: 'usr-admin-env',
            email: cleanEmail,
            name: 'Kora Admin',
            role: 'admin',
            createdAt: new Date().toISOString(),
            passwordHash: hashPassword(envPasscode),
            aiProfile: { fitPreference: 'regular', pastSizes: [], recentInterests: [], personalizationEnabled: false },
          };
          this.users.set(cleanEmail, admin);
        }
        return this.stripPassword(admin);
      }
    }

    const user = this.users.get(cleanEmail);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      const nextCount = (lock?.count ?? 0) + 1;
      const lockedUntil = nextCount >= 5 ? Date.now() + 2 * 60_000 : 0;
      this.failedLogins.set(cleanEmail, { count: nextCount, lockedUntil });
      throw new Error('Invalid email or password.');
    }

    this.failedLogins.delete(cleanEmail);
    return this.stripPassword(user);
  }

  issueRefreshToken(userId: string): string {
    const token = crypto.randomBytes(32).toString('hex');
    this.refreshTokens.set(token, {
      userId,
      expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000,
    });
    return token;
  }

  rotateRefreshToken(oldToken: string): { user: UserProfile; nextToken: string } | null {
    const rec = this.refreshTokens.get(oldToken);
    if (!rec) return null;
    this.refreshTokens.delete(oldToken); // Strict one-time rotation
    if (rec.expiresAt < Date.now()) return null;

    const found = [...this.users.values()].find((u) => u.id === rec.userId);
    if (!found) return null;
    const nextToken = this.issueRefreshToken(found.id);
    return { user: this.stripPassword(found), nextToken };
  }

  revokeRefreshToken(token: string) {
    this.refreshTokens.delete(token);
  }

  getUserById(userId: string): UserProfile | null {
    const found = [...this.users.values()].find((u) => u.id === userId);
    return found ? this.stripPassword(found) : null;
  }

  getDefaultCustomerProfile(): UserProfile {
    return this.stripPassword(this.users.get('customer@kora.shop')!);
  }

  updateAiProfile(userId: string, patch: Partial<UserProfile['aiProfile']>): UserProfile | null {
    const found = [...this.users.values()].find((u) => u.id === userId);
    if (!found) return null;
    found.aiProfile = { ...found.aiProfile, ...patch };
    return this.stripPassword(found);
  }

  clearAiProfile(userId: string): UserProfile | null {
    const found = [...this.users.values()].find((u) => u.id === userId);
    if (!found) return null;
    found.aiProfile = {
      heightCm: undefined,
      weightKg: undefined,
      fitPreference: 'regular',
      pastSizes: [],
      recentInterests: [],
      personalizationEnabled: false,
    };
    this.addAudit(found.email, 'AI_PROFILE_DELETED', found.id);
    return this.stripPassword(found);
  }

  addAudit(actor: string, action: string, target: string) {
    this.auditLogs.unshift({
      id: `aud-${crypto.randomBytes(4).toString('hex')}`,
      actor,
      action,
      target,
      timestamp: new Date().toISOString(),
    });
    if (this.auditLogs.length > 200) this.auditLogs.pop();
  }

  private stripPassword(user: StoredUser): UserProfile {
    const { passwordHash: _ignored, ...safe } = user;
    return structuredClone(safe);
  }
}
