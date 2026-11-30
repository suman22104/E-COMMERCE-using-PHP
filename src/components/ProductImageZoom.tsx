/**
 * Tactile hover-to-zoom primary product image viewer for Kora's ProductDetail view.
 * Allows shoppers to hover over primary product photography to inspect weave,
 * wood grain, leather stitching, and metalwork at 2.2x or 3x magnification,
 * with full click/keyboard toggle accessibility and zero-broken-image fallback.
 */

import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { useReducedMotion } from 'motion/react';
import { Package, ZoomIn, ZoomOut } from 'lucide-react';
import {
  computeZoomViewport,
  ZOOM_LEVELS,
  type ZoomLevel,
  type ZoomViewportState,
} from '../lib/imageZoom.ts';

interface ProductImageZoomProps {
  src: string;
  alt: string;
  materialHint?: string;
}

const DEFAULT_VIEWPORT: ZoomViewportState = {
  originXPercent: 50,
  originYPercent: 50,
  lensLeftPercent: 27.27,
  lensTopPercent: 27.27,
  lensWidthPercent: 45.45,
  lensHeightPercent: 45.45,
};

export function ProductImageZoom({ src, alt, materialHint }: ProductImageZoomProps) {
  const prefersReduced = useReducedMotion();
  const stageRef = useRef<HTMLDivElement | null>(null);

  const [imgFailed, setImgFailed] = useState(false);
  const [isHovering, setIsHovering] = useState(false);
  const [isLocked, setIsLocked] = useState(false);
  const [zoomLevel, setZoomLevel] = useState<ZoomLevel>(2.2);
  const [viewport, setViewport] = useState<ZoomViewportState>(DEFAULT_VIEWPORT);

  // Reset fallback and locked zoom when switching product or gallery photo
  useEffect(() => {
    setImgFailed(false);
    setIsLocked(false);
    setIsHovering(false);
    setViewport(DEFAULT_VIEWPORT);
  }, [src]);

  const isZoomed = !imgFailed && (isHovering || isLocked);

  const updatePointer = (clientX: number, clientY: number) => {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setViewport(
      computeZoomViewport({
        pointerX: clientX,
        pointerY: clientY,
        rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
        zoomLevel,
      })
    );
  };

  const handleMouseEnter = (e: MouseEvent<HTMLDivElement>) => {
    if (imgFailed) return;
    setIsHovering(true);
    updatePointer(e.clientX, e.clientY);
  };

  const handleMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    if (imgFailed) return;
    if (!isHovering && !isLocked) setIsHovering(true);
    updatePointer(e.clientX, e.clientY);
  };

  const handleMouseLeave = () => {
    setIsHovering(false);
    if (!isLocked) {
      setViewport(DEFAULT_VIEWPORT);
    }
  };

  const handleStageClick = (e: MouseEvent<HTMLDivElement>) => {
    if (imgFailed) return;
    setIsLocked((prev) => {
      const next = !prev;
      if (next) {
        updatePointer(e.clientX, e.clientY);
      }
      return next;
    });
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (imgFailed) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setIsLocked((prev) => !prev);
      return;
    }
    if (e.key === 'Escape' && isLocked) {
      e.preventDefault();
      setIsLocked(false);
      setIsHovering(false);
      setViewport(DEFAULT_VIEWPORT);
      return;
    }
    if (!isZoomed) return;
    const step = 10;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      setViewport((v) => ({ ...v, originXPercent: Math.min(100, v.originXPercent + step) }));
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setViewport((v) => ({ ...v, originXPercent: Math.max(0, v.originXPercent - step) }));
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setViewport((v) => ({ ...v, originYPercent: Math.min(100, v.originYPercent + step) }));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setViewport((v) => ({ ...v, originYPercent: Math.max(0, v.originYPercent - step) }));
    }
  };

  return (
    <div className="space-y-2.5">
      {/* Primary Interactive Zoom Stage */}
      <div
        ref={stageRef}
        role="button"
        tabIndex={0}
        aria-label={
          isZoomed
            ? `Zoomed ${zoomLevel}x on ${alt}. Move pointer or arrow keys to inspect texture, press Escape or click to reset.`
            : `Inspect ${alt} materials and texture closely. Hover or click to zoom ${zoomLevel}x.`
        }
        aria-pressed={isLocked}
        data-testid="product-zoom-stage"
        data-zoom-active={isZoomed ? 'true' : 'false'}
        data-zoom-level={String(zoomLevel)}
        onMouseEnter={handleMouseEnter}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        onClick={handleStageClick}
        onKeyDown={handleKeyDown}
        className={`relative aspect-[4/3] rounded-[20px] overflow-hidden bg-[#EFE9DD] dark:bg-[#1E1B16] border transition-colors select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1F4D3A] dark:focus-visible:ring-[#F2A93B] ${
          isZoomed
            ? 'border-[#1F4D3A]/45 dark:border-[#F2A93B]/55 cursor-crosshair'
            : 'border-[#1C1B18]/8 dark:border-[#F5F2EB]/10 cursor-zoom-in'
        }`}
      >
        {imgFailed || !src ? (
          <div
            role="img"
            aria-label={alt}
            className="w-full h-full flex flex-col items-center justify-center gap-2 text-[#6B675F] dark:text-[#A7A094] p-6 text-center"
          >
            <Package className="w-8 h-8 opacity-60" aria-hidden="true" />
            <span className="text-xs font-medium max-w-[200px]">{alt}</span>
          </div>
        ) : (
          <>
            <img
              src={src}
              alt={alt}
              referrerPolicy="no-referrer"
              draggable={false}
              onError={() => setImgFailed(true)}
              data-testid="product-zoom-image"
              style={{
                transformOrigin: `${viewport.originXPercent}% ${viewport.originYPercent}%`,
                transform: isZoomed ? `scale(${zoomLevel})` : 'scale(1)',
                transition: prefersReduced
                  ? 'none'
                  : isZoomed
                  ? 'transform 160ms cubic-bezier(0.22, 1, 0.36, 1)'
                  : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
              }}
              className="w-full h-full object-cover will-change-transform"
            />

            {/* Subtle Corner Minimap Navigator (visible only while actively inspecting texture) */}
            {isZoomed && (
              <div
                aria-hidden="true"
                data-testid="product-zoom-minimap"
                className="pointer-events-none absolute bottom-3.5 right-3.5 w-24 aspect-[4/3] rounded-lg overflow-hidden border border-[#FAF7F2]/80 dark:border-[#F5F2EB]/60 bg-[#14120F]/75 shadow-[0_10px_24px_-10px_rgba(20,18,15,0.65)]"
              >
                <img
                  src={src}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover opacity-55"
                />
                <div
                  style={{
                    left: `${viewport.lensLeftPercent}%`,
                    top: `${viewport.lensTopPercent}%`,
                    width: `${viewport.lensWidthPercent}%`,
                    height: `${viewport.lensHeightPercent}%`,
                  }}
                  className="absolute border-[1.5px] border-[#F2A93B] bg-[#F2A93B]/15 rounded-[2px]"
                />
              </div>
            )}
          </>
        )}
      </div>

      {/* Quiet Editorial Texture Inspection Bar (below frame — keeps photo uncluttered) */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-[#6B675F] dark:text-[#A7A094]">
        <p
          data-testid="product-zoom-caption"
          className="inline-flex items-center gap-1.5 min-w-0 truncate"
        >
          {isZoomed ? (
            <ZoomOut className="w-3.5 h-3.5 text-[#1F4D3A] dark:text-[#7AC4A4] shrink-0" aria-hidden="true" />
          ) : (
            <ZoomIn className="w-3.5 h-3.5 text-[#1F4D3A] dark:text-[#7AC4A4] shrink-0" aria-hidden="true" />
          )}
          <span className="truncate">
            {isZoomed
              ? `Inspecting at ${zoomLevel}× — move cursor to pan${isLocked ? ' (locked, click to reset)' : ''}`
              : materialHint
              ? `Hover to inspect texture · ${materialHint}`
              : 'Hover photo to inspect materials and fine craft details'}
          </span>
        </p>

        <div className="inline-flex items-center gap-1.5 shrink-0 tabular-nums">
          <div
            role="group"
            aria-label="Zoom magnification level"
            className="inline-flex items-center p-0.5 rounded-lg bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/10 dark:border-[#F5F2EB]/12"
          >
            {ZOOM_LEVELS.map((level) => {
              const active = zoomLevel === level;
              return (
                <button
                  key={level}
                  type="button"
                  aria-pressed={active}
                  data-testid={`zoom-level-${String(level).replace('.', '_')}`}
                  onClick={() => setZoomLevel(level)}
                  className={`px-2 py-0.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#1F4D3A] text-[#FAF7F2]'
                      : 'text-[#6B675F] dark:text-[#A7A094] hover:text-[#1C1B18] dark:hover:text-[#F5F2EB]'
                  }`}
                >
                  {level}×
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setIsLocked((prev) => !prev)}
            data-testid="zoom-lock-toggle"
            className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer ${
              isLocked
                ? 'bg-[#1C1B18] dark:bg-[#F5F2EB] text-[#FAF7F2] dark:text-[#14120F] border-transparent'
                : 'bg-[#FFFFFF] dark:bg-[#1E1B16] border-[#1C1B18]/10 dark:border-[#F5F2EB]/12 text-[#1C1B18] dark:text-[#F5F2EB] hover:border-[#1F4D3A]'
            }`}
          >
            {isLocked ? 'Reset' : 'Zoom'}
          </button>
        </div>
      </div>
    </div>
  );
}
