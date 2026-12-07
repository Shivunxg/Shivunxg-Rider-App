import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Clock,
  MapPin,
  Megaphone,
  Navigation,
  Package,
  PackagePlus,
  Search,
  X,
} from 'lucide-react';
import {
  DeliveryStatus,
  type DeliveryOrder,
  type GeocodeResult,
  type Rider,
} from '../types';
import {
  formatCurrencyInr,
  formatDistance,
  getDeliveryStatusLabel,
  haversineDistanceM,
  openExternalNavigation,
} from '../utils/geo';

interface OrdersViewProps {
  rider: Rider;
  orders: DeliveryOrder[];
  activeOrderId: string | null;
  riderLat: number;
  riderLng: number;
  authToken: string;
  onSelectOrder: (orderId: string) => void;
  onOrderCreated: (order: DeliveryOrder) => void;
  onStartShift: () => Promise<void>;
  onOpenEndShift: () => void;
}

function getElapsedLabel(startTime?: string): string {
  if (!startTime) return '0h 00m';
  const match = startTime.match(/^(\d{1,2}):(\d{2})/);
  if (!match) return 'Active';
  const now = new Date();
  const start = new Date();
  start.setHours(Number(match[1]), Number(match[2]), 0, 0);
  const diffMin = Math.max(
    1,
    Math.floor((now.getTime() - start.getTime()) / 60000)
  );
  const hrs = Math.floor(diffMin / 60);
  const mins = diffMin % 60;
  return `${hrs}h ${String(mins).padStart(2, '0')}m`;
}

function getChipStyles(status: DeliveryStatus): string {
  switch (status) {
    case DeliveryStatus.DELIVERED:
      return 'bg-success-container text-on-success-container';
    case DeliveryStatus.PICKED_UP:
    case DeliveryStatus.IN_TRANSIT:
      return 'bg-light-primary-container text-light-on-primary-container';
    case DeliveryStatus.PENDING:
      return 'bg-warning-container text-on-warning-container';
    case DeliveryStatus.UNDELIVERED:
    case DeliveryStatus.RTO_IN_TRANSIT:
      return 'bg-danger-container text-on-danger-container';
    default:
      return 'bg-light-surface-container text-light-on-surface-variant';
  }
}

export const OrdersView: React.FC<OrdersViewProps> = ({
  rider,
  orders,
  activeOrderId,
  riderLat,
  riderLng,
  authToken,
  onSelectOrder,
  onOrderCreated,
  onStartShift,
  onOpenEndShift,
}) => {
  const [filter, setFilter] = useState<'active' | 'rto' | 'completed'>('active');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [startingShift, setStartingShift] = useState(false);

  const [customerName, setCustomerName] = useState('Aarav Mehta');
  const [customerPhone, setCustomerPhone] = useState('+919845099887');
  const [itemName, setItemName] = useState('Priority Electronics Parcel');
  const [isCOD, setIsCOD] = useState(true);
  const [codAmount, setCodAmount] = useState('1250');
  const [payoutInr, setPayoutInr] = useState('150');
  const [addressQuery, setAddressQuery] = useState('Koramangala, Bengaluru');
  const [selectedDest, setSelectedDest] = useState({
    label: 'Koramangala 4th Block',
    address: '80 Feet Rd, 4th Block, Koramangala, Bengaluru',
    lat: 12.9352,
    lng: 77.6245,
  });
  const [searchResults, setSearchResults] = useState<GeocodeResult[]>([]);
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const activeList = useMemo(
    () =>
      orders.filter(
        (o) =>
          o.status === DeliveryStatus.ASSIGNED ||
          o.status === DeliveryStatus.PENDING ||
          o.status === DeliveryStatus.PICKED_UP ||
          o.status === DeliveryStatus.IN_TRANSIT
      ),
    [orders]
  );

  const rtoList = useMemo(
    () =>
      orders.filter(
        (o) =>
          o.status === DeliveryStatus.UNDELIVERED ||
          o.status === DeliveryStatus.RTO_IN_TRANSIT ||
          o.status === DeliveryStatus.RTO_COMPLETE
      ),
    [orders]
  );

  const completedList = useMemo(
    () =>
      orders.filter(
        (o) =>
          o.status === DeliveryStatus.DELIVERED ||
          o.status === DeliveryStatus.CANCELLED
      ),
    [orders]
  );

  const visibleOrders =
    filter === 'active'
      ? activeList
      : filter === 'rto'
        ? rtoList
        : completedList;

  const shiftActive = Boolean(rider.isOnline);
  const deliveredTodayCount = completedList.filter(
    (o) => o.status === DeliveryStatus.DELIVERED
  ).length;
  const earnedToday = completedList
    .filter((o) => o.status === DeliveryStatus.DELIVERED)
    .reduce((sum, o) => sum + (o.payoutInr ?? 130), 0);
  const hoursToday =
    rider.performanceHistory[0]?.hoursWorked ?? (shiftActive ? 2.2 : 0);

  const initials = rider.name
    .split(' ')
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const searchAddress = async () => {
    if (addressQuery.trim().length < 2) return;
    try {
      const res = await fetch(
        `/api/geocode?q=${encodeURIComponent(addressQuery)}`
      );
      const data = await res.json();
      setSearchResults(data.results || []);
    } catch {
      // Ignore transient search error
    }
  };

  const handleCreateOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setCreating(true);
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          customerName,
          customerPhone,
          deliveryAddress: selectedDest.address,
          lat: selectedDest.lat,
          lng: selectedDest.lng,
          items: [{ name: itemName, qty: 1, weight: '1.4 kg' }],
          isCOD,
          codAmount: isCOD ? Number(codAmount) || 500 : undefined,
          payoutInr: Number(payoutInr) || 140,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error || 'Could not create delivery order.');
        return;
      }
      onOrderCreated(data.order);
      setShowCreateModal(false);
    } catch {
      setFormError('Network error creating delivery order.');
    } finally {
      setCreating(false);
    }
  };

  const handleStartShiftClick = async () => {
    setStartingShift(true);
    try {
      await onStartShift();
    } finally {
      setStartingShift(false);
    }
  };

  const hourNow = new Date().getHours();
  const greeting =
    hourNow < 12
      ? 'Good Morning'
      : hourNow < 17
        ? 'Good Afternoon'
        : 'Good Evening';

  return (
    <div className="min-h-full bg-light-surface">
      {/* Golden Amber Hero Header (inspired by reference courier dashboard) */}
      <section className="bg-amber-hero text-on-amber-hero rounded-b-2xl shadow-xs">
        <div className="max-w-6xl mx-auto px-4 pt-4 pb-5 flex flex-col gap-3.5">
          {/* Floating White Location / Hub Pill */}
          <div className="flex items-center justify-between gap-2.5">
            <div className="flex-1 min-w-0 bg-white rounded-full px-3.5 py-2 shadow-xs flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-success shrink-0" />
              <span className="text-xs font-semibold text-light-on-surface truncate">
                {rider.clientName} · {rider.city}
              </span>
            </div>

            {shiftActive ? (
              <button
                type="button"
                onClick={onOpenEndShift}
                className="shrink-0 min-h-[38px] inline-flex items-center justify-center px-3.5 py-1.5 rounded-full bg-navy text-on-navy hover:opacity-95 text-xs font-semibold transition-opacity duration-[120ms] ease-out cursor-pointer"
              >
                End Shift
              </button>
            ) : (
              <button
                type="button"
                disabled={startingShift}
                onClick={() => void handleStartShiftClick()}
                className="shrink-0 min-h-[38px] inline-flex items-center justify-center px-4 py-1.5 rounded-full bg-navy text-on-navy shadow-xs hover:opacity-95 text-xs font-semibold transition-opacity duration-[120ms] ease-out cursor-pointer disabled:opacity-60"
              >
                {startingShift ? 'Starting...' : 'Start Shift'}
              </button>
            )}
          </div>

          {/* Greeting + Avatar + Active Status */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-full overflow-hidden bg-white border-2 border-white shadow-xs text-navy flex items-center justify-center shrink-0">
                {rider.photoUrl ? (
                  <img
                    src={rider.photoUrl}
                    alt={rider.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="font-title text-sm font-bold">
                    {initials}
                  </span>
                )}
              </div>
              <div className="flex flex-col min-w-0">
                <span className="text-xs font-medium text-on-amber-hero/80">
                  {greeting},
                </span>
                <h1 className="font-headline text-[22px] leading-[28px] tracking-[-0.25px] font-bold text-on-amber-hero truncate">
                  {rider.name.split(' ')[0]}
                </h1>
              </div>
            </div>

            {shiftActive && (
              <div className="flex items-center gap-2 shrink-0 bg-white/85 px-3 py-1.5 rounded-full shadow-2xs">
                <span className="w-2 h-2 rounded-full bg-success animate-pulse" />
                <span className="text-xs font-semibold text-navy">Active</span>
                <span className="text-light-outline">·</span>
                <span className="inline-flex items-center gap-1 font-mono text-xs font-bold text-navy tabular-nums">
                  <Clock className="w-3 h-3 text-tangerine" />
                  {getElapsedLabel(rider.currentCheckIn?.startTime)}
                </span>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Main Content */}
      <div className="max-w-6xl mx-auto px-4 py-4 sm:py-5 flex flex-col gap-4">
        {/* Summary Metric Tiles */}
        <section
          aria-label="Shift summary"
          className="grid grid-cols-3 gap-2.5 sm:gap-3 items-stretch"
        >
          <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-2xl p-3.5 flex flex-col justify-between gap-1.5 shadow-2xs">
            <div className="flex items-center justify-between gap-1">
              <span className="font-mono text-xl sm:text-2xl font-bold tabular-nums text-tangerine">
                {formatCurrencyInr(earnedToday)}
              </span>
              <span className="w-5 h-5 rounded-full bg-success-container text-success flex items-center justify-center text-[10px] font-bold">
                ▲
              </span>
            </div>
            <span className="text-[11px] font-medium text-light-on-surface-variant">
              Money Earned
            </span>
          </div>

          <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-2xl p-3.5 flex flex-col justify-between gap-1.5 shadow-2xs">
            <div className="flex items-center justify-between gap-1">
              <span className="font-mono text-xl sm:text-2xl font-bold tabular-nums text-light-on-surface">
                {shiftActive || deliveredTodayCount > 0 ? deliveredTodayCount : 0}
              </span>
              <span className="w-5 h-5 rounded-full bg-light-primary-container text-light-primary flex items-center justify-center text-[10px] font-bold">
                •
              </span>
            </div>
            <span className="text-[11px] font-medium text-light-on-surface-variant">
              Total Drops
            </span>
          </div>

          <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-2xl p-3.5 flex flex-col justify-between gap-1.5 shadow-2xs">
            <div className="flex items-center justify-between gap-1">
              <span className="font-mono text-xl sm:text-2xl font-bold tabular-nums text-light-on-surface">
                {shiftActive ? `${hoursToday.toFixed(1)}h` : '—'}
              </span>
              <span className="w-5 h-5 rounded-full bg-amber-hero/25 text-warning flex items-center justify-center text-[10px] font-bold">
                ⏱
              </span>
            </div>
            <span className="text-[11px] font-medium text-light-on-surface-variant">
              Hours Spent
            </span>
          </div>
        </section>

        {/* Announcement Banner when Shift Inactive */}
        {!shiftActive && (
          <section
            aria-label="Route announcement"
            className="bg-tangerine text-on-tangerine rounded-xl p-3.5 flex items-center justify-between gap-3 shadow-xs"
          >
            <div className="flex items-start gap-2.5">
              <Megaphone className="w-4 h-4 shrink-0 mt-0.5" />
              <p className="text-xs sm:text-sm font-medium leading-snug">
                {activeList.length > 0
                  ? `Shift paused · ${activeList.length} stop${activeList.length === 1 ? '' : 's'} queued. Tap Start Shift to go available.`
                  : 'New route update: Koramangala & Whitefield drops ready.'}
              </p>
            </div>
            <button
              type="button"
              disabled={startingShift}
              onClick={() => void handleStartShiftClick()}
              className="shrink-0 min-h-[36px] px-3.5 py-1.5 rounded-lg bg-white text-tangerine text-xs font-bold cursor-pointer hover:opacity-95 transition-opacity duration-[120ms] ease-out"
            >
              Start
            </button>
          </section>
        )}

        {/* Toolbar: Horizontal Tabs & New Order */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-light-surface-container-high/70 rounded-xl overflow-x-auto">
            {(
              [
                { id: 'active', label: `Assigned (${activeList.length})` },
                { id: 'rto', label: `RTO / Failed (${rtoList.length})` },
                { id: 'completed', label: `Delivered (${completedList.length})` },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setFilter(t.id)}
                className={`min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors duration-[120ms] ease-out whitespace-nowrap shrink-0 cursor-pointer ${
                  filter === t.id
                    ? 'bg-light-surface-container-lowest text-light-on-surface shadow-xs'
                    : 'text-light-on-surface-variant hover:text-light-on-surface'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-light-primary hover:opacity-95 text-light-on-primary shadow-sm text-xs font-semibold flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer transition-all duration-[120ms] ease-out"
          >
            <PackagePlus className="w-4 h-4" />
            <span>New Order</span>
          </button>
        </div>

        {/* Empty State or Compact Order Cards */}
        {visibleOrders.length === 0 ? (
          <section
            aria-label="Deliveries empty state"
            className="bg-light-surface-container-lowest border border-light-outline-variant rounded-2xl p-8 flex flex-col items-center justify-center text-center gap-2.5 min-h-[220px]"
          >
            <div className="w-11 h-11 rounded-full bg-light-surface-container flex items-center justify-center text-light-outline">
              <Package className="w-5 h-5" />
            </div>
            <h2 className="font-title text-base font-semibold text-light-on-surface">
              {!shiftActive && filter === 'active'
                ? 'No deliveries yet.'
                : 'No orders in this list.'}
            </h2>
            <p className="text-xs text-light-on-surface-variant max-w-[260px] text-pretty">
              {!shiftActive
                ? 'Tap Start Shift in the header to receive your assigned Whitefield & Koramangala manifest.'
                : 'Tap New Order to add a dispatch or check Delivered logs.'}
            </p>
          </section>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {visibleOrders.map((order) => {
              const isActive = order.id === activeOrderId;
              const targetLat =
                order.status === DeliveryStatus.PENDING ||
                order.status === DeliveryStatus.RTO_IN_TRANSIT
                  ? (order.hubLat ?? 12.9718)
                  : (order.lat ?? 12.9502);
              const targetLng =
                order.status === DeliveryStatus.PENDING ||
                order.status === DeliveryStatus.RTO_IN_TRANSIT
                  ? (order.hubLng ?? 77.6412)
                  : (order.lng ?? 77.6426);
              const distM = haversineDistanceM(
                { lat: riderLat, lng: riderLng },
                { lat: targetLat, lng: targetLng }
              );
              const isHubPhase =
                order.status === DeliveryStatus.PENDING ||
                order.status === DeliveryStatus.ASSIGNED ||
                order.status === DeliveryStatus.RTO_IN_TRANSIT;

              return (
                <article
                  key={order.id}
                  className={`bg-light-surface-container-lowest rounded-2xl p-3.5 flex flex-col justify-between gap-2.5 border shadow-2xs transition-colors duration-[120ms] ease-out ${
                    isActive
                      ? 'border-light-primary ring-1 ring-light-primary/25'
                      : 'border-light-outline-variant'
                  }`}
                >
                  <header className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-mono text-xs font-bold text-light-on-surface tabular-nums shrink-0">
                          #{order.id}
                        </span>
                        <h3 className="font-title text-sm font-semibold text-light-on-surface truncate">
                          {order.customerName}
                        </h3>
                      </div>
                      <span className="font-mono text-xs font-bold text-tangerine tabular-nums shrink-0">
                        {formatCurrencyInr(order.payoutInr ?? 130)}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 text-xs text-light-on-surface-variant min-w-0">
                      <span className="w-2 h-2 rounded-full bg-danger shrink-0" />
                      <p title={order.deliveryAddress} className="truncate">
                        {order.deliveryAddress}
                      </p>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="px-2 py-0.5 rounded-full bg-light-surface-container font-mono text-light-on-surface-variant tabular-nums">
                        {formatDistance(distM)}
                      </span>
                      {![DeliveryStatus.DELIVERED, DeliveryStatus.CANCELLED, DeliveryStatus.RTO_COMPLETE].includes(order.status) && (
                        <button
                          type="button"
                          onClick={() => openExternalNavigation({
                            fromLat: riderLat,
                            fromLng: riderLng,
                            toLat: isHubPhase ? order.hubLat : order.lat,
                            toLng: isHubPhase ? order.hubLng : order.lng,
                            destinationAddress: isHubPhase ? order.hubAddress : order.deliveryAddress,
                          })}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500 text-white font-semibold text-[11px] hover:bg-emerald-600 active:scale-95 transition-all duration-[120ms] ease-out cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <Navigation className="w-3 h-3" />
                          <span>Navigate</span>
                        </button>
                      )}
                    </div>
                  </header>

                  <footer className="flex items-center justify-between gap-2 pt-2 border-t border-light-outline-variant">
                    <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                      {order.isCOD ? (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-slate-700 text-white text-[11px] font-semibold tabular-nums">
                          Cash {formatCurrencyInr(order.codAmount ?? 0)}
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-success-container text-on-success-container text-[11px] font-semibold">
                          Prepaid
                        </span>
                      )}
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold ${getChipStyles(
                          order.status
                        )}`}
                      >
                        {getDeliveryStatusLabel(order.status)}
                      </span>
                    </div>

                    {![DeliveryStatus.DELIVERED, DeliveryStatus.CANCELLED, DeliveryStatus.UNDELIVERED, DeliveryStatus.RTO_IN_TRANSIT, DeliveryStatus.RTO_COMPLETE].includes(order.status) && (
                      <button
                        type="button"
                        onClick={() => onSelectOrder(order.id)}
                        className="shrink-0 min-h-[34px] inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-light-primary text-light-on-primary shadow-xs hover:opacity-95 text-xs font-semibold transition-opacity duration-[120ms] ease-out cursor-pointer"
                      >
                        <span>{isActive ? 'Resume' : 'Start'}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </footer>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Create DeliveryOrder Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-[18px] font-semibold text-light-on-surface">
                Dispatch New Order
              </h2>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="min-w-[40px] min-h-[40px] rounded-lg hover:bg-light-surface-container flex items-center justify-center text-light-on-surface-variant cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateOrder} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-light-on-surface-variant">
                    Customer Name
                  </label>
                  <input
                    type="text"
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-light-outline-variant bg-white text-sm text-light-on-surface"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-light-on-surface-variant">
                    Customer Phone
                  </label>
                  <input
                    type="tel"
                    required
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-light-outline-variant bg-white font-mono text-sm text-light-on-surface"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-light-on-surface-variant">
                  Item Description
                </label>
                <input
                  type="text"
                  required
                  value={itemName}
                  onChange={(e) => setItemName(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-light-outline-variant bg-white text-sm text-light-on-surface"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <label className="flex items-center gap-2 min-h-[42px] px-3 rounded-lg border border-light-outline-variant text-xs font-semibold text-light-on-surface cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isCOD}
                    onChange={(e) => setIsCOD(e.target.checked)}
                    className="rounded border-light-outline-variant"
                  />
                  <span>Cash on Delivery</span>
                </label>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-light-on-surface-variant">
                    COD Amount (INR)
                  </label>
                  <input
                    type="number"
                    disabled={!isCOD}
                    value={codAmount}
                    onChange={(e) => setCodAmount(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-light-outline-variant bg-white font-mono text-sm text-light-on-surface disabled:opacity-40"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-light-on-surface-variant">
                    Rider Payout (INR)
                  </label>
                  <input
                    type="number"
                    value={payoutInr}
                    onChange={(e) => setPayoutInr(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-light-outline-variant bg-white font-mono text-sm text-light-on-surface"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-light-on-surface-variant">
                  Delivery Address Search
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={addressQuery}
                    onChange={(e) => setAddressQuery(e.target.value)}
                    className="flex-1 min-h-[42px] px-3 py-2 rounded-lg border border-light-outline-variant bg-white text-sm text-light-on-surface"
                  />
                  <button
                    type="button"
                    onClick={() => void searchAddress()}
                    className="min-h-[42px] px-3.5 rounded-lg bg-light-surface-container hover:bg-light-surface-container-high text-xs font-semibold text-light-on-surface flex items-center gap-1.5 cursor-pointer"
                  >
                    <Search className="w-3.5 h-3.5" />
                    Find
                  </button>
                </div>
                {searchResults.length > 0 && (
                  <div className="border border-light-outline-variant rounded-lg divide-y divide-light-outline-variant max-h-32 overflow-y-auto">
                    {searchResults.map((r, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => {
                          setSelectedDest({
                            label: r.shortLabel,
                            address: r.displayName,
                            lat: r.lat,
                            lng: r.lng,
                          });
                          setAddressQuery(r.shortLabel);
                          setSearchResults([]);
                        }}
                        className="w-full text-left px-3 py-2 text-xs hover:bg-light-surface-container-low text-light-on-surface flex items-center gap-2 cursor-pointer"
                      >
                        <MapPin className="w-3.5 h-3.5 text-success shrink-0" />
                        <span className="truncate">{r.displayName}</span>
                      </button>
                    ))}
                  </div>
                )}
                <p className="text-[11px] text-light-outline font-mono">
                  Selected: {selectedDest.label} ({selectedDest.lat.toFixed(4)},{' '}
                  {selectedDest.lng.toFixed(4)})
                </p>
              </div>

              {formError && (
                <div className="p-3 rounded-lg bg-danger-container border border-danger/30 text-xs text-on-danger-container">
                  {formError}
                </div>
              )}

              <button
                type="submit"
                disabled={creating}
                className="w-full min-h-[46px] rounded-lg bg-light-primary hover:opacity-95 text-light-on-primary shadow-sm text-sm font-semibold transition-opacity duration-[120ms] ease-out cursor-pointer"
              >
                {creating ? 'Creating Order...' : 'Dispatch to Rider Queue'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
