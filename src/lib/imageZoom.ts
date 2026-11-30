/**
 * Pure zoom & focal-origin math for Kora's ProductDetail hover-to-zoom inspector.
 * Decoupled from DOM APIs for deterministic unit testing.
 */

export type ZoomLevel = 2.2 | 3;

export const ZOOM_LEVELS: readonly ZoomLevel[] = [2.2, 3] as const;

export interface ZoomRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface ZoomViewportState {
  /** Horizontal transform-origin percentage (0 to 100) */
  originXPercent: number;
  /** Vertical transform-origin percentage (0 to 100) */
  originYPercent: number;
  /** Clamped lens overlay bounds in percentages (for visual indicator or minimap) */
  lensLeftPercent: number;
  lensTopPercent: number;
  lensWidthPercent: number;
  lensHeightPercent: number;
}

export function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

/**
 * Computes clamped focal origin percentages and proportional loupe bounds
 * from pointer coordinates inside a target image container.
 */
export function computeZoomViewport(params: {
  pointerX: number;
  pointerY: number;
  rect: ZoomRect;
  zoomLevel: number;
}): ZoomViewportState {
  const safeZoom = Math.max(1.1, Number.isFinite(params.zoomLevel) ? params.zoomLevel : 2.2);
  const lensSize = clampNumber(100 / safeZoom, 15, 90);

  if (params.rect.width <= 0 || params.rect.height <= 0) {
    const centeredLeft = (100 - lensSize) / 2;
    return {
      originXPercent: 50,
      originYPercent: 50,
      lensLeftPercent: Number(centeredLeft.toFixed(2)),
      lensTopPercent: Number(centeredLeft.toFixed(2)),
      lensWidthPercent: Number(lensSize.toFixed(2)),
      lensHeightPercent: Number(lensSize.toFixed(2)),
    };
  }

  const rawX = ((params.pointerX - params.rect.left) / params.rect.width) * 100;
  const rawY = ((params.pointerY - params.rect.top) / params.rect.height) * 100;

  const originXPercent = Number(clampNumber(rawX, 0, 100).toFixed(2));
  const originYPercent = Number(clampNumber(rawY, 0, 100).toFixed(2));

  const halfLens = lensSize / 2;
  const lensLeftPercent = Number(clampNumber(originXPercent - halfLens, 0, 100 - lensSize).toFixed(2));
  const lensTopPercent = Number(clampNumber(originYPercent - halfLens, 0, 100 - lensSize).toFixed(2));

  return {
    originXPercent,
    originYPercent,
    lensLeftPercent,
    lensTopPercent,
    lensWidthPercent: Number(lensSize.toFixed(2)),
    lensHeightPercent: Number(lensSize.toFixed(2)),
  };
}

/**
 * Cycles cleanly between studio detail (2.2x) and macro texture (3x) zoom levels.
 */
export function getNextZoomLevel(current: ZoomLevel): ZoomLevel {
  return current === 2.2 ? 3 : 2.2;
}
