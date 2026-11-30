import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildShareWishlistUrl,
  computeWishlistFingerprint,
  extractSharedWishlistCodeFromSearch,
  mergeWishlistIds,
  normalizeShareWishlistCode,
  stripSharedWishlistParamFromUrl,
} from './shareWishlist.ts';

test('normalizeShareWishlistCode and buildShareWishlistUrl build canonical shareable URLs', () => {
  assert.equal(normalizeShareWishlistCode('  wish-9a2f10 '), 'WISH-9A2F10');
  assert.equal(normalizeShareWishlistCode('bad code!'), null);
  assert.equal(normalizeShareWishlistCode(''), null);

  const url = buildShareWishlistUrl('https://kora.shop/', 'wish-ab12cd');
  assert.equal(url, 'https://kora.shop/?wishlist=WISH-AB12CD');

  assert.throws(() => buildShareWishlistUrl('https://kora.shop', 'bad<>code'));
});

test('extractSharedWishlistCodeFromSearch parses wishlist and saved params safely', () => {
  assert.equal(extractSharedWishlistCodeFromSearch('?wishlist=wish-1234ab'), 'WISH-1234AB');
  assert.equal(extractSharedWishlistCodeFromSearch('?utm=1&saved=wish-gift-26'), 'WISH-GIFT-26');
  assert.equal(extractSharedWishlistCodeFromSearch('?wishlist=javascript:alert(1)'), null);
  assert.equal(extractSharedWishlistCodeFromSearch(''), null);
});

test('stripSharedWishlistParamFromUrl removes only wishlist sharing params', () => {
  assert.equal(
    stripSharedWishlistParamFromUrl('https://kora.shop/?wishlist=WISH-1234AB&ref=share#catalog'),
    '/?ref=share#catalog'
  );
  assert.equal(
    stripSharedWishlistParamFromUrl('https://kora.shop/?wishlist=WISH-1234AB'),
    '/'
  );
});

test('computeWishlistFingerprint is order-insensitive, deduplicates, and detects changes', () => {
  const a = computeWishlistFingerprint(['prod-b', 'prod-a', 'prod-b']);
  const b = computeWishlistFingerprint(new Set(['prod-a', 'prod-b']));
  const c = computeWishlistFingerprint(['prod-a', 'prod-b', 'prod-c']);

  assert.equal(a, b);
  assert.notEqual(a, c);
});

test('mergeWishlistIds merges cleanly without mutating original Set and reports addedCount', () => {
  const existing = new Set(['prod-1', 'prod-2']);
  const { merged, addedCount } = mergeWishlistIds(existing, ['prod-2', 'prod-3', 'prod-4']);

  assert.equal(addedCount, 2);
  assert.deepEqual(Array.from(merged).sort(), ['prod-1', 'prod-2', 'prod-3', 'prod-4']);
  assert.equal(existing.size, 2);
});
