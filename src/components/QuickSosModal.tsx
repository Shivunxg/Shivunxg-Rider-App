import React, { useState } from 'react';
import type { DeliveryOrder, Rider, RiderLocationTelemetry, SosAlert, SosCategory } from '../types';

interface Props {
  open: boolean;
  rider: Rider;
  telemetry: RiderLocationTelemetry;
  activeOrder: DeliveryOrder | null;
  dispatcherName: string;
  dispatcherPhone: string;
  activeAlert: SosAlert | null;
  submitting: boolean;
  error: string | null;
  onClose: () => void;
  onTriggerSos: (category: SosCategory, orderId?: string) => void;
  onResolveSos: (id: string) => void;
}

const SOS_CATEGORIES: { value: SosCategory; label: string; icon: string }[] = [
  { value: 'ACCIDENT', label: 'Accident', icon: '🚑' },
  { value: 'THEFT', label: 'Theft / Robbery', icon: '🚨' },
  { value: 'BREAKDOWN', label: 'Vehicle Breakdown', icon: '🔧' },
  { value: 'MEDICAL', label: 'Medical Emergency', icon: '❤️' },
  { value: 'HARASSMENT', label: 'Harassment', icon: '🛑' },
  { value: 'OTHER', label: 'Other', icon: '⚠️' },
];

export function QuickSosModal({
  open, rider, activeOrder, activeAlert,
  submitting, error, onClose, onTriggerSos, onResolveSos,
}: Props) {
  const [selected, setSelected] = useState<SosCategory | null>(null);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div
        className="w-full max-w-sm bg-white rounded-2xl shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-danger px-4 py-3 flex items-center justify-between">
          <span className="font-headline text-base font-bold text-white">🆘 Emergency SOS</span>
          <button onClick={onClose} className="text-white/80 hover:text-white text-xl leading-none">×</button>
        </div>

        {activeAlert ? (
          <div className="p-4 flex flex-col gap-3">
            <p className="text-sm font-semibold text-light-on-surface">Active alert: {activeAlert.category}</p>
            <p className="text-xs text-light-on-surface-variant">Help is on the way. Stay calm and stay put.</p>
            <button
              onClick={() => { onResolveSos(activeAlert.id); onClose(); }}
              className="w-full py-3 rounded-xl bg-success text-white font-semibold"
            >
              I'm Safe — Resolve Alert
            </button>
          </div>
        ) : (
          <div className="p-4 flex flex-col gap-3">
            {error && <p className="text-sm text-danger">{error}</p>}
            <p className="text-xs text-light-on-surface-variant">Select the type of emergency:</p>
            <div className="grid grid-cols-2 gap-2">
              {SOS_CATEGORIES.map((c) => (
                <button
                  key={c.value}
                  onClick={() => setSelected(c.value)}
                  className={`p-3 rounded-xl border text-left transition-colors ${
                    selected === c.value
                      ? 'border-danger bg-danger/10 text-danger'
                      : 'border-light-outline-variant text-light-on-surface hover:bg-light-surface-container'
                  }`}
                >
                  <span className="text-lg block">{c.icon}</span>
                  <span className="text-xs font-semibold mt-1 block">{c.label}</span>
                </button>
              ))}
            </div>
            <button
              disabled={!selected || submitting}
              onClick={() => selected && onTriggerSos(selected, activeOrder?.id)}
              className="w-full py-3 rounded-xl bg-danger text-white font-semibold disabled:opacity-50 mt-1"
            >
              {submitting ? 'Sending alert…' : 'Send SOS Alert'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
