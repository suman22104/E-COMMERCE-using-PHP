import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearToasts,
  DEFAULT_TOAST_DURATION_MS,
  dismissToast,
  enqueueToast,
  evaluatePriceAlertTrigger,
  type ToastItem,
} from './toastQueue';

test('enqueueToast appends toasts and enforces maxVisible cap by evicting oldest', () => {
  let queue: ToastItem[] = [];
  for (let i = 1; i <= 5; i += 1) {
    queue = enqueueToast(
      queue,
      { variant: 'cart', title: `Item ${i}` },
      { id: `t-${i}`, now: 1000 + i, maxVisible: 4 }
    );
  }

  assert.equal(queue.length, 4);
  assert.deepEqual(
    queue.map((t) => t.id),
    ['t-2', 't-3', 't-4', 't-5']
  );
  assert.equal(queue[0].durationMs, DEFAULT_TOAST_DURATION_MS);
});

test('enqueueToast deduplicates by explicit id and gives price_alert longer default duration', () => {
  let queue: ToastItem[] = [];
  queue = enqueueToast(
    queue,
    { id: 'wish-1', variant: 'wishlist', title: 'Saved to wishlist' },
    { id: 'auto-1', now: 100 }
  );
  queue = enqueueToast(
    queue,
    { id: 'wish-1', variant: 'wishlist', title: 'Removed from wishlist' },
    { id: 'auto-2', now: 200 }
  );

  assert.equal(queue.length, 1);
  assert.equal(queue[0].title, 'Removed from wishlist');

  queue = enqueueToast(
    queue,
    { variant: 'price_alert', title: 'Price alert triggered' },
    { id: 'alert-1', now: 300 }
  );
  assert.equal(queue[1].durationMs, 6000);
});

test('dismissToast and clearToasts remove targeted or all notifications', () => {
  let queue: ToastItem[] = [];
  queue = enqueueToast(queue, { variant: 'cart', title: 'A' }, { id: 'a', now: 1 });
  queue = enqueueToast(queue, { variant: 'info', title: 'B' }, { id: 'b', now: 2 });

  queue = dismissToast(queue, 'a');
  assert.deepEqual(
    queue.map((t) => t.id),
    ['b']
  );

  assert.deepEqual(clearToasts(), []);
});

test('evaluatePriceAlertTrigger triggers when current price is at or below target', () => {
  const below = evaluatePriceAlertTrigger(6000, 5690);
  assert.equal(below.triggered, true);
  assert.equal(below.deltaFromTarget, 310);

  const exact = evaluatePriceAlertTrigger(1290, 1290);
  assert.equal(exact.triggered, true);
  assert.equal(exact.deltaFromTarget, 0);

  const above = evaluatePriceAlertTrigger(5800, 6490);
  assert.equal(above.triggered, false);
  assert.equal(above.deltaFromTarget, -690);
});
