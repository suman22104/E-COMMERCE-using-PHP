/**
 * Pure, framework-agnostic toast queue & price-alert evaluation utilities.
 * Decoupled from React so queue bounds, deduplication, and alert triggers
 * can be deterministically unit-tested with node:test.
 */

export type ToastVariant = 'cart' | 'wishlist' | 'price_alert' | 'delivery' | 'info' | 'error';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastItem {
  id: string;
  variant: ToastVariant;
  title: string;
  description?: string;
  durationMs: number;
  action?: ToastAction;
  createdAt: number;
}

export interface EnqueueToastInput {
  id?: string;
  variant: ToastVariant;
  title: string;
  description?: string;
  durationMs?: number;
  action?: ToastAction;
}

export const DEFAULT_TOAST_DURATION_MS = 4500;
export const MAX_VISIBLE_TOASTS = 4;

/**
 * Adds or updates a toast in the queue while enforcing a maximum visible cap.
 * Newest toasts appear at the bottom (end of array) so the stack grows upward naturally.
 */
export function enqueueToast(
  current: ToastItem[],
  input: EnqueueToastInput,
  options: { id: string; now: number; maxVisible?: number }
): ToastItem[] {
  const maxVisible = options.maxVisible ?? MAX_VISIBLE_TOASTS;
  const resolvedId = input.id ?? options.id;
  const durationMs =
    typeof input.durationMs === 'number' && input.durationMs >= 0
      ? input.durationMs
      : input.variant === 'delivery'
      ? 6500
      : input.variant === 'price_alert'
      ? 6000
      : DEFAULT_TOAST_DURATION_MS;

  const nextToast: ToastItem = {
    id: resolvedId,
    variant: input.variant,
    title: input.title,
    description: input.description,
    durationMs,
    action: input.action,
    createdAt: options.now,
  };

  const withoutExisting = current.filter((item) => item.id !== resolvedId);
  const appended = [...withoutExisting, nextToast];

  if (appended.length <= maxVisible) {
    return appended;
  }
  return appended.slice(appended.length - maxVisible);
}

/**
 * Removes a single toast by ID.
 */
export function dismissToast(current: ToastItem[], id: string): ToastItem[] {
  return current.filter((item) => item.id !== id);
}

/**
 * Clears all active toasts.
 */
export function clearToasts(): ToastItem[] {
  return [];
}

export interface PriceAlertEvaluation {
  triggered: boolean;
  deltaFromTarget: number;
}

/**
 * Evaluates whether a watched product's current price triggers a user's price-drop alert.
 */
export function evaluatePriceAlertTrigger(
  targetPrice: number,
  currentPrice: number
): PriceAlertEvaluation {
  const safeTarget = Math.max(0, Math.round(targetPrice));
  const safeCurrent = Math.max(0, Math.round(currentPrice));
  return {
    triggered: safeCurrent <= safeTarget,
    deltaFromTarget: safeTarget - safeCurrent,
  };
}
