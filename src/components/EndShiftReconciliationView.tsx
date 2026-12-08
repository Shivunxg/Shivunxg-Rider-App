import React, { useEffect, useRef, useState } from 'react';

function CountUp({ to, duration = 700 }: { to: number; duration?: number }) {
  const [val, setVal] = useState(0);
  const rafRef = useRef<number | null>(null);
  useEffect(() => {
    if (to === 0) { setVal(0); return; }
    const start = performance.now();
    const tick = (now: number) => {
      const p = Math.min((now - start) / duration, 1);
      const eased = 1 - Math.pow(1 - p, 3);
      setVal(Math.round(eased * to));
      if (p < 1) { rafRef.current = requestAnimationFrame(tick); }
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => { if (rafRef.current) cancelAnimationFrame(rafRef.current); };
  }, [to, duration]);
  return <>{val}</>;
}
import type { DeliveryOrder, Rider } from '../types';

interface Props {
  rider: Rider;
  orders: DeliveryOrder[];
  authToken: string;
  onBack: () => void;
  onConfirmEndShift: () => void;
}

export function EndShiftReconciliationView({ rider, orders, authToken, onBack, onConfirmEndShift }: Props) {
  const today = new Date().toISOString().slice(0, 10);
  const todayOrders = orders.filter(o => o.scheduledDate === today);

  const delivered = todayOrders.filter((o) => o.status === 'DELIVERED');
  const undelivered = todayOrders.filter((o) => o.status === 'UNDELIVERED');

  const cashOrders = delivered.filter((o) => o.isCOD && o.paymentCollected && o.paymentMethod !== 'qr_scan');
  const upiOrders  = delivered.filter((o) => o.isCOD && o.paymentCollected && o.paymentMethod === 'qr_scan');
  const codPending = delivered.filter((o) => o.isCOD && !o.paymentCollected);

  const cashTotal  = cashOrders.reduce((s, o) => s + (Number(o.codAmount) || 0), 0);
  const upiTotal   = upiOrders.reduce((s, o) => s + (Number(o.codAmount) || 0), 0);
  const pendingAmt = codPending.reduce((s, o) => s + (Number(o.codAmount) || 0), 0);

  const unsubmittedCash = cashOrders.filter((o) => !o.codReconciled);
  const unsubmittedAmt  = unsubmittedCash.reduce((s, o) => s + (Number(o.codAmount) || 0), 0);
  const alreadySubmitted = cashTotal > 0 && unsubmittedCash.length === 0;

  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted]   = useState(alreadySubmitted);
  const [submitError, setSubmitError] = useState('');

  const handleSubmitCash = async () => {
    if (unsubmittedCash.length === 0) return;
    setSubmitting(true);
    setSubmitError('');
    try {
      const results = await Promise.all(
        unsubmittedCash.map((o) =>
          fetch(`/api/orders/${encodeURIComponent(o.id)}/submit-cod`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${authToken}` },
          })
        )
      );
      const failed = results.filter((r) => !r.ok);
      if (failed.length > 0) {
        setSubmitError(`${failed.length} order(s) failed to submit. Please try again.`);
      } else {
        setSubmitted(true);
      }
    } catch {
      setSubmitError('Network error. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="p-4 flex flex-col gap-4 max-w-lg mx-auto">
      <div className="flex items-center gap-3">
        <button onClick={onBack} className="text-sm text-light-on-surface-variant hover:text-light-on-surface">← Back</button>
        <h2 className="font-headline text-lg font-bold text-light-on-surface">End Shift Summary</h2>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="bg-success/10 rounded-xl p-3 text-center">
          <p className="text-2xl font-bold text-success"><CountUp to={delivered.length} /></p>
          <p className="text-xs text-success/80 mt-0.5">Delivered</p>
        </div>
        <div className="bg-danger/10 rounded-xl p-3 text-center">
          <p className="text-2xl font-bold text-danger"><CountUp to={undelivered.length} /></p>
          <p className="text-xs text-danger/80 mt-0.5">Undelivered</p>
        </div>
        <div className="bg-tangerine/10 rounded-xl p-3 text-center">
          <p className="text-2xl font-bold text-tangerine">₹<CountUp to={cashTotal} duration={900} /></p>
          <p className="text-xs text-tangerine/80 mt-0.5">Cash to Submit</p>
        </div>
        <div className="bg-blue-50 rounded-xl p-3 text-center">
          <p className="text-2xl font-bold text-blue-600">₹<CountUp to={upiTotal} duration={900} /></p>
          <p className="text-xs text-blue-500 mt-0.5">UPI Collected</p>
        </div>
      </div>

      {/* Cash submission block */}
      {cashOrders.length > 0 && (
        <div className={`rounded-xl p-4 border ${submitted ? 'bg-success/10 border-success/30' : 'bg-tangerine/5 border-tangerine/30'}`}>
          {submitted ? (
            <div className="flex items-center gap-2">
              <span className="text-success text-lg">✓</span>
              <div>
                <p className="text-sm font-semibold text-success">Cash submitted to hub</p>
                <p className="text-xs text-success/70 mt-0.5">₹{cashTotal} from {cashOrders.length} order{cashOrders.length !== 1 ? 's' : ''} — hub manager will confirm receipt</p>
              </div>
            </div>
          ) : (
            <>
              <p className="text-sm font-semibold text-light-on-surface mb-1">Submit cash to hub</p>
              <p className="text-xs text-light-on-surface-variant mb-3">
                You collected <strong>₹{unsubmittedAmt}</strong> in cash across {unsubmittedCash.length} order{unsubmittedCash.length !== 1 ? 's' : ''}. Hand over the cash to your hub manager and tap below.
              </p>
              {submitError && (
                <p className="text-xs text-danger mb-2">{submitError}</p>
              )}
              <button
                onClick={handleSubmitCash}
                disabled={submitting}
                className="w-full py-2.5 rounded-lg bg-tangerine text-white font-semibold text-sm disabled:opacity-50"
              >
                {submitting ? 'Submitting…' : `Submit ₹${unsubmittedAmt} to Hub`}
              </button>
            </>
          )}
        </div>
      )}

      {pendingAmt > 0 && (
        <div className="p-3 rounded-xl bg-warning-container border border-warning/30 text-sm text-on-warning-container">
          ⚠️ ₹{pendingAmt} COD not yet collected from customer. Mark orders complete before clocking out.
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
