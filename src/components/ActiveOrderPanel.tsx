import React from 'react';
import type { Client, DeliveryOrder, RouteData, SosAlert } from '../types';

interface Props {
  order: DeliveryOrder | null;
  orderIndex: number;
  totalActiveOrders: number;
  riderLat: number | null;
  riderLng: number | null;
  client: Client | null;
  route: RouteData | null;
  connectedTrackers: number;
  submitting: boolean;
  errorBanner: string | null;
  hasNextPendingOrder: boolean;
  activeSosAlert: SosAlert | null;
  onTransitionStatus: (orderId: string, status: string, opts?: Record<string, unknown>) => void;
  onSelectNextOrder: () => void;
  onOpenOrders: () => void;
  onOpenSos: () => void;
}

export function ActiveOrderPanel({ order, submitting, errorBanner, onTransitionStatus, onOpenOrders, onOpenSos, activeSosAlert }: Props) {
  if (!order) {
    return (
      <div className="h-full flex flex-col items-center justify-center gap-4 p-6 text-center">
        <div className="text-4xl">📦</div>
        <p className="font-semibold text-light-on-surface">No active order</p>
        <button onClick={onOpenOrders} className="px-4 py-2 rounded-xl bg-light-primary text-white text-sm font-semibold">
          View All Orders
        </button>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col gap-4 p-4 overflow-y-auto">
      {errorBanner && (
        <div className="p-3 rounded-lg bg-danger-container text-on-danger-container text-sm">{errorBanner}</div>
      )}
      {activeSosAlert && (
        <div className="p-3 rounded-lg bg-warning-container text-on-warning-container text-sm font-semibold flex items-center justify-between">
          <span>⚠️ Active SOS alert</span>
          <button onClick={onOpenSos} className="underline text-xs">View</button>
        </div>
      )}
      <div className="rounded-2xl bg-white border border-light-outline-variant p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-tangerine uppercase tracking-wide">Order #{order.id.slice(-6)}</span>
          <span className="px-2 py-0.5 rounded-full bg-amber-hero/20 text-navy text-xs font-bold">{order.status}</span>
        </div>
        <p className="font-semibold text-light-on-surface">{order.customer_name}</p>
        <p className="text-sm text-light-on-surface-variant">{order.delivery_address}</p>
        {order.is_cod && (
          <p className="text-sm font-semibold text-tangerine">COD: ₹{order.cod_amount}</p>
        )}
      </div>

      <div className="flex flex-col gap-2 mt-auto">
        {order.status === 'ASSIGNED' && (
          <button
            disabled={submitting}
            onClick={() => onTransitionStatus(order.id, 'PICKED_UP')}
            className="w-full py-3 rounded-xl bg-light-primary text-white font-semibold disabled:opacity-50"
          >
            {submitting ? 'Updating…' : 'Mark Picked Up'}
          </button>
        )}
        {order.status === 'PICKED_UP' && (
          <>
            <button
              disabled={submitting}
              onClick={() => onTransitionStatus(order.id, 'DELIVERED')}
              className="w-full py-3 rounded-xl bg-success text-white font-semibold disabled:opacity-50"
            >
              {submitting ? 'Updating…' : 'Mark Delivered'}
            </button>
            <button
              disabled={submitting}
              onClick={() => onTransitionStatus(order.id, 'UNDELIVERED')}
              className="w-full py-3 rounded-xl bg-white border border-danger text-danger font-semibold disabled:opacity-50"
            >
              Undelivered
            </button>
          </>
        )}
      </div>
    </div>
  );
}
