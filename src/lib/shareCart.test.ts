import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildShareCartUrl,
  computeCartFingerprint,
  extractSharedCartCodeFromSearch,
  MAX_CART_LINE_QTY,
  mergeCartItems,
  normalizeShareCartCode,
  stripSharedCartParamFromUrl,
} from './shareCart.ts';

test('normalizeShareCartCode and buildShareCartUrl produce canonical shareable URLs', () => {
  assert.equal(normalizeShareCartCode('  kora-9f2a1c '), 'KORA-9F2A1C');
  assert.equal(normalizeShareCartCode('bad code!'), null);
  assert.equal(normalizeShareCartCode(''), null);

  const url = buildShareCartUrl('https://kora.shop/', 'kora-ab12cd');
  assert.equal(url, 'https://kora.shop/?shared=KORA-AB12CD');

  assert.throws(() => buildShareCartUrl('https://kora.shop', 'invalid<>code'));
});

test('extractSharedCartCodeFromSearch parses shared and cart params safely', () => {
  assert.equal(extractSharedCartCodeFromSearch('?shared=kora-1234ab'), 'KORA-1234AB');
  assert.equal(extractSharedCartCodeFromSearch('?foo=1&cart=study-room-26'), 'STUDY-ROOM-26');
  assert.equal(extractSharedCartCodeFromSearch('?shared=javascript:alert(1)'), null);
  assert.equal(extractSharedCartCodeFromSearch(''), null);
});

test('stripSharedCartParamFromUrl removes only cart sharing params', () => {
  assert.equal(
    stripSharedCartParamFromUrl('https://kora.shop/?shared=KORA-1234AB&utm=email#top'),
    '/?utm=email#top'
  );
  assert.equal(
    stripSharedCartParamFromUrl('https://kora.shop/?shared=KORA-1234AB'),
    '/'
  );
});

test('computeCartFingerprint is order-insensitive and changes on quantity updates', () => {
  const a = computeCartFingerprint([
    { productId: 'p1', variantId: 'v1', quantity: 1 },
    { productId: 'p2', variantId: 'v2', quantity: 2 },
  ]);
  const b = computeCartFingerprint([
    { productId: 'p2', variantId: 'v2', quantity: 2 },
    { productId: 'p1', variantId: 'v1', quantity: 1 },
  ]);
  const c = computeCartFingerprint([
    { productId: 'p1', variantId: 'v1', quantity: 2 },
    { productId: 'p2', variantId: 'v2', quantity: 2 },
  ]);

  assert.equal(a, b);
  assert.notEqual(a, c);
});

test('mergeCartItems combines matching lines cleanly and respects max quantity cap', () => {
  const existing = [
    { productId: 'p1', variantId: 'v1', quantity: 2 },
    { productId: 'p3', variantId: 'v3', quantity: 19 },
  ];
  const incoming = [
    { productId: 'p1', variantId: 'v1', quantity: 3, addedBy: 'Meera' },
    { productId: 'p2', variantId: 'v2', quantity: 1, addedBy: 'Meera' },
    { productId: 'p3', variantId: 'v3', quantity: 5 },
  ];

  const merged = mergeCartItems(existing, incoming);
  assert.equal(merged.length, 3);
  assert.equal(merged[0].quantity, 5);
  assert.equal(merged[1].quantity, MAX_CART_LINE_QTY);
  assert.equal(merged[2].productId, 'p2');
  assert.equal(existing[0].quantity, 2); // original array untouched
});
