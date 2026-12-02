import React from 'react';
import type { DeliveryOrder, Rider } from '../types';

interface Props {
  rider: Rider;
  orders: DeliveryOrder[];
  onBack: () => void;
  onConfirmEndShift: () => void;
}

export function EndShiftReconciliationView({ rider, orders, onBack, onConfirmEndShift }: Props) {
  const delivered = orders.filter((o) => o.status === 'DELIVERED');
  const undelivered = orders.filter((o) => o.status === 'UNDELIVERED');
  const codCollected = delivered
    .filter((o) => o.is_cod && o.payment_collected)
    .reduce((sum, o) => sum + (Number(o.cod_amount) || 0), 0);
  const codPending = delivered
    .filter((o) => o.is_cod && !o.payment_collected)
    .reduce((sum, o) => sum + (Number(o.cod_amount) || 0), 0);

  return (
    <div className="p-4 flex flex-col gap-4 max-w-lg mx-auto">
      <div className="flex items-center gap-3">
        <button onClick={onBack} className="text-sm text-light-on-surface-variant hover:text-light-on-surface">← Back</button>
        <h2 className="font-headline text-lg font-bold text-light-on-surface">End Shift Summary</h2>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="bg-success/10 rounded-xl p-3 text-center">
          <p className="text-2xl font-bold text-success">{delivered.length}</p>
          <p className="text-xs text-success/80 mt-0.5">Delivered</p>
        </div>
        <div className="bg-danger/10 rounded-xl p-3 text-center">
          <p className="text-2xl font-bold text-danger">{undelivered.length}</p>
          <p className="text-xs text-danger/80 mt-0.5">Undelivered</p>
        </div>
        <div className="bg-tangerine/10 rounded-xl p-3 text-center">
          <p className="text-2xl font-bold text-tangerine">₹{codCollected}</p>
          <p className="text-xs text-tangerine/80 mt-0.5">COD Collected</p>
        </div>
        <div className="bg-warning-container rounded-xl p-3 text-center">
          <p className="text-2xl font-bold text-warning">₹{codPending}</p>
          <p className="text-xs text-on-warning-container mt-0.5">COD Pending</p>
        </div>
      </div>

      {codPending > 0 && (
        <div className="p-3 rounded-xl bg-warning-container border border-warning/30 text-sm text-on-warning-container">
          ⚠️ You have ₹{codPending} in unconfirmed COD. Please reconcile before clocking out.
        </div>
      )}

      <button
        onClick={onConfirmEndShift}
        className="w-full py-3 rounded-xl bg-light-primary text-white font-semibold mt-2"
      >
        {rider.isOnline ? 'Clock Out & End Shift' : 'Confirm End Shift'}
      </button>
    </div>
  );
}
