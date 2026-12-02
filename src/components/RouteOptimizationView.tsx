import React from 'react';
import type { DeliveryOrder, Rider, RiderLocationTelemetry, RouteData } from '../types';
import { RiderMap } from './RiderMap';

interface Props {
  rider: Rider;
  telemetry: RiderLocationTelemetry;
  orders: DeliveryOrder[];
  activeOrder: DeliveryOrder | null;
  route: RouteData | null;
  routeLoading: boolean;
  darkMap: boolean;
  gpsActive: boolean;
  gpsError: string | null;
  clickToMove: boolean;
  onToggleDarkMap: () => void;
  onToggleGps: () => void;
  onRecalculateRoute: () => void;
  onToggleClickToMove: () => void;
  onRelocateRider: (lat: number, lng: number) => void;
  onStepAlongRoute: () => void;
  onSelectOrder: (id: string) => void;
  onOpenLiveTracker: () => void;
}

export function RouteOptimizationView({
  rider, telemetry, activeOrder, route, routeLoading, darkMap,
  gpsActive, gpsError, clickToMove,
  onToggleDarkMap, onToggleGps, onRecalculateRoute,
  onToggleClickToMove, onRelocateRider, onStepAlongRoute,
}: Props) {
  return (
    <div className="flex flex-col h-full gap-0">
      <div className="flex items-center gap-2 px-4 py-2 bg-white border-b border-light-outline-variant">
        <button onClick={onToggleGps}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${gpsActive ? 'bg-success text-white' : 'bg-light-surface-container text-light-on-surface'}`}>
          {gpsActive ? 'GPS On' : 'GPS Off'}
        </button>
        <button onClick={onRecalculateRoute}
          className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-light-surface-container text-light-on-surface">
          Recalculate
        </button>
        <button onClick={onToggleClickToMove}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${clickToMove ? 'bg-tangerine text-white' : 'bg-light-surface-container text-light-on-surface'}`}>
          Click to Move
        </button>
        <button onClick={onStepAlongRoute}
          className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-light-primary text-white ml-auto">
          Step Route
        </button>
        <button onClick={onToggleDarkMap}
          className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-light-surface-container text-light-on-surface">
          {darkMap ? '☀️' : '🌙'}
        </button>
      </div>
      {gpsError && (
        <div className="px-4 py-2 bg-warning-container text-on-warning-container text-xs">{gpsError}</div>
      )}
      {routeLoading && (
        <div className="px-4 py-1 bg-amber-hero/10 text-navy text-xs text-center">Calculating route…</div>
      )}
      <div className="flex-1 min-h-0">
        <RiderMap
          rider={rider}
          telemetry={telemetry}
          activeOrder={activeOrder}
          route={route}
          darkMap={darkMap}
          clickToMove={clickToMove}
          onRelocateRider={onRelocateRider}
        />
      </div>
    </div>
  );
}
