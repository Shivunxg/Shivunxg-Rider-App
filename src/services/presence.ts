import type { Rider } from '../types';

export const HEARTBEAT_INTERVAL_MS = 2 * 60 * 1000; // 2 minutes
export const STALE_HEARTBEAT_MS = 5 * 60 * 1000;    // 5 minutes

export function isRiderTrulyOnline(rider: Rider): boolean {
  if (!rider.isOnline || !rider.currentCheckIn) return false;
  const lastSeen = rider.currentCheckIn.lastSeen;
  if (!lastSeen) return true;
  return Date.now() - new Date(lastSeen).getTime() < STALE_HEARTBEAT_MS;
}

export function formatLastSeenAgo(isoTimestamp: string | null | undefined): string {
  if (!isoTimestamp) return 'Never';
  const diffMs = Date.now() - new Date(isoTimestamp).getTime();
  const diffSec = Math.floor(diffMs / 1000);
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  return `${diffHr}h ago`;
}
