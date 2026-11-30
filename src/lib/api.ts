/**
 * Typed client API helper for Kora.
 * Holds the JWT access token strictly in JS memory (never localStorage/sessionStorage).
 */

import type {
  PriceSignal,
  PriceTransparency,
  Product,
  ProductReview,
  ReviewTruthAnalysis,
  SellerProfile,
} from '../types/commerce.ts';

export interface EnrichedProduct extends Product {
  seller: SellerProfile;
  reviewTruth: ReviewTruthAnalysis;
  priceSignal: PriceSignal;
  priceTransparency: PriceTransparency;
  reviews: ProductReview[];
}

let inMemoryAccessToken: string | null = null;

export function setAccessToken(token: string | null) {
  inMemoryAccessToken = token;
}

export function getAccessToken(): string | null {
  return inMemoryAccessToken;
}

export async function apiFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && !(init.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('X-Requested-With', 'XMLHttpRequest');
  if (inMemoryAccessToken) {
    headers.set('Authorization', `Bearer ${inMemoryAccessToken}`);
  }

  const response = await fetch(url, {
    ...init,
    headers,
    credentials: 'include',
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || `Request failed (${response.status})`);
  }
  return data as T;
}

export function formatINR(amount: number): string {
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}
