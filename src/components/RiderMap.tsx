import React, { useEffect, useMemo, useRef } from 'react';
import L from 'leaflet';
import {
  ArrowUp,
  CornerUpLeft,
  CornerUpRight,
  Crosshair,
  ExternalLink,
  Flag,
  MapPin,
  Moon,
  Navigation,
  RefreshCw,
  RotateCw,
  Sun,
} from 'lucide-react';
import {
  DeliveryStatus,
  type DeliveryOrder,
  type Rider,
  type RiderLocationTelemetry,
  type RouteData,
  type RouteStep,
} from '../types';
import {
  buildGoogleMapsDirectionsUrl,
  distanceToPolylineM,
  formatDistance,
  formatDuration,
  haversineDistanceM,
  isHubTargetPhase,
  isTerminalDeliveryStatus,
} from '../utils/geo';

interface RiderMapProps {
  rider: Rider;
  telemetry: RiderLocationTelemetry;
  order: DeliveryOrder | null;
  route: RouteData | null;
  routeLoading: boolean;
  darkMap: boolean;
  onToggleDarkMap: () => void;
  gpsActive: boolean;
  gpsError: string | null;
  onToggleGps: () => void;
  onRecalculateRoute: () => void;
  interactiveMode?: 'rider' | 'tracker';
  clickToMove?: boolean;
  onToggleClickToMove?: () => void;
  onRelocateRider?: (lat: number, lng: number) => void;
  onStepAlongRoute?: () => void;
}

function createRiderIcon(heading: number, isLiveGps: boolean): L.DivIcon {
  return L.divIcon({
    className: 'rider-marker-icon',
    iconSize: [44, 44],
    iconAnchor: [22, 22],
    html: `
      <div style="position:relative;width:44px;height:44px;display:flex;align-items:center;justify-content:center;">
        ${
          isLiveGps
            ? '<div class="rider-live-halo" style="position:absolute;inset:4px;border-radius:9999px;background:rgba(236,106,44,0.32);"></div>'
            : ''
        }
        <div style="width:32px;height:32px;border-radius:9999px;background:#173F33;border:3px solid #ffffff;box-shadow:0 4px 12px rgba(23,63,51,0.35);display:flex;align-items:center;justify-content:center;transform:rotate(${heading}deg);transition:transform 200ms ease-out;">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
            <path d="M12 3L19 20L12 16.5L5 20L12 3Z" fill="#EC6A2C" stroke="#ffffff" stroke-width="1.5" stroke-linejoin="round"/>
          </svg>
        </div>
      </div>
    `,
  });
}

function createPinIcon(kind: 'hub' | 'customer', active: boolean): L.DivIcon {
  const bg = kind === 'hub' ? '#0D9488' : '#EC6A2C';
  const letter = kind === 'hub' ? 'H' : 'C';
  const ring = active ? '0 0 0 4px rgba(236,106,44,0.28),' : '';
  return L.divIcon({
    className: 'waypoint-marker-icon',
    iconSize: [34, 40],
    iconAnchor: [17, 36],
    html: `
      <div style="display:flex;flex-direction:column;align-items:center;">
        <div style="width:30px;height:30px;border-radius:9999px;background:${bg};color:#ffffff;font-family:'Plus Jakarta Sans',sans-serif;font-weight:700;font-size:13px;display:flex;align-items:center;justify-content:center;border:2.5px solid #ffffff;box-shadow:${ring}0 4px 10px rgba(15,23,42,0.3);">
          ${letter}
        </div>
        <div style="width:2px;height:6px;background:${bg};"></div>
      </div>
    `,
  });
}

function ManeuverGlyph({ step }: { step: RouteStep }) {
  const mod = step.maneuverModifier || '';
  if (step.maneuverType === 'arrive') {
    return <Flag className="w-6 h-6 text-emerald-400 shrink-0" />;
  }
  if (step.maneuverType === 'roundabout' || step.maneuverType === 'rotary') {
    return <RotateCw className="w-6 h-6 text-blue-400 shrink-0" />;
  }
  if (mod.includes('left')) {
    return <CornerUpLeft className="w-6 h-6 text-blue-400 shrink-0" />;
  }
  if (mod.includes('right')) {
    return <CornerUpRight className="w-6 h-6 text-blue-400 shrink-0" />;
  }
  return <ArrowUp className="w-6 h-6 text-blue-400 shrink-0" />;
}

export const RiderMap: React.FC<RiderMapProps> = ({
  telemetry,
  order,
  route,
  routeLoading,
  darkMap,
  onToggleDarkMap,
  gpsActive,
  gpsError,
  onToggleGps,
  onRecalculateRoute,
  interactiveMode = 'rider',
  clickToMove = false,
  onToggleClickToMove,
  onRelocateRider,
  onStepAlongRoute,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const riderMarkerRef = useRef<L.Marker | null>(null);
  const hubMarkerRef = useRef<L.Marker | null>(null);
  const customerMarkerRef = useRef<L.Marker | null>(null);
  const routePolylineRef = useRef<L.Polyline | null>(null);
  const routeCasingRef = useRef<L.Polyline | null>(null);
  const trailPolylineRef = useRef<L.Polyline | null>(null);
  const hasFittedBoundsRef = useRef<string | null>(null);

  const clickToMoveRef = useRef(clickToMove);
  clickToMoveRef.current = clickToMove;
  const onRelocateRef = useRef(onRelocateRider);
  onRelocateRef.current = onRelocateRider;

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [telemetry.lat, telemetry.lng],
      zoom: 15,
      zoomControl: false,
    });

    L.control.zoom({ position: 'bottomright' }).addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      if (clickToMoveRef.current && onRelocateRef.current) {
        onRelocateRef.current(e.latlng.lat, e.latlng.lng);
      }
    });

    mapRef.current = map;

    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize();
    });
    resizeObserver.observe(containerRef.current);

    return () => {
      resizeObserver.disconnect();
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      riderMarkerRef.current = null;
      hubMarkerRef.current = null;
      customerMarkerRef.current = null;
      routePolylineRef.current = null;
      routeCasingRef.current = null;
      trailPolylineRef.current = null;
    };
  }, []);

  // Load OpenStreetMap tiles (CSS dark filter handles Night Navigation without API-key watermarks)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }

    const layer = L.tileLayer(
      'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      {
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        maxZoom: 19,
      }
    );

    layer.addTo(map);
    tileLayerRef.current = layer;
  }, [darkMap]);

  // Update Rider Marker & Breadcrumb Trail
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const icon = createRiderIcon(
      telemetry.heading,
      gpsActive || telemetry.gpsSource === 'device'
    );
    if (!riderMarkerRef.current) {
      riderMarkerRef.current = L.marker([telemetry.lat, telemetry.lng], {
        icon,
        zIndexOffset: 1000,
      }).addTo(map);
    } else {
      riderMarkerRef.current.setLatLng([telemetry.lat, telemetry.lng]);
      riderMarkerRef.current.setIcon(icon);
    }

    const trailCoords: [number, number][] = (telemetry.trail ?? []).map((pt) => [
      pt.lat,
      pt.lng,
    ]);
    if (!trailPolylineRef.current) {
      trailPolylineRef.current = L.polyline(trailCoords, {
        color: '#10b981',
        weight: 3,
        opacity: 0.75,
        dashArray: '6 6',
      }).addTo(map);
    } else {
      trailPolylineRef.current.setLatLngs(trailCoords);
    }
  }, [
    telemetry.lat,
    telemetry.lng,
    telemetry.heading,
    telemetry.trail,
    gpsActive,
    telemetry.gpsSource,
  ]);

  // Update Hub & Customer Markers + Active Route Polyline
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (hubMarkerRef.current) {
      map.removeLayer(hubMarkerRef.current);
      hubMarkerRef.current = null;
    }
    if (customerMarkerRef.current) {
      map.removeLayer(customerMarkerRef.current);
      customerMarkerRef.current = null;
    }
    if (routePolylineRef.current) {
      map.removeLayer(routePolylineRef.current);
      routePolylineRef.current = null;
    }
    if (routeCasingRef.current) {
      map.removeLayer(routeCasingRef.current);
      routeCasingRef.current = null;
    }

    if (!order) return;

    const hubActive = isHubTargetPhase(order.status);
    const hubLat = order.hubLat ?? 12.9718;
    const hubLng = order.hubLng ?? 77.6412;

    hubMarkerRef.current = L.marker([hubLat, hubLng], {
      icon: createPinIcon('hub', hubActive),
    })
      .bindPopup(
        `<strong>Origin / RTO Hub</strong><br/>${order.hubName}<br/><span style="color:#64748b;font-size:12px;">${order.hubAddress}</span>`
      )
      .addTo(map);

    if (typeof order.lat === 'number' && typeof order.lng === 'number') {
      customerMarkerRef.current = L.marker([order.lat, order.lng], {
        icon: createPinIcon('customer', !hubActive),
      })
        .bindPopup(
          `<strong>Customer Dropoff</strong><br/>${order.customerName}<br/><span style="color:#64748b;font-size:12px;">${order.deliveryAddress}</span>`
        )
        .addTo(map);
    }

    if (route && route.coordinates.length > 1) {
      const routeColor =
        order.status === DeliveryStatus.RTO_IN_TRANSIT ? '#B45309' : '#EC6A2C';
      const casingColor = darkMap ? '#173F33' : '#ffffff';

      routeCasingRef.current = L.polyline(route.coordinates, {
        color: casingColor,
        weight: 9,
        opacity: 0.85,
        lineJoin: 'round',
        lineCap: 'round',
      }).addTo(map);

      routePolylineRef.current = L.polyline(route.coordinates, {
        color: routeColor,
        weight: 5,
        opacity: 0.95,
        lineJoin: 'round',
        lineCap: 'round',
      }).addTo(map);

      const fitKey = `${order.id}:${order.status}`;
      if (hasFittedBoundsRef.current !== fitKey) {
        const bounds = L.latLngBounds(route.coordinates);
        bounds.extend([telemetry.lat, telemetry.lng]);
        map.fitBounds(bounds, { padding: [56, 56], maxZoom: 16 });
        hasFittedBoundsRef.current = fitKey;
      }
    }
  }, [order, route, darkMap]);

  const handleRecenter = () => {
    const map = mapRef.current;
    if (!map) return;
    if (route && route.coordinates.length > 1) {
      const bounds = L.latLngBounds(route.coordinates);
      bounds.extend([telemetry.lat, telemetry.lng]);
      map.fitBounds(bounds, { padding: [56, 56], maxZoom: 16 });
    } else {
      map.setView([telemetry.lat, telemetry.lng], 15, { animate: true });
    }
  };

  // Compute live turn-by-turn navigation metrics
  const navMetrics = useMemo(() => {
    if (!order || isTerminalDeliveryStatus(order.status)) return null;
    const hubPhase = isHubTargetPhase(order.status);
    const targetLabel = hubPhase ? order.hubName : order.customerName;
    const targetLat = hubPhase ? (order.hubLat ?? 12.9718) : (order.lat ?? 12.9502);
    const targetLng = hubPhase ? (order.hubLng ?? 77.6412) : (order.lng ?? 77.6426);

    const straightDistM = haversineDistanceM(
      { lat: telemetry.lat, lng: telemetry.lng },
      { lat: targetLat, lng: targetLng }
    );

    const offRouteM =
      route && route.coordinates.length > 1
        ? distanceToPolylineM(
            { lat: telemetry.lat, lng: telemetry.lng },
            route.coordinates
          )
        : 0;

    let currentStep: RouteStep | null = null;
    if (route && route.steps.length > 0) {
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < route.steps.length; i++) {
        const d = haversineDistanceM(
          { lat: telemetry.lat, lng: telemetry.lng },
          route.steps[i].location
        );
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      const forwardIdx =
        bestIdx + 1 < route.steps.length && bestDist < 45
          ? bestIdx + 1
          : bestIdx;
      currentStep = route.steps[forwardIdx] || route.steps[0];
    }

    const remainingDistM = route
      ? Math.max(straightDistM, Math.min(route.distanceM, straightDistM * 1.18))
      : straightDistM;
    const speedMps = Math.max(5.5, (telemetry.speedKmh || 22) / 3.6);
    const etaSec = Math.round(remainingDistM / speedMps);

    return {
      hubPhase,
      isRto: order.status === DeliveryStatus.RTO_IN_TRANSIT,
      targetLabel,
      remainingDistM,
      etaSec,
      offRoute: offRouteM > 110,
      currentStep,
    };
  }, [order, route, telemetry.lat, telemetry.lng, telemetry.speedKmh]);

  return (
    <div className="flex flex-col w-full lg:h-full rounded-xl overflow-hidden border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-navy-surface">
      {/* Unobstructed Map Viewport */}
      <div
        className={`relative w-full h-[250px] sm:h-[320px] lg:h-auto lg:flex-1 lg:min-h-[300px] overflow-hidden bg-map-bg dark:bg-navy ${
          darkMap ? 'dark-map-tiles' : ''
        } ${clickToMove ? 'cursor-crosshair' : ''}`}
      >
        <div ref={containerRef} className="w-full h-full" />

        {/* Top Turn-by-Turn Navigation HUD */}
        {order && !isTerminalDeliveryStatus(order.status) && navMetrics && (
          <div className="absolute top-2.5 left-2.5 right-2.5 z-10 pointer-events-none flex flex-col gap-2">
            <div className="pointer-events-auto bg-navy/95 text-on-navy backdrop-blur-md rounded-xl p-2.5 sm:p-3.5 shadow-lg border border-navy-border flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-lg bg-navy-surface flex items-center justify-center shrink-0">
                  {navMetrics.currentStep ? (
                    <ManeuverGlyph step={navMetrics.currentStep} />
                  ) : (
                    <Navigation className="w-5 h-5 text-dark-primary" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="flex items-baseline gap-2">
                    <span className="font-mono text-sm sm:text-lg font-bold text-white whitespace-nowrap">
                      {navMetrics.currentStep
                        ? formatDistance(
                            navMetrics.currentStep.distanceM ||
                              navMetrics.remainingDistM
                          )
                        : formatDistance(navMetrics.remainingDistM)}
                    </span>
                    <span className="text-[11px] sm:text-xs text-navy-muted truncate">
                      {navMetrics.isRto
                        ? 'RTO Hub Leg'
                        : navMetrics.hubPhase
                          ? 'Step 1 · Hub Pickup'
                          : 'Customer Route'}{' '}
                      · {navMetrics.targetLabel}
                    </span>
                  </div>
                  <p className="text-xs sm:text-sm font-medium text-on-navy-surface truncate">
                    {routeLoading
                      ? 'Calculating OpenStreetMap street route...'
                      : navMetrics.currentStep?.instruction ||
                        `Head toward ${navMetrics.targetLabel}`}
                  </p>
                </div>
              </div>

              <div className="hidden sm:flex items-center gap-5 shrink-0 pl-4 border-l border-navy-border">
                <div className="text-right">
                  <div className="font-mono text-base font-bold text-emerald-400">
                    {formatDuration(navMetrics.etaSec)}
                  </div>
                  <div className="text-[11px] text-navy-muted">
                    {formatDistance(navMetrics.remainingDistM)} left
                  </div>
                </div>
                {typeof telemetry.batteryLevel === 'number' && (
                  <div className="text-right">
                    <div className="font-mono text-base font-bold text-white flex items-center justify-end gap-1">
                      <span>🔋</span>
                      <span>{telemetry.batteryLevel}%</span>
                    </div>
                    <div className="text-[11px] text-navy-muted">Battery</div>
                  </div>
                )}
                <div className="text-right">
                  <div className="font-mono text-base font-bold text-white">
                    {telemetry.speedKmh}{' '}
                    <span className="text-xs font-normal text-navy-muted">km/h</span>
                  </div>
                  <div className="text-[11px] text-navy-muted">Live speed</div>
                </div>
              </div>
            </div>

            {navMetrics.offRoute && interactiveMode === 'rider' && (
              <div className="pointer-events-auto self-start bg-warning-container border border-warning/30 text-on-warning-container rounded-xl px-3 py-1.5 shadow-md flex items-center gap-2.5 text-xs font-medium">
                <span>Off planned route</span>
                <button
                  type="button"
                  onClick={onRecalculateRoute}
                  className="px-2.5 py-1 rounded-lg bg-warning text-on-warning hover:opacity-95 transition-opacity inline-flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Reroute
                </button>
              </div>
            )}

            {gpsError && (
              <div className="pointer-events-auto self-start bg-white/95 dark:bg-navy/95 border border-light-outline-variant dark:border-navy-border text-light-on-surface-variant dark:text-on-navy-surface rounded-xl px-3 py-1.5 shadow-sm text-xs">
                {gpsError}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Docked Map Action Bar (never floats over map pins or overlaps adjacent panels) */}
      <div className="px-2.5 py-2 bg-light-surface-container-lowest dark:bg-navy border-t border-light-outline-variant dark:border-navy-border flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {interactiveMode === 'rider' && (
            <>
              <button
                type="button"
                onClick={onToggleGps}
                className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium border flex items-center gap-1.5 transition-colors duration-[120ms] ease-out cursor-pointer ${
                  gpsActive
                    ? 'bg-light-primary text-light-on-primary border-light-primary'
                    : 'bg-light-surface-container-low dark:bg-navy-surface text-light-on-surface dark:text-on-navy border-light-outline-variant dark:border-navy-border hover:bg-light-surface-container'
                }`}
              >
                <Crosshair className="w-3.5 h-3.5" />
                <span className="whitespace-nowrap">
                  {gpsActive ? 'GPS Live' : 'Device GPS'}
                </span>
              </button>

              {onStepAlongRoute && route && route.coordinates.length > 1 && (
                <button
                  type="button"
                  onClick={onStepAlongRoute}
                  className="min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium bg-light-surface-container-low dark:bg-navy-surface text-light-on-surface dark:text-on-navy border border-light-outline-variant dark:border-navy-border hover:bg-light-surface-container flex items-center gap-1.5 transition-colors duration-[120ms] ease-out cursor-pointer"
                >
                  <Navigation className="w-3.5 h-3.5 text-light-primary" />
                  <span className="whitespace-nowrap">Step Route</span>
                </button>
              )}

              {onToggleClickToMove && (
                <button
                  type="button"
                  onClick={onToggleClickToMove}
                  className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium border flex items-center gap-1.5 transition-colors duration-[120ms] ease-out cursor-pointer ${
                    clickToMove
                      ? 'bg-success text-on-success border-success'
                      : 'bg-light-surface-container-low dark:bg-navy-surface text-light-on-surface dark:text-on-navy border-light-outline-variant dark:border-navy-border hover:bg-light-surface-container'
                  }`}
                >
                  <MapPin className="w-3.5 h-3.5" />
                  <span className="whitespace-nowrap">
                    {clickToMove ? 'Tap Map to Move' : 'Reposition'}
                  </span>
                </button>
              )}
            </>
          )}

          <button
            type="button"
            onClick={handleRecenter}
            title="Fit route and rider"
            className="min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium bg-light-surface-container-low dark:bg-navy-surface text-light-on-surface dark:text-on-navy border border-light-outline-variant dark:border-navy-border hover:bg-light-surface-container flex items-center justify-center gap-1.5 transition-colors duration-[120ms] ease-out cursor-pointer"
          >
            <Crosshair className="w-3.5 h-3.5 text-light-on-surface-variant dark:text-navy-muted" />
            <span className="whitespace-nowrap">Fit</span>
          </button>

          {typeof telemetry.batteryLevel === 'number' && (
            <div className="min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-mono font-bold bg-light-surface-container-low dark:bg-navy-surface text-light-on-surface dark:text-on-navy border border-light-outline-variant dark:border-navy-border flex items-center gap-1">
              <span>🔋</span>
              <span>{telemetry.batteryLevel}%</span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {order && !isTerminalDeliveryStatus(order.status) && (
            <a
              href={buildGoogleMapsDirectionsUrl({
                fromLat: telemetry.lat,
                fromLng: telemetry.lng,
                toLat: isHubTargetPhase(order.status)
                  ? order.hubLat
                  : order.lat,
                toLng: isHubTargetPhase(order.status)
                  ? order.hubLng
                  : order.lng,
                destinationAddress: isHubTargetPhase(order.status)
                  ? order.hubAddress
                  : order.deliveryAddress,
              })}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-semibold bg-light-primary text-white hover:opacity-95 flex items-center gap-1.5 transition-opacity duration-[120ms] ease-out"
            >
              <span className="whitespace-nowrap">Google Maps</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}

          <button
            type="button"
            onClick={onToggleDarkMap}
            title={darkMap ? 'Switch to daylight map' : 'Switch to night map'}
            className="min-h-[34px] min-w-[34px] px-2 py-1 rounded-lg text-xs font-medium bg-light-surface-container-low dark:bg-navy-surface text-light-on-surface dark:text-on-navy border border-light-outline-variant dark:border-navy-border hover:bg-light-surface-container flex items-center justify-center transition-colors duration-[120ms] ease-out cursor-pointer"
          >
            {darkMap ? (
              <Sun className="w-3.5 h-3.5 text-amber-500" />
            ) : (
              <Moon className="w-3.5 h-3.5 text-light-on-surface-variant" />
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
