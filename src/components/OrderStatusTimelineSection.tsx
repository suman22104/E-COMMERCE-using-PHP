/**
 * Detailed Post-Purchase Order Status Timeline section for the Orders & Privacy tab.
 * Displays an interactive order history rail paired with a 4-stage milestone journey
 * (Order Placed -> Processed -> Shipped -> Delivered, plus Return & Refund when applicable)
 * and a timestamped fulfillment event ledger.
 */

import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Check,
  Clock,
  Download,
  FastForward,
  Home,
  MapPin,
  PackageCheck,
  Pause,
  Play,
  ReceiptText,
  RotateCcw,
  Truck,
} from 'lucide-react';
import { formatINR } from '../lib/api.ts';
import { downloadOrderReceiptPdf } from '../lib/orderReceiptPdf.ts';
import {
  buildOrderJourney,
  filterOrdersByStatus,
  getNextOrderStatus,
  getOrderStatusLabel,
  type CanonicalStageKey,
  type OrderHistoryFilter,
} from '../lib/orderTimeline.ts';
import type { OrderRecord } from '../types/commerce.ts';
import { RateDeliveryCard } from './RateDeliveryCard.tsx';
import { SafeImage } from './SafeImage.tsx';
import { useToast } from './ToastProvider.tsx';

interface OrderStatusTimelineSectionProps {
  orders: OrderRecord[];
  focusedOrderId?: string | null;
  advancingOrderId?: string | null;
  autoTrackOrderId?: string | null;
  onAdvanceOrder?: (orderId: string) => void;
  onToggleAutoTrack?: (orderId: string) => void;
  onOrderUpdated: (updated: OrderRecord) => void;
  onStartReturn: (orderId: string) => void;
}

const FILTER_TABS: Array<{ id: OrderHistoryFilter; label: string }> = [
  { id: 'all', label: 'All orders' },
  { id: 'active', label: 'In progress' },
  { id: 'delivered', label: 'Delivered' },
  { id: 'returns', label: 'Returns' },
];

function getStageIcon(stage: CanonicalStageKey) {
  switch (stage) {
    case 'order_placed':
      return ReceiptText;
    case 'processed':
      return PackageCheck;
    case 'shipped':
      return Truck;
    case 'delivered':
      return Home;
    case 'return_refund':
      return RotateCcw;
  }
}

function formatOrderDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function OrderStatusTimelineSection({
  orders,
  focusedOrderId,
  advancingOrderId,
  autoTrackOrderId,
  onAdvanceOrder,
  onToggleAutoTrack,
  onOrderUpdated,
  onStartReturn,
}: OrderStatusTimelineSectionProps) {
  const prefersReduced = useReducedMotion();
  const { notify } = useToast();
  const [filter, setFilter] = useState<OrderHistoryFilter>('all');
  const [selectedOrderId, setSelectedOrderId] = useState<string>(orders[0]?.id ?? '');

  useEffect(() => {
    if (focusedOrderId && orders.some((o) => o.id === focusedOrderId)) {
      setFilter('all');
      setSelectedOrderId(focusedOrderId);
    }
  }, [focusedOrderId, orders]);

  const filteredOrders = useMemo(
    () => filterOrdersByStatus(orders, filter),
    [orders, filter]
  );

  // Keep selectedOrderId valid whenever orders or active filter changes
  useEffect(() => {
    if (filteredOrders.length === 0) {
      setSelectedOrderId('');
      return;
    }
    if (!filteredOrders.some((o) => o.id === selectedOrderId)) {
      setSelectedOrderId(filteredOrders[0].id);
    }
  }, [filteredOrders, selectedOrderId]);

  const activeOrder = useMemo(
    () => filteredOrders.find((o) => o.id === selectedOrderId) ?? filteredOrders[0] ?? null,
    [filteredOrders, selectedOrderId]
  );

  const journey = useMemo(
    () => (activeOrder ? buildOrderJourney(activeOrder) : null),
    [activeOrder]
  );

  const handleDownloadSummary = (order: OrderRecord) => {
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

  return (
    <section
      aria-labelledby="order-timeline-heading"
      data-testid="order-status-timeline-section"
      className="p-6 sm:p-8 rounded-[20px] bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/10 dark:border-[#F5F2EB]/10"
    >
      {/* Section Header + Status Filter Tabs */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-6 border-b border-[#1C1B18]/8 dark:border-[#F5F2EB]/10">
        <div>
          <p className="text-xs font-medium text-[#1F4D3A] dark:text-[#7AC4A4]">
            Post-purchase journey <span aria-hidden="true">·</span> Milestone ledger
          </p>
          <h2
            id="order-timeline-heading"
            className="mt-1 font-editorial text-2xl sm:text-3xl text-[#1C1B18] dark:text-[#F5F2EB]"
          >
            Past Order Status Timeline
          </h2>
          <p className="mt-1.5 text-sm text-[#6B675F] dark:text-[#A7A094]">
            Select any order to inspect every stage from Order Placed and Processed through Shipped and Delivered.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Filter order history by status"
          className="inline-flex flex-wrap items-center gap-1.5"
        >
          {FILTER_TABS.map((tab) => {
            const count = filterOrdersByStatus(orders, tab.id).length;
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(tab.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
                  active
                    ? 'bg-[#1F4D3A] text-[#FAF7F2]'
                    : 'bg-[#FAF7F2] dark:bg-[#24201A] text-[#6B675F] dark:text-[#A7A094] hover:text-[#1C1B18] dark:hover:text-[#F5F2EB]'
                }`}
              >
                {tab.label} ({count})
              </button>
            );
          })}
        </div>
      </div>

      {filteredOrders.length === 0 ? (
        <div className="py-12 text-center">
          <p className="font-editorial text-lg text-[#1C1B18] dark:text-[#F5F2EB]">
            No orders match this status filter.
          </p>
          <button
            type="button"
            onClick={() => setFilter('all')}
            className="mt-3 px-4 py-2 rounded-xl text-xs font-medium bg-[#1F4D3A] text-white cursor-pointer"
          >
            Show all orders
          </button>
        </div>
      ) : (
        <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left Rail: Past & Active Orders Selector */}
          <div
            role="listbox"
            aria-label="Select an order to inspect its status timeline"
            className="lg:col-span-4 space-y-2.5"
          >
            {filteredOrders.map((order) => {
              const selected = activeOrder?.id === order.id;
              const summary = buildOrderJourney(order);
              const firstItem = order.items[0];
              const extraItems = Math.max(0, order.items.length - 1);

              return (
                <button
                  key={order.id}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  data-testid={`timeline-order-option-${order.id}`}
                  onClick={() => setSelectedOrderId(order.id)}
                  className={`w-full text-left p-4 rounded-2xl border transition-all cursor-pointer ${
                    selected
                      ? 'bg-[#FAF7F2] dark:bg-[#27221C] border-[#1F4D3A] dark:border-[#F2A93B] shadow-[0_6px_20px_-14px_rgba(31,77,58,0.4)]'
                      : 'bg-transparent border-[#1C1B18]/10 dark:border-[#F5F2EB]/10 hover:border-[#1C1B18]/25 dark:hover:border-[#F5F2EB]/25'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
                    <span className="font-mono font-medium text-[#1C1B18] dark:text-[#F5F2EB]">
                      {order.id}
                    </span>
                    <span className="text-[#6B675F] dark:text-[#A7A094]">
                      {formatOrderDate(order.createdAt)}
                    </span>
                  </div>

                  <div className="mt-2.5 flex items-center gap-3">
                    {firstItem && (
                      <div className="w-12 aspect-[4/3] rounded-lg overflow-hidden bg-[#EFE9DD] dark:bg-[#14120F] shrink-0">
                        <SafeImage
                          src={firstItem.image}
                          alt={firstItem.productTitle}
                          className="w-full h-full object-cover"
                        />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-[#1C1B18] dark:text-[#F5F2EB] truncate">
                        {firstItem ? firstItem.productTitle : order.customerName}
                      </p>
                      <p className="text-xs text-[#6B675F] dark:text-[#A7A094] tabular-nums">
                        {formatINR(order.grandTotal)}
                        {extraItems > 0 ? ` · +${extraItems} more` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-between text-xs tabular-nums">
                    <span
                      className={`font-medium ${
                        order.status === 'delivered'
                          ? 'text-[#1F4D3A] dark:text-[#7AC4A4]'
                          : order.status === 'return_requested' || order.status === 'refunded'
                          ? 'text-[#B83B24] dark:text-[#F59D8C]'
                          : 'text-[#8A5300] dark:text-[#F2A93B]'
                      }`}
                    >
                      {getOrderStatusLabel(order.status)}
                    </span>
                    <span className="text-[#6B675F] dark:text-[#A7A094]">
                      {summary.completedCoreStages}/{summary.totalCoreStages} stages
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right Stage: Detailed Horizontal Stepper + Chronological Vertical Ledger */}
          <div className="lg:col-span-8">
            <AnimatePresence mode="wait">
              {activeOrder && journey && (
                <motion.div
                  key={activeOrder.id}
                  initial={prefersReduced ? false : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -6 }}
                  transition={{ duration: 0.2 }}
                  data-testid="active-order-journey"
                  className="p-5 sm:p-6 rounded-2xl bg-[#FAF7F2] dark:bg-[#24201A] border border-[#1C1B18]/8 dark:border-[#F5F2EB]/10"
                >
                  {/* Selected Order Summary Header */}
                  <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-[#1C1B18]/8 dark:border-[#F5F2EB]/10">
                    <div>
                      <p className="text-xs font-mono text-[#6B675F] dark:text-[#A7A094] tabular-nums">
                        {activeOrder.id} <span aria-hidden="true">·</span> Placed {formatOrderDate(activeOrder.createdAt)}{' '}
                        <span aria-hidden="true">·</span> {activeOrder.paymentMethod.toUpperCase()}
                      </p>
                      <h3 className="mt-1 font-editorial text-xl sm:text-2xl text-[#1C1B18] dark:text-[#F5F2EB]">
                        {journey.currentStatusLabel} — {formatINR(activeOrder.grandTotal)}
                      </h3>
                      <p className="mt-1 text-xs text-[#6B675F] dark:text-[#A7A094] inline-flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>{activeOrder.shippingAddress}</span>
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {getNextOrderStatus(activeOrder.status) && onAdvanceOrder && (
                        <button
                          type="button"
                          disabled={advancingOrderId === activeOrder.id}
                          onClick={() => onAdvanceOrder(activeOrder.id)}
                          data-testid="advance-order-status-btn"
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium bg-[#1F4D3A] hover:bg-[#173C2D] disabled:opacity-60 text-[#FAF7F2] transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <FastForward className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>
                            {advancingOrderId === activeOrder.id
                              ? 'Updating…'
                              : `Advance to ${getOrderStatusLabel(getNextOrderStatus(activeOrder.status)!)}`}
                          </span>
                        </button>
                      )}

                      {getNextOrderStatus(activeOrder.status) && onToggleAutoTrack && (
                        <button
                          type="button"
                          onClick={() => onToggleAutoTrack(activeOrder.id)}
                          aria-pressed={autoTrackOrderId === activeOrder.id}
                          data-testid="auto-track-order-btn"
                          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                            autoTrackOrderId === activeOrder.id
                              ? 'bg-[#F2A93B] border-[#F2A93B] text-[#1C1B18]'
                              : 'bg-[#FFFFFF] dark:bg-[#1E1B16] border-[#1C1B18]/12 dark:border-[#F5F2EB]/15 hover:border-[#1F4D3A] text-[#1C1B18] dark:text-[#F5F2EB]'
                          }`}
                        >
                          {autoTrackOrderId === activeOrder.id ? (
                            <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                          ) : (
                            <Play className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          <span>
                            {autoTrackOrderId === activeOrder.id ? 'Pause live tracking' : 'Track live to delivery'}
                          </span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handleDownloadSummary(activeOrder)}
                        data-testid="download-order-summary-btn"
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15 hover:border-[#1F4D3A] dark:hover:border-[#7AC4A4] text-[#1C1B18] dark:text-[#F5F2EB] transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5 text-[#1F4D3A] dark:text-[#7AC4A4]" aria-hidden="true" />
                        <span>Download Order Summary</span>
                      </button>

                      {activeOrder.status !== 'return_requested' && activeOrder.status !== 'refunded' && (
                        <button
                          type="button"
                          onClick={() => onStartReturn(activeOrder.id)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15 hover:border-[#E8715A] text-[#1C1B18] dark:text-[#F5F2EB] transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Request return</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* 4-Stage Visual Progress Stepper */}
                  <div className="mt-6">
                    <div className="flex items-center justify-between text-xs text-[#6B675F] dark:text-[#A7A094] tabular-nums">
                      <span className="font-medium text-[#1C1B18] dark:text-[#F5F2EB]">
                        Fulfillment progress
                      </span>
                      <span>{journey.progressPercent}% complete</span>
                    </div>

                    <div className="mt-3 relative">
                      {/* Background track anchored cleanly between 1st and 4th milestone centers */}
                      <div
                        aria-hidden="true"
                        className="hidden sm:block absolute top-4 left-[12.5%] right-[12.5%] h-[2px] bg-[#1C1B18]/10 dark:bg-[#F5F2EB]/12"
                      />
                      {/* Animated completed track */}
                      <div
                        aria-hidden="true"
                        style={{ width: `calc(75% * ${journey.progressPercent / 100})` }}
                        className="hidden sm:block absolute top-4 left-[12.5%] h-[2px] bg-[#1F4D3A] dark:bg-[#7AC4A4] transition-all duration-300"
                      />

                      <ol className="grid grid-cols-2 sm:grid-cols-4 gap-4 relative">
                        {journey.milestones.slice(0, 4).map((step) => {
                          const Icon = getStageIcon(step.key);
                          const isCompleted = step.state === 'completed';
                          const isCurrent = step.state === 'current';

                          return (
                            <li
                              key={step.key}
                              aria-current={isCurrent ? 'step' : undefined}
                              className="flex flex-col items-start sm:items-center sm:text-center"
                            >
                              <div
                                className={`w-8 h-8 rounded-full flex items-center justify-center border transition-colors ${
                                  isCompleted
                                    ? 'bg-[#1F4D3A] border-[#1F4D3A] text-[#FAF7F2] dark:bg-[#7AC4A4] dark:border-[#7AC4A4] dark:text-[#14120F]'
                                    : isCurrent
                                    ? 'bg-[#F2A93B] border-[#F2A93B] text-[#1C1B18]'
                                    : 'bg-[#FFFFFF] dark:bg-[#1E1B16] border-[#1C1B18]/15 dark:border-[#F5F2EB]/18 text-[#6B675F] dark:text-[#A7A094]'
                                }`}
                              >
                                {isCompleted ? (
                                  <Check className="w-4 h-4" aria-hidden="true" />
                                ) : (
                                  <Icon className="w-4 h-4" aria-hidden="true" />
                                )}
                              </div>
                              <p
                                className={`mt-2 text-xs font-semibold ${
                                  isCompleted || isCurrent
                                    ? 'text-[#1C1B18] dark:text-[#F5F2EB]'
                                    : 'text-[#6B675F] dark:text-[#A7A094]'
                                }`}
                              >
                                {step.title}
                              </p>
                              <p className="mt-0.5 text-[11px] text-[#6B675F] dark:text-[#A7A094] tabular-nums">
                                {step.timestamp}
                              </p>
                            </li>
                          );
                        })}
                      </ol>
                    </div>
                  </div>

                  {/* Detailed Chronological Status Ledger */}
                  <div className="mt-7 pt-6 border-t border-[#1C1B18]/8 dark:border-[#F5F2EB]/10">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-[#6B675F] dark:text-[#A7A094]">
                      Detailed status log
                    </h4>

                    <ol className="mt-4 space-y-4">
                      {journey.milestones.map((step, idx) => {
                        const isLast = idx === journey.milestones.length - 1;
                        const isCompleted = step.state === 'completed';
                        const isCurrent = step.state === 'current';

                        return (
                          <li key={step.key} className="relative pl-7">
                            {!isLast && (
                              <span
                                aria-hidden="true"
                                className={`absolute left-[9px] top-5 bottom-[-16px] w-[1.5px] ${
                                  isCompleted
                                    ? 'bg-[#1F4D3A]/45 dark:bg-[#7AC4A4]/45'
                                    : 'bg-[#1C1B18]/12 dark:bg-[#F5F2EB]/12'
                                }`}
                              />
                            )}
                            <span
                              aria-hidden="true"
                              className={`absolute left-0 top-1 w-5 h-5 rounded-full flex items-center justify-center ${
                                isCompleted
                                  ? 'bg-[#1F4D3A]/15 text-[#1F4D3A] dark:bg-[#7AC4A4]/20 dark:text-[#7AC4A4]'
                                  : isCurrent
                                  ? 'bg-[#F2A93B]/25 text-[#8A5300] dark:text-[#F2A93B]'
                                  : 'bg-[#1C1B18]/6 text-[#6B675F] dark:bg-[#F5F2EB]/10 dark:text-[#A7A094]'
                              }`}
                            >
                              {isCompleted ? (
                                <Check className="w-3 h-3" />
                              ) : (
                                <Clock className="w-3 h-3" />
                              )}
                            </span>

                            <div className="flex flex-wrap items-baseline justify-between gap-2">
                              <p className="text-sm font-semibold text-[#1C1B18] dark:text-[#F5F2EB]">
                                {step.title}
                                {isCurrent && (
                                  <span className="ml-2 text-xs font-medium text-[#8A5300] dark:text-[#F2A93B]">
                                    · Current stage
                                  </span>
                                )}
                              </p>
                              <span className="text-xs text-[#6B675F] dark:text-[#A7A094] tabular-nums">
                                {step.timestamp}
                              </span>
                            </div>
                            <p className="mt-0.5 text-xs leading-relaxed text-[#6B675F] dark:text-[#A7A094]">
                              {step.detail}
                            </p>
                          </li>
                        );
                      })}
                    </ol>
                  </div>

                  {/* Rate This Delivery (appears strictly once status === 'delivered') */}
                  <RateDeliveryCard order={activeOrder} onOrderUpdated={onOrderUpdated} />

                  {/* Items + Price Summary Footer */}
                  <div className="mt-6 pt-5 border-t border-[#1C1B18]/8 dark:border-[#F5F2EB]/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex flex-wrap items-center gap-3">
                      {activeOrder.items.map((item) => (
                        <div
                          key={`${item.productId}-${item.variantLabel}`}
                          className="flex items-center gap-2.5 pr-3"
                        >
                          <div className="w-10 aspect-[4/3] rounded-lg overflow-hidden bg-[#EFE9DD] dark:bg-[#1E1B16] shrink-0">
                            <SafeImage
                              src={item.image}
                              alt={item.productTitle}
                              className="w-full h-full object-cover"
                            />
                          </div>
                          <div className="text-xs">
                            <p className="font-medium text-[#1C1B18] dark:text-[#F5F2EB]">
                              {item.productTitle}
                            </p>
                            <p className="text-[#6B675F] dark:text-[#A7A094] tabular-nums">
                              {item.variantLabel} × {item.quantity} · {formatINR(item.unitPrice)}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="text-xs text-[#6B675F] dark:text-[#A7A094] tabular-nums sm:text-right shrink-0">
                      <span>Subtotal {formatINR(activeOrder.subtotal)}</span>
                      {activeOrder.discountTotal > 0 && (
                        <span> · Saved {formatINR(activeOrder.discountTotal)}</span>
                      )}
                      <span>
                        {' '}
                        · Delivery {activeOrder.deliveryTotal === 0 ? 'Free' : formatINR(activeOrder.deliveryTotal)}
                      </span>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      )}
    </section>
  );
}
