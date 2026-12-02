import React, { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Navigation,
  Radio,
} from 'lucide-react';
import {
  DeliveryStatus,
  type DeliveryOrder,
  type Rider,
  type RiderLocationTelemetry,
  type RouteData,
} from '../types';
import { formatLastSeenAgo, isRiderTrulyOnline } from '../services/presence';
import {
  buildGoogleMapsDirectionsUrl,
  formatCurrencyInr,
  formatDistance,
  formatDuration,
  getCompassLabel,
  getDeliveryStatusLabel,
  haversineDistanceM,
  isHubTargetPhase,
  isTerminalDeliveryStatus,
} from '../utils/geo';
import { RiderMap } from './RiderMap';

interface LiveTrackerViewProps {
  rider: Rider;
  telemetry: RiderLocationTelemetry;
  order: DeliveryOrder | null;
  route: RouteData | null;
  wsConnected: boolean;
  connectedTrackers: number;
  darkMap: boolean;
  onToggleDarkMap: () => void;
  isStandalonePublicView?: boolean;
}

const FIVE_STEP_MILESTONES: { step: number; label: string }[] = [
  { step: 1, label: '1. Order received at origin hub' },
  { step: 2, label: '2. Parcel scanned & picked up' },
  { step: 3, label: '3. Rider en route to customer' },
  { step: 4, label: '4. Handover verification & COD' },
  { step: 5, label: '5. Delivered & settled' },
];

function milestoneRank(status: DeliveryStatus): number {
  switch (status) {
    case DeliveryStatus.PENDING:
      return 1;
    case DeliveryStatus.PICKED_UP:
      return 2;
    case DeliveryStatus.IN_TRANSIT:
      return 3;
    case DeliveryStatus.DELIVERED:
      return 5;
    case DeliveryStatus.UNDELIVERED:
    case DeliveryStatus.RTO_IN_TRANSIT:
      return 4;
    case DeliveryStatus.RTO_COMPLETE:
      return 5;
    case DeliveryStatus.CANCELLED:
      return 1;
  }
}

export const LiveTrackerView: React.FC<LiveTrackerViewProps> = ({
  rider,
  telemetry,
  order,
  route,
  wsConnected,
  connectedTrackers,
  darkMap,
  onToggleDarkMap,
  isStandalonePublicView = false,
}) => {
  const [copied, setCopied] = useState(false);

  const shareUrl = `${window.location.origin}/?track=${encodeURIComponent(
    rider.id
  )}`;

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore if clipboard unavailable
    }
  };

  const hubPhase = order ? isHubTargetPhase(order.status) : false;
  const targetLat = order
    ? hubPhase
      ? (order.hubLat ?? 12.9718)
      : (order.lat ?? 12.9502)
    : telemetry.lat;
  const targetLng = order
    ? hubPhase
      ? (order.hubLng ?? 77.6412)
      : (order.lng ?? 77.6426)
    : telemetry.lng;

  const remainingDistM = order
    ? haversineDistanceM(
        { lat: telemetry.lat, lng: telemetry.lng },
        { lat: targetLat, lng: targetLng }
      )
    : 0;
  const etaSec = Math.round(
    (route?.distanceM
      ? Math.max(remainingDistM, route.distanceM)
      : remainingDistM) / Math.max(5.5, (telemetry.speedKmh || 22) / 3.6)
  );
  const currentStepRank = order ? milestoneRank(order.status) : 0;
  const trulyOnline = isRiderTrulyOnline(rider);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 space-y-5">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center flex-wrap gap-2 text-xs text-light-on-surface-variant">
            <span className="inline-flex items-center gap-1.5 font-medium text-success">
              <Radio className="w-3.5 h-3.5" />
              {wsConnected ? 'Live Telemetry Stream' : 'Reconnecting stream...'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">
              {connectedTrackers} viewer{connectedTrackers === 1 ? '' : 's'}
            </span>
            {order && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono font-semibold text-light-on-surface">
                  {order.id}
                </span>
              </>
            )}
          </div>
          <h1 className="font-headline text-[24px] leading-[30px] tracking-[-0.25px] font-bold text-light-on-surface">
            {isStandalonePublicView
              ? 'Live Order Tracking'
              : 'Share Live Location'}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {order && (
            <a
              href={buildGoogleMapsDirectionsUrl({
                fromLat: telemetry.lat,
                fromLng: telemetry.lng,
                toLat: targetLat,
                toLng: targetLng,
                destinationAddress: hubPhase
                  ? order.hubAddress
                  : order.deliveryAddress,
              })}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[42px] px-4 py-2 rounded-lg border border-light-outline-variant bg-light-surface-container-lowest hover:border-light-primary text-xs font-semibold text-light-primary flex items-center gap-2 transition-colors duration-[120ms] ease-out"
            >
              <Navigation className="w-3.5 h-3.5" />
              <span>Google Maps</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}

          {!isStandalonePublicView && (
            <>
              <button
                type="button"
                onClick={() => void handleCopyLink()}
                className="min-h-[42px] px-4 py-2 rounded-lg border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container-low text-xs font-semibold text-light-on-surface flex items-center gap-2 cursor-pointer transition-colors duration-[120ms] ease-out"
              >
                {copied ? (
                  <>
                    <Check className="w-4 h-4 text-success" />
                    <span>Link Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4" />
                    <span>Copy Customer Link</span>
                  </>
                )}
              </button>

              <a
                href={shareUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[42px] px-4 py-2 rounded-lg bg-light-primary hover:opacity-95 text-white shadow-sm text-xs font-semibold flex items-center gap-2 transition-opacity duration-[120ms] ease-out"
              >
                <span>Open Customer View</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </>
          )}
        </div>
      </div>

      {/* Main Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-8 lg:h-[620px]">
          <RiderMap
            rider={rider}
            telemetry={telemetry}
            order={order}
            route={route}
            routeLoading={false}
            darkMap={darkMap}
            onToggleDarkMap={onToggleDarkMap}
            gpsActive={telemetry.gpsSource === 'device'}
            gpsError={null}
            onToggleGps={() => {}}
            onRecalculateRoute={() => {}}
            interactiveMode="tracker"
          />
        </div>

        <div className="lg:col-span-4 bg-light-surface-container-lowest border border-light-outline-variant rounded-xl p-5 flex flex-col gap-5">
          {/* Rider Profile */}
          <div className="flex items-center gap-3.5 pb-4 border-b border-light-outline-variant">
            <div className="w-12 h-12 rounded-full overflow-hidden bg-light-surface-container flex items-center justify-center shrink-0 font-headline font-bold text-light-on-surface">
              {rider.photoUrl ? (
                <img
                  src={rider.photoUrl}
                  alt={rider.name}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                rider.name
                  .split(' ')
                  .map((n) => n[0])
                  .join('')
              )}
            </div>
            <div className="min-w-0">
              <div className="text-base font-bold text-light-on-surface truncate">
                {rider.name} ·{' '}
                <span className="font-mono text-xs text-light-outline">
                  {rider.id}
                </span>
              </div>
              <div className="text-xs text-light-on-surface-variant truncate">
                {rider.vehicleType} ·{' '}
                <span className="font-mono">{rider.plate || rider.city}</span>
              </div>
              <div className="text-xs text-light-on-surface-variant">
                <span
                  className={`font-semibold ${
                    trulyOnline ? 'text-success' : 'text-warning'
                  }`}
                >
                  {trulyOnline ? 'Online' : 'Offline'}
                </span>{' '}
                · Updated {formatLastSeenAgo(rider.currentCheckIn?.lastSeen)}
              </div>
            </div>
          </div>

          {/* Live GPS Telemetry Grid */}
          <div className="grid grid-cols-2 gap-3 pb-4 border-b border-light-outline-variant">
            <div>
              <div className="text-xs text-light-on-surface-variant">
                Estimated Arrival
              </div>
              <div className="font-mono text-lg font-bold text-success tabular-nums">
                {order && !isTerminalDeliveryStatus(order.status)
                  ? formatDuration(etaSec)
                  : order
                    ? getDeliveryStatusLabel(order.status)
                    : 'Standby'}
              </div>
            </div>
            <div>
              <div className="text-xs text-light-on-surface-variant">
                Speed &amp; Heading
              </div>
              <div className="font-mono text-lg font-bold text-light-on-surface tabular-nums">
                {telemetry.speedKmh} km/h · {getCompassLabel(telemetry.heading)}
              </div>
            </div>
            <div>
              <div className="text-xs text-light-on-surface-variant">
                Distance to Stop
              </div>
              <div className="font-mono text-sm font-semibold text-light-on-surface tabular-nums">
                {order ? formatDistance(remainingDistM) : '—'}
              </div>
            </div>
            <div>
              <div className="text-xs text-light-on-surface-variant">
                Coordinates
              </div>
              <div className="font-mono text-xs text-light-on-surface-variant pt-0.5 tabular-nums">
                {telemetry.lat.toFixed(4)}, {telemetry.lng.toFixed(4)}
              </div>
            </div>
          </div>

          {/* 5-Step Delivery Milestones */}
          {order ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-light-on-surface">
                  {order.id} ·{' '}
                  {order.isCOD
                    ? `COD ${formatCurrencyInr(order.codAmount ?? 0)}`
                    : 'Prepaid'}
                </span>
                <span className="text-light-primary font-semibold">
                  Step {currentStepRank} / 5
                </span>
              </div>

              <div className="space-y-2.5 pt-1">
                {FIVE_STEP_MILESTONES.map((m) => {
                  const done = currentStepRank >= m.step;
                  const active =
                    currentStepRank === m.step &&
                    !isTerminalDeliveryStatus(order.status);
                  return (
                    <div
                      key={m.step}
                      className="flex items-center gap-3 text-xs"
                    >
                      {done ? (
                        <CheckCircle2
                          className={`w-4 h-4 shrink-0 ${
                            active ? 'text-light-primary' : 'text-success'
                          }`}
                        />
                      ) : (
                        <Navigation className="w-4 h-4 text-light-outline-variant shrink-0" />
                      )}
                      <span
                        className={
                          done
                            ? 'font-medium text-light-on-surface'
                            : 'text-light-outline'
                        }
                      >
                        {m.label}
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Customer-Only Handover PIN: ONLY rendered on public customer tracking URL */}
              {isStandalonePublicView &&
                order.deliveryOtp &&
                !isTerminalDeliveryStatus(order.status) && (
                  <div className="mt-3 p-3.5 rounded-xl bg-light-primary-container border border-light-primary/20 flex items-center justify-between gap-3">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-xs font-semibold text-light-on-primary-container">
                        Your Handover PIN
                      </span>
                      <span className="text-[11px] text-light-on-surface-variant">
                        Share with rider only after parcel handoff
                      </span>
                    </div>
                    <span className="font-mono text-lg font-bold text-light-primary tracking-widest tabular-nums shrink-0">
                      {order.deliveryOtp}
                    </span>
                  </div>
                )}
            </div>
          ) : (
            <p className="text-sm text-light-on-surface-variant">
              No active order assigned to this rider right now.
            </p>
          )}

          <div className="mt-auto pt-3 border-t border-light-outline-variant text-[11px] font-mono text-light-outline tabular-nums">
            Last GPS fix: {new Date(telemetry.updatedAt).toLocaleTimeString()} · ±
            {telemetry.accuracyM}m
          </div>
        </div>
      </div>
    </div>
  );
};
