import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Clock, Download, PackageCheck, RotateCcw, Shield, Star, Trash2 } from 'lucide-react';
import { apiFetch, formatINR } from '../lib/api.ts';
import { downloadOrderReceiptPdf } from '../lib/orderReceiptPdf.ts';
import {
  detectDeliveredOrderTransitions,
  getNextOrderStatus,
} from '../lib/orderTimeline.ts';
import { getFitVerdictLabel } from '../lib/smartSizeFit.ts';
import type { OrderRecord, OrderStatus, UserProfile } from '../types/commerce.ts';
import { MonthlySpendingTrendsSection } from './MonthlySpendingTrendsSection.tsx';
import { OrderStatusTimelineSection } from './OrderStatusTimelineSection.tsx';
import { PostPurchaseFitSurveySection } from './PostPurchaseFitSurveySection.tsx';
import { SafeImage } from './SafeImage.tsx';
import { useToast } from './ToastProvider.tsx';

interface OrdersAndPrivacyViewProps {
  orders: OrderRecord[];
  onOrderUpdated: (updated: OrderRecord) => void;
  onOrdersSynced?: (latest: OrderRecord[]) => void;
  onOpenProduct?: (productId: string) => void;
}

export function OrdersAndPrivacyView({
  orders,
  onOrderUpdated,
  onOrdersSynced,
  onOpenProduct,
}: OrdersAndPrivacyViewProps) {
  const { notify } = useToast();
  const [returningId, setReturningId] = useState<string | null>(null);
  const [returnReason, setReturnReason] = useState('');
  const [returnStatus, setReturnStatus] = useState<string | null>(null);
  const [focusedOrderId, setFocusedOrderId] = useState<string | null>(null);
  const [advancingOrderId, setAdvancingOrderId] = useState<string | null>(null);
  const [autoTrackOrderId, setAutoTrackOrderId] = useState<string | null>(null);

  const [aiProfile, setAiProfile] = useState<UserProfile['aiProfile'] | null>(null);
  const [privacyPledge, setPrivacyPledge] = useState('');
  const [profileCleared, setProfileCleared] = useState(false);

  // Track last-seen status per order to trigger Delivered toast exactly once per transition
  const knownStatusesRef = useRef<Map<string, OrderStatus>>(
    new Map(orders.map((o) => [o.id, o.status]))
  );
  const announcedDeliveredRef = useRef<Set<string>>(
    new Set(orders.filter((o) => o.status === 'delivered').map((o) => o.id))
  );
  const ordersRef = useRef<OrderRecord[]>(orders);
  ordersRef.current = orders;
  const onOrderUpdatedRef = useRef(onOrderUpdated);
  onOrderUpdatedRef.current = onOrderUpdated;
  const onOrdersSyncedRef = useRef(onOrdersSynced);
  onOrdersSyncedRef.current = onOrdersSynced;

  const announceDeliveredOrders = useCallback(
    (incoming: OrderRecord[]) => {
      const newlyDelivered = detectDeliveredOrderTransitions(knownStatusesRef.current, incoming);
      for (const order of newlyDelivered) {
        if (announcedDeliveredRef.current.has(order.id)) continue;
        announcedDeliveredRef.current.add(order.id);
        const leadItem = order.items[0]?.productTitle;
        notify({
          id: `delivered-${order.id}`,
          variant: 'delivery',
          title: `Order delivered — ${order.id}`,
          description: leadItem
            ? `${leadItem} has arrived with OTP verification.`
            : 'Your shipment has been delivered with OTP verification.',
          action: {
            label: 'View timeline',
            onClick: () => {
              setFocusedOrderId(order.id);
              document
                .querySelector('[data-testid="order-status-timeline-section"]')
                ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            },
          },
        });
      }

      const nextMap = new Map(knownStatusesRef.current);
      for (const order of incoming) {
        nextMap.set(order.id, order.status);
      }
      knownStatusesRef.current = nextMap;
    },
    [notify]
  );

  // Keep baseline status map in sync if a new order is added via checkout
  useEffect(() => {
    for (const order of orders) {
      if (!knownStatusesRef.current.has(order.id)) {
        knownStatusesRef.current.set(order.id, order.status);
        if (order.status === 'delivered') {
          announcedDeliveredRef.current.add(order.id);
        }
      }
    }
  }, [orders]);

  // Real-time order tracking: SSE stream + 4-second server polling fallback
  useEffect(() => {
    let active = true;

    const syncFromServer = async () => {
      try {
        const res = await apiFetch<{ orders: OrderRecord[] }>('/api/orders');
        if (!active) return;
        announceDeliveredOrders(res.orders);
        onOrdersSyncedRef.current?.(res.orders);
      } catch {
        // Silent retry on next poll tick
      }
    };

    // Live SSE push channel
    let stream: EventSource | null = null;
    if (typeof window !== 'undefined' && typeof window.EventSource !== 'undefined') {
      try {
        stream = new EventSource('/api/orders/stream');
        stream.addEventListener('order:updated', (event) => {
          if (!active) return;
          try {
            const parsed = JSON.parse((event as MessageEvent).data) as { order?: OrderRecord };
            if (!parsed.order) return;
            const updated = parsed.order;
            const merged = ordersRef.current.some((o) => o.id === updated.id)
              ? ordersRef.current.map((o) => (o.id === updated.id ? updated : o))
              : [updated, ...ordersRef.current];
            announceDeliveredOrders(merged);
            onOrderUpdatedRef.current(updated);
          } catch {
            // Ignore malformed event payload
          }
        });
      } catch {
        // Fallback solely to polling if EventSource cannot open
      }
    }

    const pollInterval = window.setInterval(syncFromServer, 4000);

    return () => {
      active = false;
      window.clearInterval(pollInterval);
      stream?.close();
    };
  }, [announceDeliveredOrders]);

  const handleAdvanceOrder = useCallback(
    async (orderId: string) => {
      setAdvancingOrderId(orderId);
      try {
        const resp = await apiFetch<{ order: OrderRecord; advanced: boolean }>(
          `/api/orders/${orderId}/advance`,
          { method: 'POST' }
        );
        const merged = ordersRef.current.map((o) => (o.id === resp.order.id ? resp.order : o));
        announceDeliveredOrders(merged);
        onOrderUpdated(resp.order);
        if (!getNextOrderStatus(resp.order.status)) {
          setAutoTrackOrderId((curr) => (curr === orderId ? null : curr));
        }
      } catch (err) {
        notify({
          variant: 'error',
          title: 'Could not refresh shipment status',
          description: err instanceof Error ? err.message : 'Try again in a moment.',
        });
        setAutoTrackOrderId((curr) => (curr === orderId ? null : curr));
      } finally {
        setAdvancingOrderId((curr) => (curr === orderId ? null : curr));
      }
    },
    [announceDeliveredOrders, notify, onOrderUpdated]
  );

  // Automated live courier progression when user opts into Auto-track live for an active order
  useEffect(() => {
    if (!autoTrackOrderId) return;
    const target = ordersRef.current.find((o) => o.id === autoTrackOrderId);
    if (!target || !getNextOrderStatus(target.status)) {
      setAutoTrackOrderId(null);
      return;
    }

    const timer = window.setTimeout(() => {
      handleAdvanceOrder(autoTrackOrderId);
    }, 2200);

    return () => window.clearTimeout(timer);
  }, [autoTrackOrderId, orders, handleAdvanceOrder]);

  useEffect(() => {
    apiFetch<{ aiProfile: UserProfile['aiProfile']; privacyPledge: string }>('/api/ai/profile')
      .then((res) => {
        setAiProfile(res.aiProfile);
        setPrivacyPledge(res.privacyPledge);
      })
      .catch(() => {});
  }, []);

  const handleRequestReturn = async (orderId: string) => {
    setReturnStatus(null);
    try {
      const resp = await apiFetch<{ order: OrderRecord }>(`/api/orders/${orderId}/return`, {
        method: 'POST',
        body: JSON.stringify({ reason: returnReason }),
      });
      onOrderUpdated(resp.order);
      setReturningId(null);
      setReturnReason('');
      const msg = `Return initiated for ${orderId}. Refund will process upon pickup verification.`;
      setReturnStatus(msg);
      notify({
        variant: 'info',
        title: `Return requested — ${orderId}`,
        description: 'Status timeline updated. Pickup & refund confirmation sent.',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Return request failed.';
      setReturnStatus(msg);
      notify({
        variant: 'error',
        title: 'Could not submit return',
        description: msg,
      });
    }
  };

  const handleJumpToReturn = (orderId: string) => {
    setReturningId(orderId);
    window.setTimeout(() => {
      document.getElementById(`order-card-${orderId}`)?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }, 60);
  };

  const handleDownloadOrderSummary = (order: OrderRecord) => {
    try {
      const filename = downloadOrderReceiptPdf(order);
      notify({
        variant: 'info',
        title: 'Order summary downloaded',
        description: `Saved ${filename} with itemized totals and full purchase history.`,
      });
    } catch {
      notify({
        variant: 'error',
        title: 'Could not generate PDF receipt',
        description: 'Please try downloading the order summary again.',
      });
    }
  };

  const handleDeleteAiProfile = async () => {
    try {
      const resp = await apiFetch<{ aiProfile: UserProfile['aiProfile'] }>('/api/ai/profile', {
        method: 'DELETE',
      });
      setAiProfile(resp.aiProfile);
      setProfileCleared(true);
      notify({
        variant: 'info',
        title: 'AI shopping profile deleted',
        description: 'Personalization data has been permanently cleared.',
      });
    } catch {
      // Ignore
    }
  };

  return (
    <section className="py-12 md:py-16">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
        <div>
          <p className="text-xs font-medium text-[#6B675F] dark:text-[#A7A094]">
            Live order tracking, returns & AI privacy controls
          </p>
          <h1 className="mt-1 font-editorial text-3xl sm:text-4xl text-[#1C1B18] dark:text-[#F5F2EB]">
            Your Orders & Privacy
          </h1>
        </div>

        {returnStatus && (
          <p role="status" className="p-4 rounded-2xl bg-[#1F4D3A]/10 text-sm text-[#1F4D3A] dark:text-[#7AC4A4]">
            {returnStatus}
          </p>
        )}

        {/* Detailed Post-Purchase Order Status Timeline Section with Live Tracking */}
        <OrderStatusTimelineSection
          orders={orders}
          focusedOrderId={focusedOrderId}
          advancingOrderId={advancingOrderId}
          autoTrackOrderId={autoTrackOrderId}
          onAdvanceOrder={handleAdvanceOrder}
          onToggleAutoTrack={(orderId) =>
            setAutoTrackOrderId((curr) => (curr === orderId ? null : orderId))
          }
          onOrderUpdated={onOrderUpdated}
          onStartReturn={handleJumpToReturn}
        />

        {/* Post-Purchase 'How did it fit?' Survey that auto-calibrates Smart Size & Fit */}
        <PostPurchaseFitSurveySection
          orders={orders}
          aiProfile={aiProfile}
          onOrderUpdated={onOrderUpdated}
          onAiProfileUpdated={(updatedProfile) => {
            setAiProfile(updatedProfile);
            setProfileCleared(false);
          }}
          onOpenProduct={onOpenProduct}
        />

        {/* Recharts Monthly Spending Trends Visualization (Past 12 Months) */}
        <MonthlySpendingTrendsSection orders={orders} />

        {/* Itemized Order Receipts & Return Controls */}
        <div className="space-y-6">
          <div>
            <p className="text-xs font-medium text-[#6B675F] dark:text-[#A7A094]">
              Receipts & post-purchase actions
            </p>
            <h2 className="mt-1 font-editorial text-2xl text-[#1C1B18] dark:text-[#F5F2EB]">
              Order Receipts & Returns
            </h2>
          </div>

          {orders.map((order) => (
            <article
              key={order.id}
              id={`order-card-${order.id}`}
              className="p-6 sm:p-7 rounded-[20px] bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/10 dark:border-[#F5F2EB]/10"
            >
              <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-[#1C1B18]/8 dark:border-[#F5F2EB]/10">
                <div>
                  <p className="text-xs font-mono text-[#6B675F] dark:text-[#A7A094]">
                    {order.id} · {order.paymentMethod.toUpperCase()} ({order.paymentStatus.replace('_', ' ')})
                  </p>
                  <h2 className="mt-1 font-editorial text-xl text-[#1C1B18] dark:text-[#F5F2EB]">
                    {order.customerName} — {formatINR(order.grandTotal)}
                  </h2>
                  <p className="text-xs text-[#6B675F] dark:text-[#A7A094] mt-0.5">{order.shippingAddress}</p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {order.status === 'delivered' &&
                    (order.deliveryFeedback ? (
                      <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-medium bg-[#FAF7F2] dark:bg-[#24201A] text-[#1C1B18] dark:text-[#F5F2EB] tabular-nums">
                        <Star className="w-3.5 h-3.5 fill-[#F2A93B] text-[#F2A93B]" aria-hidden="true" />
                        <span>Delivery rated {order.deliveryFeedback.rating}/5</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setFocusedOrderId(order.id);
                          document
                            .querySelector('[data-testid="order-status-timeline-section"]')
                            ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium border border-[#F2A93B]/60 text-[#8A5300] dark:text-[#F2A93B] hover:bg-[#F2A93B]/10 cursor-pointer"
                      >
                        <Star className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Rate this delivery</span>
                      </button>
                    ))}

                  <button
                    type="button"
                    onClick={() => handleDownloadOrderSummary(order)}
                    data-testid={`download-order-summary-${order.id}`}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium border border-[#1C1B18]/15 dark:border-[#F5F2EB]/15 hover:border-[#1F4D3A] dark:hover:border-[#7AC4A4] cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5 text-[#1F4D3A] dark:text-[#7AC4A4]" aria-hidden="true" />
                    <span>Download Order Summary</span>
                  </button>

                  {order.status !== 'return_requested' && order.status !== 'refunded' && (
                    <button
                      type="button"
                      onClick={() => setReturningId((curr) => (curr === order.id ? null : order.id))}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium border border-[#1C1B18]/15 dark:border-[#F5F2EB]/15 hover:border-[#E8715A] cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Return or refund</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Return Form */}
              {returningId === order.id && (
                <div className="mt-4 p-4 rounded-2xl bg-[#FAF7F2] dark:bg-[#24201A] flex flex-col sm:flex-row gap-3">
                  <input
                    type="text"
                    value={returnReason}
                    onChange={(e) => setReturnReason(e.target.value)}
                    placeholder="Reason for return (e.g. Size M felt tight around shoulders)"
                    aria-label="Return reason"
                    className="flex-1 px-3.5 py-2 text-sm rounded-xl bg-[#FFFFFF] dark:bg-[#14120F] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15"
                  />
                  <button
                    type="button"
                    onClick={() => handleRequestReturn(order.id)}
                    className="px-4 py-2 rounded-xl text-xs font-medium bg-[#E8715A] text-white cursor-pointer whitespace-nowrap"
                  >
                    Submit return request
                  </button>
                </div>
              )}

              {/* Items + Timeline Grid */}
              <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-8">
                <div className="lg:col-span-5 space-y-3">
                  {order.items.map((item) => (
                    <div key={`${item.productId}-${item.variantLabel}`} className="flex items-center gap-3.5">
                      <div className="w-16 aspect-[4/3] rounded-xl overflow-hidden shrink-0">
                        <SafeImage src={item.image} alt={item.productTitle} className="w-full h-full object-cover" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#1C1B18] dark:text-[#F5F2EB] truncate">
                          {item.productTitle}
                        </p>
                        <p className="text-xs text-[#6B675F] dark:text-[#A7A094] tabular-nums">
                          {item.variantLabel} × {item.quantity} · {formatINR(item.unitPrice)}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="lg:col-span-7">
                  <p className="text-xs font-medium text-[#6B675F] dark:text-[#A7A094] flex items-center gap-1.5">
                    <PackageCheck className="w-3.5 h-3.5 text-[#1F4D3A] dark:text-[#7AC4A4]" aria-hidden="true" />
                    <span>Live status timeline</span>
                  </p>
                  <ol className="mt-3 space-y-3">
                    {order.timeline.map((step, idx) => (
                      <li key={`${step.status}-${idx}`} className="flex items-start gap-3 text-xs">
                        {step.completed ? (
                          <CheckCircle2 className="w-4 h-4 text-[#1F4D3A] dark:text-[#7AC4A4] shrink-0 mt-0.5" aria-hidden="true" />
                        ) : (
                          <Clock className="w-4 h-4 text-[#6B675F]/50 dark:text-[#A7A094]/50 shrink-0 mt-0.5" aria-hidden="true" />
                        )}
                        <div className="flex-1 flex flex-wrap justify-between gap-2">
                          <span
                            className={
                              step.completed
                                ? 'font-medium text-[#1C1B18] dark:text-[#F5F2EB]'
                                : 'text-[#6B675F] dark:text-[#A7A094]'
                            }
                          >
                            {step.label}
                          </span>
                          <span className="text-[#6B675F] dark:text-[#A7A094] tabular-nums">{step.timestamp}</span>
                        </div>
                      </li>
                    ))}
                  </ol>
                </div>
              </div>
            </article>
          ))}
        </div>

        {/* AI Privacy Profile Transparency & Deletion */}
        <section className="p-6 sm:p-8 rounded-[20px] bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/10 dark:border-[#F5F2EB]/10">
          <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
            <div className="max-w-2xl">
              <p className="text-xs font-medium text-[#1F4D3A] dark:text-[#7AC4A4] flex items-center gap-1.5">
                <Shield className="w-3.5 h-3.5" aria-hidden="true" />
                <span>AI Privacy & Data Minimization</span>
              </p>
              <h2 className="mt-1 font-editorial text-2xl text-[#1C1B18] dark:text-[#F5F2EB]">
                Your AI Shopping Profile
              </h2>
              <p className="mt-2 text-sm text-[#6B675F] dark:text-[#A7A094] leading-relaxed">
                {privacyPledge ||
                  'Kora never sends your personal identity, email, or address to any LLM provider.'}
              </p>
            </div>

            <button
              type="button"
              onClick={handleDeleteAiProfile}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-medium border border-[#E8715A]/45 text-[#B83B24] dark:text-[#F59D8C] hover:bg-[#E8715A]/10 cursor-pointer whitespace-nowrap self-start"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Delete my AI profile</span>
            </button>
          </div>

          {profileCleared && (
            <p role="status" className="mt-4 text-xs font-medium text-[#1F4D3A] dark:text-[#7AC4A4]">
              Your AI sizing & preference profile has been permanently cleared and personalization turned off.
            </p>
          )}

          {aiProfile && (
            <dl className="mt-6 pt-5 border-t border-[#1C1B18]/8 dark:border-[#F5F2EB]/10 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div>
                <dt className="text-[#6B675F] dark:text-[#A7A094]">Voluntary fit measurements</dt>
                <dd className="mt-1 font-medium tabular-nums text-[#1C1B18] dark:text-[#F5F2EB]">
                  {aiProfile.heightCm && aiProfile.weightKg
                    ? `${aiProfile.heightCm} cm · ${aiProfile.weightKg} kg (${aiProfile.fitPreference} fit)`
                    : 'None stored'}
                </dd>
              </div>
              <div>
                <dt className="text-[#6B675F] dark:text-[#A7A094]">Fit survey & return signals</dt>
                <dd
                  data-testid="ai-profile-past-sizes"
                  className="mt-1 font-medium text-[#1C1B18] dark:text-[#F5F2EB]"
                >
                  {aiProfile.pastSizes.length > 0
                    ? aiProfile.pastSizes
                        .map((s) =>
                          s.fitVerdict
                            ? `${s.size} (${getFitVerdictLabel(s.fitVerdict)})`
                            : `${s.size}${s.returned ? ' (returned)' : ''}`
                        )
                        .join(', ')
                    : 'None stored'}
                </dd>
              </div>
              <div>
                <dt className="text-[#6B675F] dark:text-[#A7A094]">Personalization status</dt>
                <dd className="mt-1 font-medium text-[#1C1B18] dark:text-[#F5F2EB]">
                  {aiProfile.personalizationEnabled ? 'Enabled (opt-in)' : 'Disabled'}
                </dd>
              </div>
            </dl>
          )}
        </section>
      </div>
    </section>
  );
}
