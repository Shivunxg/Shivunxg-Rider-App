import type { Rider } from '../types';

export const HEARTBEAT_INTERVAL_MS = 2 * 60 * 1000; // 2 minutes
export const STALE_HEARTBEAT_MS = 5 * 60 * 1000;    // 5 minutes

export function isRiderTrulyOnline(rider: Rider): boolean {
  if (!rider.isOnline || !rider.currentCheckIn) return false;
  const lastSeen = rider.currentCheckIn.lastSeen;
  if (!lastSeen) return true;
  return Date.now() - new Date(lastSeen).getTime() < STALE_HEARTBEAT_MS;
}
