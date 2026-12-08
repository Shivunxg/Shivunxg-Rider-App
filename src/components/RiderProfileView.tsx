import React from 'react';
import type { Rider, SosAlert } from '../types';

interface Props {
  rider: Rider;
  sosAlerts: SosAlert[];
  activeSosAlert: SosAlert | null;
  dispatcherName: string;
  dispatcherPhone: string;
  onBack: () => void;
  onOpenReconciliation: () => void;
  onOpenLiveTracker: () => void;
  onOpenSos: () => void;
  onResolveSos: (id: string) => void;
  onSignOut: () => void;
}

export function RiderProfileView({
  rider, sosAlerts, activeSosAlert, dispatcherName, dispatcherPhone,
  onBack, onOpenSos, onResolveSos, onSignOut,
}: Props) {
  const initials = rider.name.split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase();

  return (
    <div className="p-4 flex flex-col gap-4 max-w-lg mx-auto">
      <div className="flex items-center gap-3">
        <button onClick={onBack} className="text-sm text-light-on-surface-variant hover:text-light-on-surface">← Back</button>
        <h2 className="font-headline text-lg font-bold text-light-on-surface">My Profile</h2>
      </div>

      <div className="rounded-2xl bg-white border border-light-outline-variant p-4 flex items-center gap-4">
        <div className="w-14 h-14 rounded-full bg-amber-hero text-on-amber-hero flex items-center justify-center font-headline text-xl font-bold">
          {initials}
        </div>
        <div>
          <p className="font-headline text-base font-bold text-light-on-surface">{rider.name}</p>
          <p className="text-sm text-light-on-surface-variant">{rider.phone}</p>
          <p className="text-xs text-tangerine font-semibold mt-0.5">{rider.hubName || rider.clientName} · {rider.city}</p>
        </div>
      </div>

      <div className="rounded-2xl bg-white border border-light-outline-variant p-4 flex flex-col gap-2">
        <h3 className="text-sm font-semibold text-light-on-surface">Dispatcher</h3>
        <p className="text-sm text-light-on-surface-variant">{dispatcherName || 'Sendit Hub'}</p>
        {dispatcherPhone && (
          <a href={`tel:${dispatcherPhone}`}
            className="text-sm font-semibold text-light-primary hover:underline">
            📞 {dispatcherPhone}
          </a>
        )}
      </div>

      {activeSosAlert && (
        <div className="rounded-2xl bg-warning-container border border-warning/30 p-4 flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-bold text-on-warning-container">Active SOS Alert</p>
            <p className="text-xs text-on-warning-container/70">{activeSosAlert.category}</p>
          </div>
          <button onClick={() => onResolveSos(activeSosAlert.id)}
            className="px-3 py-1.5 rounded-lg bg-warning text-white text-xs font-semibold">
            Resolve
          </button>
        </div>
      )}

      {sosAlerts.length > 0 && !activeSosAlert && (
        <div className="rounded-2xl bg-white border border-light-outline-variant p-4">
          <h3 className="text-sm font-semibold text-light-on-surface mb-2">Recent SOS Alerts</h3>
          <ul className="flex flex-col gap-2">
            {sosAlerts.slice(0, 5).map((a) => (
              <li key={a.id} className="flex items-center justify-between text-xs">
                <span className="text-light-on-surface-variant">{a.category}</span>
                <span className={a.resolved ? 'text-success' : 'text-warning'}>{a.resolved ? 'Resolved' : 'Active'}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-col gap-2 mt-2">
        <button onClick={onOpenSos}
          className="w-full py-3 rounded-xl bg-danger text-white font-semibold">
          🆘 Trigger SOS
        </button>
        <button onClick={onSignOut}
          className="w-full py-3 rounded-xl bg-white border border-light-outline-variant text-light-on-surface font-semibold">
          Sign Out
        </button>
      </div>
    </div>
  );
}
