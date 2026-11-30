/**
 * 'Rate this delivery' component for Orders & Privacy.
 * Appears strictly after an order reaches the 'Delivered' status, allowing shoppers
 * to submit a 1–5 star rating and optional delivery feedback persisted via REST + SSE.
 */

import { useEffect, useState, type FormEvent } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { CheckCircle2, Pencil, Star } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import {
  canRateDelivery,
  getDeliveryRatingLabel,
  validateDeliveryRating,
} from '../lib/orderTimeline.ts';
import type { OrderRecord } from '../types/commerce.ts';
import { useToast } from './ToastProvider.tsx';

interface RateDeliveryCardProps {
  order: OrderRecord;
  onOrderUpdated: (updated: OrderRecord) => void;
}

export function RateDeliveryCard({ order, onOrderUpdated }: RateDeliveryCardProps) {
  const prefersReduced = useReducedMotion();
  const { notify } = useToast();

  const existing = order.deliveryFeedback;
  const [editing, setEditing] = useState(!existing);
  const [rating, setRating] = useState<number>(existing?.rating ?? 0);
  const [hoveredRating, setHoveredRating] = useState<number>(0);
  const [comment, setComment] = useState<string>(existing?.comment ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Sync local form state when switching between orders or receiving live SSE updates
  useEffect(() => {
    setRating(order.deliveryFeedback?.rating ?? 0);
    setComment(order.deliveryFeedback?.comment ?? '');
    setEditing(!order.deliveryFeedback);
    setHoveredRating(0);
    setError(null);
  }, [order.id, order.deliveryFeedback?.rating, order.deliveryFeedback?.comment]);

  if (!canRateDelivery(order)) {
    return null;
  }

  const displayRating = hoveredRating || rating;
  const activeLabel = displayRating > 0 ? getDeliveryRatingLabel(displayRating) : 'Tap a star to rate';

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const check = validateDeliveryRating(rating, comment);
    if (!check.valid) {
      setError(check.error ?? 'Please select a star rating.');
      return;
    }

    setSubmitting(true);
    try {
      const resp = await apiFetch<{ order: OrderRecord }>(
        `/api/orders/${order.id}/delivery-rating`,
        {
          method: 'POST',
          body: JSON.stringify({
            rating,
            comment: comment.trim() || undefined,
          }),
        }
      );
      onOrderUpdated(resp.order);
      setEditing(false);
      notify({
        id: `delivery-rated-${order.id}`,
        variant: 'info',
        title: `Delivery rating saved — ${order.id}`,
        description: `${rating}/5 stars (${getDeliveryRatingLabel(rating)}). Thank you for helping Kora audit courier quality.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save delivery rating.';
      setError(msg);
      notify({
        variant: 'error',
        title: 'Could not save rating',
        description: msg,
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <motion.div
      initial={prefersReduced ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      data-testid="rate-delivery-card"
      className="mt-6 p-5 rounded-2xl bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/10 dark:border-[#F5F2EB]/12"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-[#1F4D3A] dark:text-[#7AC4A4]">
            Post-delivery feedback <span aria-hidden="true">·</span> {order.id}
          </p>
          <h4 className="mt-0.5 font-editorial text-lg text-[#1C1B18] dark:text-[#F5F2EB]">
            Rate this delivery
          </h4>
          {editing && (
            <p className="mt-0.5 text-xs text-[#6B675F] dark:text-[#A7A094]">
              How were the packaging condition, courier handoff, and arrival timing?
            </p>
          )}
        </div>

        {existing && !editing && (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15 text-[#6B675F] dark:text-[#A7A094] hover:text-[#1C1B18] dark:hover:text-[#F5F2EB] transition-colors cursor-pointer"
          >
            <Pencil className="w-3 h-3" aria-hidden="true" />
            <span>Edit rating</span>
          </button>
        )}
      </div>

      {existing && !editing ? (
        <div
          data-testid="rate-delivery-submitted"
          className="mt-4 pt-4 border-t border-[#1C1B18]/8 dark:border-[#F5F2EB]/10 space-y-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div
                className="inline-flex items-center gap-0.5"
                aria-label={`Rated ${existing.rating} out of 5 stars`}
              >
                {[1, 2, 3, 4, 5].map((star) => (
                  <Star
                    key={star}
                    className={`w-4 h-4 ${
                      star <= existing.rating
                        ? 'fill-[#F2A93B] text-[#F2A93B]'
                        : 'text-[#1C1B18]/20 dark:text-[#F5F2EB]/20'
                    }`}
                    aria-hidden="true"
                  />
                ))}
              </div>
              <span className="text-xs font-semibold text-[#1C1B18] dark:text-[#F5F2EB] tabular-nums">
                {existing.rating}/5 · {getDeliveryRatingLabel(existing.rating)}
              </span>
            </div>

            <span className="inline-flex items-center gap-1 text-[11px] text-[#1F4D3A] dark:text-[#7AC4A4] tabular-nums">
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Submitted {existing.submittedAt}</span>
            </span>
          </div>

          {existing.comment && (
            <p className="text-xs leading-relaxed text-[#6B675F] dark:text-[#A7A094]">
              “{existing.comment}”
            </p>
          )}
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <div
              role="radiogroup"
              aria-label="Rate delivery from 1 to 5 stars"
              className="inline-flex items-center gap-1"
              onMouseLeave={() => setHoveredRating(0)}
            >
              {[1, 2, 3, 4, 5].map((star) => {
                const filled = star <= displayRating;
                return (
                  <button
                    key={star}
                    type="button"
                    role="radio"
                    aria-checked={rating === star}
                    aria-label={`${star} out of 5 stars — ${getDeliveryRatingLabel(star)}`}
                    data-testid={`delivery-star-${star}`}
                    onMouseEnter={() => setHoveredRating(star)}
                    onFocus={() => setHoveredRating(star)}
                    onBlur={() => setHoveredRating(0)}
                    onClick={() => {
                      setRating(star);
                      setError(null);
                    }}
                    className="p-1.5 rounded-lg hover:bg-[#FAF7F2] dark:hover:bg-[#27231D] transition-transform active:scale-95 cursor-pointer"
                  >
                    <Star
                      className={`w-6 h-6 transition-colors ${
                        filled
                          ? 'fill-[#F2A93B] text-[#F2A93B]'
                          : 'text-[#6B675F]/40 dark:text-[#A7A094]/40'
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                );
              })}
            </div>

            <span className="text-xs font-medium text-[#6B675F] dark:text-[#A7A094] tabular-nums">
              {displayRating > 0 ? `${displayRating}/5 · ${activeLabel}` : activeLabel}
            </span>
          </div>

          <div>
            <label
              htmlFor={`delivery-feedback-${order.id}`}
              className="block text-xs font-medium text-[#6B675F] dark:text-[#A7A094]"
            >
              Optional feedback on your delivery experience
            </label>
            <textarea
              id={`delivery-feedback-${order.id}`}
              rows={2}
              maxLength={400}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="e.g. Arrived right on schedule, plastic-free parcel was spotless, polite OTP handoff."
              className="mt-1.5 w-full px-3.5 py-2.5 text-sm rounded-xl bg-[#FAF7F2] dark:bg-[#14120F] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15 text-[#1C1B18] dark:text-[#F5F2EB] placeholder:text-[#6B675F]/75 dark:placeholder:text-[#A7A094]/70 focus:outline-none focus:border-[#1F4D3A]"
            />
            {comment.length > 0 && (
              <p className="mt-1 text-[11px] text-right text-[#6B675F] dark:text-[#A7A094] tabular-nums">
                {comment.length}/400
              </p>
            )}
          </div>

          {error && (
            <p role="alert" className="text-xs font-medium text-[#B83B24] dark:text-[#F59D8C]">
              {error}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="submit"
              disabled={submitting || rating < 1}
              data-testid="submit-delivery-rating-btn"
              className="px-4 py-2 rounded-xl text-xs font-medium bg-[#1F4D3A] hover:bg-[#173C2D] disabled:opacity-50 text-[#FAF7F2] transition-colors cursor-pointer whitespace-nowrap"
            >
              {submitting ? 'Saving rating…' : existing ? 'Update rating' : 'Submit delivery rating'}
            </button>

            {existing && (
              <button
                type="button"
                onClick={() => {
                  setRating(existing.rating);
                  setComment(existing.comment ?? '');
                  setEditing(false);
                }}
                className="px-3.5 py-2 rounded-xl text-xs font-medium text-[#6B675F] dark:text-[#A7A094] hover:text-[#1C1B18] dark:hover:text-[#F5F2EB] cursor-pointer"
              >
                Cancel
              </button>
            )}
          </div>
        </form>
      )}
    </motion.div>
  );
}
