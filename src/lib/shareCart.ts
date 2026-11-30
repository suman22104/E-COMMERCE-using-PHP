/**
 * Pure domain helpers for Kora's Share Cart feature:
 * unique shareable URL construction, URL query parsing & cleanup,
 * cart change fingerprinting, and safe recipient bag merging.
 */

import type { CartItem } from '../types/commerce.ts';

const SHARE_CODE_PATTERN = /^[A-Z0-9][A-Z0-9-]{2,31}$/;
export const MAX_CART_LINE_QTY = 20;

export function normalizeShareCartCode(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const normalized = raw.trim().toUpperCase();
  if (!SHARE_CODE_PATTERN.test(normalized)) return null;
  return normalized;
}

/**
 * Builds the canonical shareable URL for a given cart code.
 */
export function buildShareCartUrl(origin: string, code: string, pathname = '/'): string {
  const safeCode = normalizeShareCartCode(code);
  if (!safeCode) {
    throw new Error('Invalid shared cart code.');
  }
  const cleanOrigin = origin.replace(/\/+$/, '');
  const cleanPath = pathname.startsWith('/') ? pathname : `/${pathname}`;
  const url = new URL(cleanPath, `${cleanOrigin}/`);
  url.searchParams.set('shared', safeCode);
  return url.toString();
}

/**
 * Extracts and validates a shared cart code from a URL search string (e.g. "?shared=KORA-A1B2C3").
 * Supports both `?shared=` (canonical) and `?cart=` aliases.
 */
export function extractSharedCartCodeFromSearch(search: string): string | null {
  if (!search) return null;
  const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`);
  const raw = params.get('shared') ?? params.get('cart');
  return normalizeShareCartCode(raw);
}

/**
 * Removes `?shared=` / `?cart=` parameters from a URL while preserving other params and hash.
 */
export function stripSharedCartParamFromUrl(href: string): string {
  try {
    const url = new URL(href);
    url.searchParams.delete('shared');
    url.searchParams.delete('cart');
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return '/';
  }
}

/**
 * Produces a deterministic fingerprint for the current cart contents so the UI can detect
 * when items or quantities change after a shareable link has already been generated.
 */
export function computeCartFingerprint(items: CartItem[]): string {
  return [...items]
    .filter((item) => item.quantity > 0)
    .map((item) => `${item.productId}::${item.variantId}::${item.quantity}`)
    .sort()
    .join('|');
}

/**
 * Merges incoming shared cart items into a recipient's existing cart without mutating inputs.
 * Combines quantities for matching (productId, variantId) pairs and caps at MAX_CART_LINE_QTY.
 */
export function mergeCartItems(existing: CartItem[], incoming: CartItem[]): CartItem[] {
  const result = existing.map((item) => ({ ...item }));

  for (const nextItem of incoming) {
    if (nextItem.quantity <= 0) continue;
    const matchIndex = result.findIndex(
      (item) => item.productId === nextItem.productId && item.variantId === nextItem.variantId
    );
    if (matchIndex >= 0) {
      result[matchIndex] = {
        ...result[matchIndex],
        quantity: Math.min(MAX_CART_LINE_QTY, result[matchIndex].quantity + nextItem.quantity),
      };
    } else {
      result.push({
        productId: nextItem.productId,
        variantId: nextItem.variantId,
        quantity: Math.min(MAX_CART_LINE_QTY, nextItem.quantity),
        addedBy: nextItem.addedBy,
      });
    }
  }

  return result;
}
