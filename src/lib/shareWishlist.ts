/**
 * Pure domain helpers for Kora's Share Wishlist feature:
 * unique shareable URL construction, URL query parsing & cleanup,
 * wishlist change fingerprinting, and non-destructive recipient merging.
 */

const WISHLIST_CODE_PATTERN = /^[A-Z0-9][A-Z0-9-]{2,31}$/;

export function normalizeShareWishlistCode(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const normalized = raw.trim().toUpperCase();
  if (!WISHLIST_CODE_PATTERN.test(normalized)) return null;
  return normalized;
}

/**
 * Builds the canonical shareable URL for a given wishlist code.
 */
export function buildShareWishlistUrl(origin: string, code: string, pathname = '/'): string {
  const safeCode = normalizeShareWishlistCode(code);
  if (!safeCode) {
    throw new Error('Invalid shared wishlist code.');
  }
  const cleanOrigin = origin.replace(/\/+$/, '');
  const cleanPath = pathname.startsWith('/') ? pathname : `/${pathname}`;
  const url = new URL(cleanPath, `${cleanOrigin}/`);
  url.searchParams.set('wishlist', safeCode);
  return url.toString();
}

/**
 * Extracts and validates a shared wishlist code from a URL search string (e.g. "?wishlist=WISH-A1B2C3").
 * Supports both `?wishlist=` (canonical) and `?saved=` aliases.
 */
export function extractSharedWishlistCodeFromSearch(search: string): string | null {
  if (!search) return null;
  const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`);
  const raw = params.get('wishlist') ?? params.get('saved');
  return normalizeShareWishlistCode(raw);
}

/**
 * Removes `?wishlist=` / `?saved=` parameters from a URL while preserving other params and hash.
 */
export function stripSharedWishlistParamFromUrl(href: string): string {
  try {
    const url = new URL(href);
    url.searchParams.delete('wishlist');
    url.searchParams.delete('saved');
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return '/';
  }
}

/**
 * Produces a deterministic, order-insensitive fingerprint of saved product IDs
 * so the Share Wishlist panel knows when saved items change after a link is created.
 */
export function computeWishlistFingerprint(productIds: Iterable<string>): string {
  const unique = Array.from(new Set(Array.from(productIds).map((id) => id.trim()).filter(Boolean)));
  unique.sort();
  return unique.join('|');
}

/**
 * Merges incoming shared wishlist product IDs into a recipient's saved Set without mutating inputs.
 */
export function mergeWishlistIds(
  existing: Set<string>,
  incoming: string[]
): { merged: Set<string>; addedCount: number } {
  const merged = new Set(existing);
  let addedCount = 0;

  for (const id of incoming) {
    const clean = id.trim();
    if (!clean) continue;
    if (!merged.has(clean)) {
      merged.add(clean);
      addedCount += 1;
    }
  }

  return { merged, addedCount };
}
