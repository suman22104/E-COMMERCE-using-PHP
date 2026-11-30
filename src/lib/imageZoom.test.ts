/**
 * Deterministic unit tests for ProductDetail hover-to-zoom viewport math.
 * Run with: npx tsx --test src/lib/imageZoom.test.ts
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { clampNumber, computeZoomViewport, getNextZoomLevel } from './imageZoom.ts';

test('computeZoomViewport maps center, edges, and out-of-bounds pointers cleanly', () => {
  const rect = { left: 100, top: 200, width: 400, height: 300 };

  const center = computeZoomViewport({
    pointerX: 300,
    pointerY: 350,
    rect,
    zoomLevel: 2.2,
  });
  assert.equal(center.originXPercent, 50);
  assert.equal(center.originYPercent, 50);
  assert.ok(center.lensWidthPercent > 40 && center.lensWidthPercent < 50);

  const topLeftOvershoot = computeZoomViewport({
    pointerX: 20,
    pointerY: 10,
    rect,
    zoomLevel: 3,
  });
  assert.equal(topLeftOvershoot.originXPercent, 0);
  assert.equal(topLeftOvershoot.originYPercent, 0);
  assert.equal(topLeftOvershoot.lensLeftPercent, 0);
  assert.equal(topLeftOvershoot.lensTopPercent, 0);

  const bottomRightOvershoot = computeZoomViewport({
    pointerX: 999,
    pointerY: 999,
    rect,
    zoomLevel: 3,
  });
  assert.equal(bottomRightOvershoot.originXPercent, 100);
  assert.equal(bottomRightOvershoot.originYPercent, 100);
  assert.ok(
    Math.abs(
      bottomRightOvershoot.lensLeftPercent + bottomRightOvershoot.lensWidthPercent - 100
    ) < 0.05
  );
  assert.ok(
    Math.abs(
      bottomRightOvershoot.lensTopPercent + bottomRightOvershoot.lensHeightPercent - 100
    ) < 0.05
  );
});

test('computeZoomViewport degrades safely on zero-sized containers and cycles zoom levels', () => {
  const fallback = computeZoomViewport({
    pointerX: 50,
    pointerY: 50,
    rect: { left: 0, top: 0, width: 0, height: 0 },
    zoomLevel: 2.2,
  });
  assert.equal(fallback.originXPercent, 50);
  assert.equal(fallback.originYPercent, 50);

  assert.equal(clampNumber(Number.NaN, 0, 100), 0);
  assert.equal(getNextZoomLevel(2.2), 3);
  assert.equal(getNextZoomLevel(3), 2.2);
});
