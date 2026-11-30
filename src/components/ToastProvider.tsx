/**
 * Global Toast Notification System powered by Framer Motion (motion/react).
 * Provides calm, editorial feedback for cart additions, wishlist saves, and price-drop alerts
 * while honoring WCAG AA contrast, keyboard dismissal, hover pause, and prefers-reduced-motion.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  AlertCircle,
  BellRing,
  Heart,
  Info,
  PackageCheck,
  ShoppingBag,
  X,
} from 'lucide-react';
import {
  clearToasts,
  dismissToast,
  enqueueToast,
  type EnqueueToastInput,
  type ToastItem,
  type ToastVariant,
} from '../lib/toastQueue.ts';

interface ToastContextValue {
  notify: (input: EnqueueToastInput) => string;
  dismiss: (id: string) => void;
  clearAll: () => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within a ToastProvider.');
  }
  return ctx;
}

interface VariantVisual {
  icon: typeof ShoppingBag;
  iconBg: string;
  iconColor: string;
  progressColor: string;
  eyebrow: string;
}

const VARIANT_VISUALS: Record<ToastVariant, VariantVisual> = {
  cart: {
    icon: ShoppingBag,
    iconBg: 'bg-[#1F4D3A]/12 dark:bg-[#7AC4A4]/16',
    iconColor: 'text-[#1F4D3A] dark:text-[#7AC4A4]',
    progressColor: 'bg-[#1F4D3A] dark:bg-[#7AC4A4]',
    eyebrow: 'Cart updated',
  },
  wishlist: {
    icon: Heart,
    iconBg: 'bg-[#E8715A]/14 dark:bg-[#E8715A]/18',
    iconColor: 'text-[#C84A32] dark:text-[#F59D8C]',
    progressColor: 'bg-[#E8715A]',
    eyebrow: 'Saved collection',
  },
  price_alert: {
    icon: BellRing,
    iconBg: 'bg-[#F2A93B]/18 dark:bg-[#F2A93B]/20',
    iconColor: 'text-[#8A5300] dark:text-[#F2A93B]',
    progressColor: 'bg-[#F2A93B]',
    eyebrow: 'Price Intelligence',
  },
  delivery: {
    icon: PackageCheck,
    iconBg: 'bg-[#1F4D3A]/14 dark:bg-[#7AC4A4]/18',
    iconColor: 'text-[#1F4D3A] dark:text-[#7AC4A4]',
    progressColor: 'bg-[#1F4D3A] dark:bg-[#7AC4A4]',
    eyebrow: 'Delivery confirmed',
  },
  info: {
    icon: Info,
    iconBg: 'bg-[#1C1B18]/8 dark:bg-[#F5F2EB]/12',
    iconColor: 'text-[#1C1B18] dark:text-[#F5F2EB]',
    progressColor: 'bg-[#1F4D3A] dark:bg-[#7AC4A4]',
    eyebrow: 'Kora notice',
  },
  error: {
    icon: AlertCircle,
    iconBg: 'bg-[#E8715A]/16 dark:bg-[#E8715A]/22',
    iconColor: 'text-[#B83B24] dark:text-[#F59D8C]',
    progressColor: 'bg-[#E8715A]',
    eyebrow: 'Action needed',
  },
};

interface ToastCardProps {
  toast: ToastItem;
  onDismiss: (id: string) => void;
}

function ToastCard({ toast, onDismiss }: ToastCardProps) {
  const prefersReduced = useReducedMotion();
  const [paused, setPaused] = useState(false);
  const remainingRef = useRef<number>(toast.durationMs);
  const startedAtRef = useRef<number>(Date.now());

  // Reset countdown if an existing toast ID was updated in-place
  useEffect(() => {
    remainingRef.current = toast.durationMs;
    startedAtRef.current = Date.now();
  }, [toast.createdAt, toast.durationMs]);

  useEffect(() => {
    if (toast.durationMs <= 0 || paused) return;

    startedAtRef.current = Date.now();
    const timer = window.setTimeout(() => {
      onDismiss(toast.id);
    }, Math.max(50, remainingRef.current));

    return () => {
      window.clearTimeout(timer);
      const elapsed = Date.now() - startedAtRef.current;
      remainingRef.current = Math.max(0, remainingRef.current - elapsed);
    };
  }, [toast.id, toast.createdAt, toast.durationMs, paused, onDismiss]);

  const visual = VARIANT_VISUALS[toast.variant];
  const Icon = visual.icon;

  return (
    <motion.div
      layout={prefersReduced ? false : 'position'}
      initial={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 20, scale: 0.96 }}
      animate={prefersReduced ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
      exit={
        prefersReduced
          ? { opacity: 0, transition: { duration: 0.12 } }
          : { opacity: 0, x: 28, scale: 0.96, transition: { duration: 0.18, ease: 'easeIn' } }
      }
      transition={
        prefersReduced
          ? { duration: 0.14 }
          : { type: 'spring', stiffness: 420, damping: 32, mass: 0.85 }
      }
      role={toast.variant === 'error' ? 'alert' : 'status'}
      data-testid={`toast-${toast.variant}`}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="pointer-events-auto relative overflow-hidden rounded-2xl bg-[#FFFFFF]/96 dark:bg-[#1E1B16]/96 backdrop-blur-md border border-[#1C1B18]/12 dark:border-[#F5F2EB]/14 shadow-[0_16px_40px_-14px_rgba(28,27,24,0.24)] dark:shadow-[0_18px_44px_-14px_rgba(0,0,0,0.6)] text-[#1C1B18] dark:text-[#F5F2EB]"
    >
      <div className="p-4 flex items-start gap-3.5">
        <div
          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${visual.iconBg} ${visual.iconColor}`}
          aria-hidden="true"
        >
          <Icon className={`w-4 h-4 ${toast.variant === 'wishlist' ? 'fill-current' : ''}`} />
        </div>

        <div className="flex-1 min-w-0">
          <p className="text-[11px] font-medium tracking-wide text-[#6B675F] dark:text-[#A7A094]">
            {visual.eyebrow}
          </p>
          <p className="mt-0.5 text-sm font-semibold leading-snug text-[#1C1B18] dark:text-[#F5F2EB]">
            {toast.title}
          </p>
          {toast.description && (
            <p className="mt-1 text-xs leading-relaxed text-[#6B675F] dark:text-[#A7A094] tabular-nums">
              {toast.description}
            </p>
          )}
          {toast.action && (
            <button
              type="button"
              onClick={() => {
                toast.action?.onClick();
                onDismiss(toast.id);
              }}
              className="mt-2 inline-flex items-center text-xs font-semibold text-[#1F4D3A] dark:text-[#F2A93B] hover:underline cursor-pointer"
            >
              {toast.action.label}
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => onDismiss(toast.id)}
          aria-label="Dismiss notification"
          className="p-1.5 -mr-1 -mt-1 rounded-lg text-[#6B675F] dark:text-[#A7A094] hover:text-[#1C1B18] dark:hover:text-[#F5F2EB] hover:bg-[#1C1B18]/5 dark:hover:bg-[#F5F2EB]/8 transition-colors cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Subtle auto-dismiss timeline hairline (hidden when reduced motion or persistent) */}
      {toast.durationMs > 0 && !prefersReduced && (
        <motion.div
          key={`${toast.id}-${toast.createdAt}`}
          aria-hidden="true"
          initial={{ scaleX: 1 }}
          animate={{ scaleX: paused ? 1 : 0 }}
          transition={{ duration: toast.durationMs / 1000, ease: 'linear' }}
          style={{ transformOrigin: 'left center' }}
          className={`h-[2px] w-full opacity-75 ${visual.progressColor}`}
        />
      )}
    </motion.div>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const seqRef = useRef(0);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => dismissToast(prev, id));
  }, []);

  const clearAll = useCallback(() => {
    setToasts(clearToasts());
  }, []);

  const notify = useCallback((input: EnqueueToastInput): string => {
    seqRef.current += 1;
    const generatedId = input.id ?? `kora-toast-${Date.now()}-${seqRef.current}`;
    setToasts((prev) =>
      enqueueToast(prev, input, { id: generatedId, now: Date.now() })
    );
    return generatedId;
  }, []);

  const value = useMemo(
    () => ({ notify, dismiss, clearAll }),
    [notify, dismiss, clearAll]
  );

  return (
    <ToastContext.Provider value={value}>
      {children}

      {/* Global Floating Toast Viewport */}
      <div
        aria-live="polite"
        aria-relevant="additions text"
        aria-label="Notifications"
        data-testid="toast-viewport"
        className="pointer-events-none fixed bottom-20 sm:bottom-6 inset-x-4 sm:inset-x-auto sm:right-6 sm:w-[380px] z-[60] flex flex-col gap-3"
      >
        <AnimatePresence initial={false} mode="popLayout">
          {toasts.map((toast) => (
            <ToastCard key={toast.id} toast={toast} onDismiss={dismiss} />
          ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}
