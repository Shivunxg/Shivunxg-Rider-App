import { motion } from 'motion/react';
import React from 'react';
import type { DeliveryOrder, Rider } from '../types';

interface Props {
  rider: Rider;
  orders: DeliveryOrder[];
  onShiftAction: (action: 'check_in' | 'check_out') => void;
  onOpenReconciliation: () => void;
}

export function ShiftHeartbeatView({ rider, orders, onShiftAction, onOpenReconciliation }: Props) {
  const today = new Date().toISOString().slice(0, 10);
  const delivered = orders.filter((o) => o.status === 'DELIVERED' && (o.deliveredAt?.startsWith(today) ?? false)).length;
  const checkIn = rider.currentCheckIn;

  return (
    <div className="p-4 flex flex-col gap-4 max-w-lg mx-auto">
      <motion.div
        className="rounded-2xl bg-white border p-4 flex flex-col gap-3"
        animate={{
          borderColor: rider.isOnline ? 'rgb(34 197 94 / 0.4)' : 'rgb(203 213 225)',
          boxShadow: rider.isOnline
            ? '0 0 0 2px rgb(34 197 94 / 0.08)'
            : '0 0 0 0px transparent',
        }}
        transition={{ duration: 0.4, ease: 'easeOut' }}
      >
        <h2 className="font-headline text-lg font-bold text-light-on-surface">Shift Status</h2>
        <div className="flex items-center gap-3">
          <motion.div
            className={`w-3 h-3 rounded-full ${rider.isOnline ? 'bg-success' : 'bg-light-outline'}`}
            animate={{
              scale: rider.isOnline ? [1, 1.5, 1] : 1,
              opacity: 1,
            }}
            transition={{ type: 'spring', stiffness: 500, damping: 20 }}
          />
          <motion.span
            key={rider.isOnline ? 'on' : 'off'}
            className="text-sm font-semibold text-light-on-surface"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2 }}
          >
            {rider.isOnline ? 'On Shift' : 'Off Shift'}
          </motion.span>
        </div>
        {checkIn && (
          <p className="text-xs text-light-on-surface-variant">
            Started: {new Date(checkIn.startTime).toLocaleTimeString()} · Last seen: {checkIn.lastSeen ? new Date(checkIn.lastSeen).toLocaleTimeString() : '—'}
          </p>
        )}
        <div className="grid grid-cols-2 gap-3 mt-1">
          <motion.div
            className="bg-light-surface-container rounded-xl p-3 text-center"
            animate={{ scale: delivered > 0 ? [1, 1.04, 1] : 1 }}
            transition={{ type: 'spring', stiffness: 400, damping: 20 }}
          >
            <p className="text-2xl font-bold text-tangerine">{delivered}</p>
            <p className="text-xs text-light-on-surface-variant mt-0.5">Delivered Today</p>
          </motion.div>
          <div className="bg-light-surface-container rounded-xl p-3 text-center">
            <p className="text-2xl font-bold text-light-primary">{orders.length}</p>
            <p className="text-xs text-light-on-surface-variant mt-0.5">Total Orders</p>
          </div>
        </div>
      </motion.div>

      <div className="flex flex-col gap-2">
        {!rider.isOnline ? (
          <motion.button
            onClick={() => onShiftAction('check_in')}
            className="w-full py-3 rounded-xl bg-light-primary text-white font-semibold"
            whileTap={{ scale: 0.97 }}
          >
            Start Shift
          </motion.button>
        ) : (
          <>
            <motion.button
              onClick={onOpenReconciliation}
              className="w-full py-3 rounded-xl bg-tangerine text-white font-semibold"
              whileTap={{ scale: 0.97 }}
            >
              End Shift &amp; Reconcile
            </motion.button>
            <button onClick={() => onShiftAction('check_out')}
              className="w-full py-3 rounded-xl bg-white border border-light-outline-variant text-light-on-surface font-semibold">
              Clock Out
            </button>
          </>
        )}
      </div>

      <div className="rounded-2xl bg-white border border-light-outline-variant overflow-hidden">
        <div className="px-4 py-3 border-b border-light-outline-variant">
          <h3 className="text-sm font-semibold text-light-on-surface">Today's Orders</h3>
        </div>
        {orders.length === 0 ? (
          <p className="p-4 text-sm text-light-on-surface-variant text-center">No orders today</p>
        ) : (
          <ul className="divide-y divide-light-outline-variant">
            {orders.slice(0, 10).map((o, i) => (
              <motion.li
                key={o.id}
                className="px-4 py-3 flex items-center justify-between gap-2"
                initial={{ opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: i * 0.03, duration: 0.18 }}
              >
                <span className="text-sm text-light-on-surface truncate">{o.customerName}</span>
                <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                  o.status === 'DELIVERED' ? 'bg-success/10 text-success' :
                  o.status === 'UNDELIVERED' ? 'bg-danger/10 text-danger' :
                  'bg-amber-hero/20 text-navy'
                }`}>{o.status}</span>
              </motion.li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
