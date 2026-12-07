import { DeliveryStatus, type Coordinates } from '../types';

const EARTH_RADIUS_M = 6371000;

export function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function toDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

export function haversineDistanceM(a: Coordinates, b: Coordinates): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h =
    sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function calculateBearing(from: Coordinates, to: Coordinates): number {
  const lat1 = toRad(from.lat);
  const lat2 = toRad(to.lat);
  const dLng = toRad(to.lng - from.lng);

  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  const brng = toDeg(Math.atan2(y, x));
  return (brng + 360) % 360;
}

export function distanceToPolylineM(
  point: Coordinates,
  polyline: [number, number][]
): number {
  if (polyline.length === 0) return Infinity;
  let min = Infinity;
  for (let i = 0; i < polyline.length; i++) {
    const d = haversineDistanceM(point, {
      lat: polyline[i][0],
      lng: polyline[i][1],
    });
    if (d < min) min = d;
  }
  return min;
}

export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) return '0 m';
  if (meters < 950) {
    return `${Math.round(meters / 10) * 10} m`;
  }
  return `${(meters / 1000).toFixed(1)} km`;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '1 min';
  const mins = Math.max(1, Math.round(seconds / 60));
  if (mins < 60) return `${mins} min`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
}

export function formatCurrencyInr(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function getCompassLabel(heading: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round((heading % 360) / 45) % 8;
  return dirs[idx];
}

export function getDeliveryStatusLabel(status: DeliveryStatus): string {
  switch (status) {
    case DeliveryStatus.PENDING:
      return 'Pending Pickup';
    case DeliveryStatus.PICKED_UP:
      return 'Picked Up';
    case DeliveryStatus.IN_TRANSIT:
      return 'In Transit';
    case DeliveryStatus.DELIVERED:
      return 'Delivered';
    case DeliveryStatus.UNDELIVERED:
      return 'Undelivered';
    case DeliveryStatus.RTO_IN_TRANSIT:
      return 'RTO In Transit';
    case DeliveryStatus.RTO_COMPLETE:
      return 'RTO Complete';
    case DeliveryStatus.CANCELLED:
      return 'Cancelled';
  }
}

export function getDeliveryStatusTextClass(status: DeliveryStatus): string {
  switch (status) {
    case DeliveryStatus.DELIVERED:
      return 'text-emerald-600 dark:text-emerald-400';
    case DeliveryStatus.IN_TRANSIT:
    case DeliveryStatus.PICKED_UP:
      return 'text-blue-600 dark:text-blue-400';
    case DeliveryStatus.PENDING:
      return 'text-amber-600 dark:text-amber-400';
    case DeliveryStatus.UNDELIVERED:
    case DeliveryStatus.RTO_IN_TRANSIT:
      return 'text-red-600 dark:text-red-400';
    case DeliveryStatus.RTO_COMPLETE:
      return 'text-slate-600 dark:text-slate-300';
    case DeliveryStatus.CANCELLED:
      return 'text-slate-400 dark:text-slate-500';
  }
}

/**
 * Returns true if the rider is currently navigating to the origin hub
 * (either awaiting initial pickup or returning an undelivered RTO parcel to the hub).
 */
export function isHubTargetPhase(status: DeliveryStatus): boolean {
  return (
    status === DeliveryStatus.PENDING ||
    status === DeliveryStatus.ASSIGNED ||
    status === DeliveryStatus.RTO_IN_TRANSIT
  );
}

export function isTerminalDeliveryStatus(status: DeliveryStatus): boolean {
  return (
    status === DeliveryStatus.DELIVERED ||
    status === DeliveryStatus.RTO_COMPLETE ||
    status === DeliveryStatus.CANCELLED
  );
}

/**
 * Builds an external Google Maps turn-by-turn directions URL.
 * Uses exact lat/lng coordinates when present, falling back to URL-encoded street address.
 */
export function buildGoogleMapsDirectionsUrl(params: {
  fromLat?: number;
  fromLng?: number;
  toLat?: number;
  toLng?: number;
  destinationAddress?: string;
  waypoints?: Coordinates[];
}): string {
  const url = new URL('https://www.google.com/maps/dir/');
  url.searchParams.set('api', '1');

  if (
    typeof params.fromLat === 'number' &&
    typeof params.fromLng === 'number'
  ) {
    url.searchParams.set('origin', `${params.fromLat},${params.fromLng}`);
  }

  if (
    typeof params.toLat === 'number' &&
    typeof params.toLng === 'number'
  ) {
    url.searchParams.set('destination', `${params.toLat},${params.toLng}`);
  } else if (params.destinationAddress) {
    url.searchParams.set('destination', params.destinationAddress);
  }

  if (params.waypoints && params.waypoints.length > 0) {
    url.searchParams.set(
      'waypoints',
      params.waypoints.map((w) => `${w.lat},${w.lng}`).join('|')
    );
  }

  url.searchParams.set('travelmode', 'two-wheeler');
  return url.toString();
}

export function buildGoogleMapsPlaceUrl(params: {
  lat?: number;
  lng?: number;
  address?: string;
}): string {
  const query =
    typeof params.lat === 'number' && typeof params.lng === 'number'
      ? `${params.lat},${params.lng}`
      : params.address || '';
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

/**
 * Opens the device's native maps app with turn-by-turn navigation.
 * Android → Google Maps navigation intent (google.navigation:q=)
 * iOS     → Apple Maps directions (maps://?daddr=)
 * Web     → Google Maps in a new tab
 */
export function openExternalNavigation(params: {
  toLat?: number;
  toLng?: number;
  destinationAddress?: string;
  fromLat?: number;
  fromLng?: number;
}): void {
  const { toLat, toLng, destinationAddress, fromLat, fromLng } = params;
  const hasCoords = typeof toLat === 'number' && typeof toLng === 'number';
  const dest = hasCoords ? `${toLat},${toLng}` : (destinationAddress ?? '');
  if (!dest) return;

  const ua = navigator.userAgent;
  const isAndroid = /android/i.test(ua);
  const isIOS = /iphone|ipad|ipod/i.test(ua);

  if (isAndroid) {
    window.open(`google.navigation:q=${dest}&mode=d`, '_system');
  } else if (isIOS) {
    const enc = hasCoords ? dest : encodeURIComponent(dest);
    window.open(`maps://?daddr=${enc}&dirflg=d`, '_system');
  } else {
    window.open(
      buildGoogleMapsDirectionsUrl({ toLat, toLng, destinationAddress, fromLat, fromLng }),
      '_blank',
    );
  }
}

