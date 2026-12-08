import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  LogOut,
  Package,
  Phone,
  ReceiptText,
  Route,
  ShieldAlert,
  UserCircle2,
} from 'lucide-react';
import { createClient } from '@supabase/supabase-js';
import {
  DeliveryStatus,
  type Client,
  type DeliveryOrder,
  type FailureReason,
  type PortalSettings,
  type Rider,
  type RiderLocationTelemetry,
  type RouteData,
  type SosAlert,
  type SosCategory,
} from './types';
import { HEARTBEAT_INTERVAL_MS, isRiderTrulyOnline } from './services/presence';
import {
  calculateBearing,
  isHubTargetPhase,
  isTerminalDeliveryStatus,
} from './utils/geo';
import { OtpLoginScreen } from './components/OtpLoginScreen';
import { RiderMap } from './components/RiderMap';
import { ActiveOrderPanel } from './components/ActiveOrderPanel';
import { OrdersView } from './components/OrdersView';
import { RouteOptimizationView } from './components/RouteOptimizationView';
import { LiveTrackerView } from './components/LiveTrackerView';
import { ShiftHeartbeatView } from './components/ShiftHeartbeatView';
import { EndShiftReconciliationView } from './components/EndShiftReconciliationView';
import { RiderProfileView } from './components/RiderProfileView';
import { QuickSosModal } from './components/QuickSosModal';
import { UpdateBanner } from './components/UpdateBanner';


type NavTab =
  | 'orders'
  | 'navigate'
  | 'route'
  | 'logs'
  | 'account'
  | 'reconcile'
  | 'tracker';

const RIDER_TOKEN_KEY = 'riderflow_rider_token';

function fromDbOrder(row: Record<string, unknown>): DeliveryOrder {
  return {
    id:                    row.id as string,
    waresyncOrderId:       row.waresync_order_id as string | undefined,
    riderId:               row.rider_id as string,
    customerName:          row.customer_name as string,
    customerPhone:         row.customer_phone as string,
    deliveryAddress:       row.delivery_address as string,
    city:                  row.city as string,
    pincode:               row.pincode as string,
    lat:                   row.lat as number | undefined,
    lng:                   row.lng as number | undefined,
    hubLat:                row.hub_lat as number | undefined,
    hubLng:                row.hub_lng as number | undefined,
    items:                 (row.items as DeliveryOrder['items']) ?? [],
    scheduledDate:         row.scheduled_date as string,
    clientName:            row.client_name as string | undefined,
    hubName:               (row.hub_name as string) ?? '',
    hubAddress:            (row.hub_address as string) ?? '',
    status:                row.status as DeliveryOrder['status'],
    specialInstructions:   row.special_instructions as string | undefined,
    deliveryOtp:           row.delivery_otp as string | undefined,
    isCOD:                 (row.is_cod as boolean) ?? false,
    codAmount:             row.cod_amount as number | undefined,
    paymentCollected:      row.payment_collected as boolean | undefined,
    paymentMethod:         row.payment_method as DeliveryOrder['paymentMethod'],
    paymentCollectedAt:    row.payment_collected_at as string | undefined,
    codReconciled:         row.cod_reconciled as boolean | undefined,
    codReconciledAt:       row.cod_reconciled_at as string | undefined,
    codReconciledBy:       row.cod_reconciled_by as string | undefined,
    payoutInr:             row.payout_inr as number | undefined,
    prePickupPhotoUrl:     row.pre_pickup_photo_url as string | undefined,
    deliveryPhotoUrl:      row.delivery_photo_url as string | undefined,
    attemptPhotoUrl:       row.attempt_photo_url as string | undefined,
    paymentPhotoUrl:       row.payment_photo_url as string | undefined,
    paymentCorrectedBy:    row.payment_corrected_by as string | undefined,
    paymentCorrectedAt:    row.payment_corrected_at as string | undefined,
    paymentPreviousMethod: row.payment_previous_method as string | undefined,
    paymentAiVerdict:      row.payment_ai_verdict as DeliveryOrder['paymentAiVerdict'],
    paymentAiReason:       row.payment_ai_reason as string | undefined,
    paymentAiVerifiedAt:   row.payment_ai_verified_at as string | undefined,
    failureReason:         row.failure_reason as DeliveryOrder['failureReason'],
    failureNotes:          row.failure_notes as string | undefined,
    attemptCount:          (row.attempt_count as number) ?? 0,
    pickedUpAt:            row.picked_up_at as string | undefined,
    deliveredAt:           row.delivered_at as string | undefined,
    undeliveredAt:         row.undelivered_at as string | undefined,
    rtoInitiatedAt:        row.rto_initiated_at as string | undefined,
    rtoCompletedAt:        row.rto_completed_at as string | undefined,
    pickupIssueType:       row.pickup_issue_type as string | undefined,
    pickupIssuePhotoUrl:   row.pickup_issue_photo_url as string | undefined,
    pickupIssueReportedAt: row.pickup_issue_reported_at as string | undefined,
    createdAt:             row.created_at as string,
  };
}

export default function App() {
  const trackParam = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('track');
  }, []);



  // Rider Auth & State
  const [riderToken, setRiderToken] = useState<string | null>(() =>
    localStorage.getItem(RIDER_TOKEN_KEY)
  );
  const [rider, setRider] = useState<Rider | null>(null);
  const [telemetry, setTelemetry] = useState<RiderLocationTelemetry | null>(
    null
  );
  const [orders, setOrders] = useState<DeliveryOrder[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [portalSettings, setPortalSettings] = useState<PortalSettings>({
    id: 'default',
    requireOtpGlobal: false,
    requirePickupPhoto: false,
    requireDeliveryPhoto: false,
    requirePaymentScreenshot: false,
    updatedAt: new Date().toISOString(),
  });
  const [activeOrderId, setActiveOrderId] = useState<string | null>(null);
  const [route, setRoute] = useState<RouteData | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);

  const [authChecking, setAuthChecking] = useState<boolean>(!trackParam);
  const [activeTab, setActiveTab] = useState<NavTab>('orders');
  const [darkMap, setDarkMap] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const [connectedTrackers, setConnectedTrackers] = useState(0);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [sosAlerts, setSosAlerts] = useState<SosAlert[]>([]);
  const [showSosModal, setShowSosModal] = useState(false);
  const [sosSubmitting, setSosSubmitting] = useState(false);
  const [sosError, setSosError] = useState<string | null>(null);

  // Live GPS & Interactive Relocation State
  const [gpsActive, setGpsActive] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [clickToMove, setClickToMove] = useState(false);

  const watchIdRef = useRef<number | null>(null);
  const routeStepCursorRef = useRef<number>(0);
  const lastRoutedKeyRef = useRef<string | null>(null);

  // Sync Tailwind dark class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMap);
  }, [darkMap]);

  // Verify stored Rider session on startup
  useEffect(() => {
    if (trackParam) {
      setAuthChecking(false);
      return;
    }

    const rToken = localStorage.getItem(RIDER_TOKEN_KEY);
    if (!rToken) {
      setAuthChecking(false);
      return;
    }

    fetch('/api/auth/session', {
      headers: { Authorization: `Bearer ${rToken}` },
    })
      .then(async (res) => {
        if (!res.ok) {
          localStorage.removeItem(RIDER_TOKEN_KEY);
          setRiderToken(null);
          return;
        }
        const data = await res.json();
        if (data?.authenticated && data.rider && data.telemetry) {
          setRider(data.rider);
          setTelemetry(data.telemetry);
          setRiderToken(rToken);
        }
      })
      .catch(() => {})
      .finally(() => setAuthChecking(false));
  }, [trackParam]);

  const targetRiderId = trackParam || rider?.id || null;

  // Supabase Realtime — replaces WebSocket for live order/rider sync
  useEffect(() => {
    if (!targetRiderId) return;

    const supabase = createClient(
      import.meta.env.VITE_SUPABASE_URL as string,
      import.meta.env.VITE_SUPABASE_ANON_KEY as string,
    );

    // Convert Supabase snake_case row to camelCase Rider
    const toRider = (row: Record<string, unknown>): Rider => {
      const hub       = row.hub       as { id: string; name: string } | null | undefined;
      const activeHub = row.active_hub as { id: string; name: string } | null | undefined;
      return {
        id: row.id as string,
        name: row.name as string,
        phone: row.phone as string,
        status: row.status as Rider['status'],
        recruiterId: row.recruiter_id as string,
        onboardingDate: row.onboarding_date as string,
        vehicleType: row.vehicle_type as string,
        city: row.city as string,
        clientName: row.client_name as string,
        earningType: row.earning_type as string,
        clientId: row.client_id as string | undefined,
        hubId: hub?.id ?? row.hub_id as string | undefined,
        hubName: hub?.name,
        activeHubId: activeHub?.id ?? row.active_hub_id as string | undefined,
        activeHubName: activeHub?.name,
        performanceHistory: (row.performance_history as Rider['performanceHistory']) ?? [],
        achievements: (row.achievements as string[]) ?? [],
        loyaltyLevel: row.loyalty_level as number,
        completedModules: (row.completed_modules as string[]) ?? [],
        isOnline: row.is_online as boolean,
        currentCheckIn: row.current_check_in as Rider['currentCheckIn'],
        photoUrl: row.photo_url as string | undefined,
      };
    };

    // Fetch portal settings once (best-effort, non-blocking)
    void (async () => {
      try {
        const { data } = await supabase.from('portal_settings').select('*').eq('id', 'default').maybeSingle();
        if (data) {
          const r = data as Record<string, unknown>;
          setPortalSettings({
            id: 'default',
            requireOtpGlobal:         (r.require_otp_global as boolean) ?? false,
            requirePickupPhoto:       (r.require_pickup_photo as boolean) ?? false,
            requireDeliveryPhoto:     (r.require_delivery_photo as boolean) ?? false,
            requirePaymentScreenshot: (r.require_payment_screenshot as boolean) ?? false,
            updatedAt:                (r.updated_at as string) ?? new Date().toISOString(),
            updatedBy:                r.updated_by as string | undefined,
          });
        }
      } catch {}
    })();

    // Load initial state
    Promise.all([
      supabase.from('delivery_orders').select('*').eq('rider_id', targetRiderId).or(`scheduled_date.eq.${new Date().toISOString().slice(0,10)},status.not.in.(DELIVERED,CANCELLED,RTO_COMPLETE)`).order('created_at', { ascending: false }),
      supabase.from('riders').select('*, hub:hubs!hub_id(id,name), active_hub:hubs!active_hub_id(id,name)').eq('id', targetRiderId).single(),
      supabase.from('sos_alerts').select('*').eq('rider_id', targetRiderId).order('created_at', { ascending: false }),
      supabase.from('rider_locations').select('lat,lng').eq('rider_id', targetRiderId).single(),
    ]).then(([ordersRes, riderRes, sosRes, locRes]) => {
      if (ordersRes.data) setOrders((ordersRes.data as Record<string, unknown>[]).map(fromDbOrder));
      if (riderRes.data) {
        const r = toRider(riderRes.data as Record<string, unknown>);
        setRider(r);
        setTelemetry({
          riderId: targetRiderId,
          lat: locRes.data?.lat ?? null,
          lng: locRes.data?.lng ?? null,
          isActive: r.isOnline ?? false,
          lastSeen: r.currentCheckIn?.lastSeen ?? null,
        } as RiderLocationTelemetry);
      }
      if (sosRes.data) setSosAlerts(sosRes.data as SosAlert[]);
      setWsConnected(true);
    }).catch(() => setWsConnected(false));

    const channel = supabase
      .channel(`rider-sync-${targetRiderId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'delivery_orders', filter: `rider_id=eq.${targetRiderId}` },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            const o = fromDbOrder(payload.new as Record<string, unknown>);
            setOrders((prev) => prev.some((x) => x.id === o.id) ? prev : [o, ...prev]);
          } else if (payload.eventType === 'UPDATE') {
            const o = fromDbOrder(payload.new as Record<string, unknown>);
            setOrders((prev) => prev.map((x) => (x.id === o.id ? o : x)));
            setErrorBanner(null);
          }
        })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'riders', filter: `id=eq.${targetRiderId}` },
        () => {
          // Re-fetch with hub join so hubName is always populated
          supabase.from('riders')
            .select('*, hub:hubs!hub_id(id,name), active_hub:hubs!active_hub_id(id,name)')
            .eq('id', targetRiderId).single()
            .then(({ data }) => { if (data) setRider(toRider(data as Record<string, unknown>)); });
        })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sos_alerts', filter: `rider_id=eq.${targetRiderId}` },
        (payload) => {
          const a = (payload.new ?? payload.old) as SosAlert;
          setSosAlerts((prev) => {
            const exists = prev.some((x) => x.id === a.id);
            return exists ? prev.map((x) => (x.id === a.id ? a : x)) : [a, ...prev];
          });
        })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'portal_settings', filter: `id=eq.default` },
        (payload) => {
          const r = payload.new as Record<string, unknown>;
          setPortalSettings({
            id: 'default',
            requireOtpGlobal:         (r.require_otp_global as boolean) ?? false,
            requirePickupPhoto:       (r.require_pickup_photo as boolean) ?? false,
            requireDeliveryPhoto:     (r.require_delivery_photo as boolean) ?? false,
            requirePaymentScreenshot: (r.require_payment_screenshot as boolean) ?? false,
            updatedAt:                (r.updated_at as string) ?? new Date().toISOString(),
            updatedBy:                r.updated_by as string | undefined,
          });
        })
      .subscribe((status) => {
        setWsConnected(status === 'SUBSCRIBED');
      });

    return () => {
      void supabase.removeChannel(channel);
      setWsConnected(false);
    };
  }, [targetRiderId, trackParam]);

  // Refetch orders when app comes back to foreground (catches missed WebSocket events)
  useEffect(() => {
    if (!targetRiderId || trackParam) return;
    const sb = createClient(
      import.meta.env.VITE_SUPABASE_URL as string,
      import.meta.env.VITE_SUPABASE_ANON_KEY as string,
    );
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      sb
        .from('delivery_orders')
        .select('*')
        .eq('rider_id', targetRiderId)
        .or(`scheduled_date.eq.${new Date().toISOString().slice(0,10)},status.not.in.(DELIVERED,CANCELLED,RTO_COMPLETE)`)
        .order('created_at', { ascending: false })
        .then(({ data }) => {
          if (data) setOrders((data as Record<string, unknown>[]).map(fromDbOrder));
        });
    };
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, [targetRiderId, trackParam]);

  // Silent 2-Minute Rider Background Presence Sync
  const sendBackgroundPing = useCallback(async () => {
    if (!rider || !riderToken || trackParam) return;
    await fetch(`/api/riders/${encodeURIComponent(rider.id)}/heartbeat`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${riderToken}` },
    }).catch(() => {});
  }, [rider, riderToken, trackParam]);

  useEffect(() => {
    if (!rider?.isOnline || !riderToken || trackParam) return;

    const timer = window.setInterval(() => {
      void sendBackgroundPing();
    }, HEARTBEAT_INTERVAL_MS);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void sendBackgroundPing();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [rider?.isOnline, rider?.id, riderToken, trackParam, sendBackgroundPing]);

  // GPS location updates → heartbeat endpoint (replaces WebSocket rider:location)
  const sendWs = useCallback((payload: { type: string; lat?: number; lng?: number; token?: string; [k: string]: unknown }) => {
    if (payload.type === 'rider:location' && rider && riderToken && payload.lat != null && payload.lng != null) {
      void fetch(`/api/riders/${encodeURIComponent(rider.id)}/heartbeat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${riderToken}` },
        body: JSON.stringify({ lat: payload.lat, lng: payload.lng }),
      }).then(async () => {
        setTelemetry((prev) => prev ? { ...prev, lat: payload.lat!, lng: payload.lng! } : prev);
      }).catch(() => {});
    }
    // other WS message types (order:route, rider:heartbeat) are no-ops in Supabase mode
  }, [rider, riderToken]);

  const activeOrder = useMemo(
    () => orders.find((o) => o.id === activeOrderId) || null,
    [orders, activeOrderId]
  );

  const activeOrdersList = useMemo(
    () => orders.filter((o) => !isTerminalDeliveryStatus(o.status)),
    [orders]
  );

  const activeOrderIndex = useMemo(() => {
    if (!activeOrder) return 1;
    const idx = activeOrdersList.findIndex((o) => o.id === activeOrder.id);
    return idx >= 0 ? idx + 1 : 1;
  }, [activeOrder, activeOrdersList]);

  const nextPendingOrder = useMemo(
    () =>
      orders.find(
        (o) => o.id !== activeOrderId && !isTerminalDeliveryStatus(o.status)
      ) || null,
    [orders, activeOrderId]
  );

  const activeClient = useMemo(
    () =>
      activeOrder
        ? clients.find((c) => c.name === activeOrder.clientName)
        : undefined,
    [activeOrder, clients]
  );

  const riderClient = useMemo(
    () =>
      activeClient ||
      (rider ? clients.find((c) => c.name === rider.clientName) : undefined) ||
      clients[0],
    [activeClient, rider, clients]
  );

  const dispatcherName = riderClient?.contactPerson || 'Sendit Central Dispatch';
  const dispatcherPhone = riderClient?.contactPhone || '';

  const activeSosAlert = useMemo(
    () =>
      rider?.activeSosAlert ||
      sosAlerts.find((a) => a.status === 'ACTIVE' && a.emergencyFlag) ||
      null,
    [rider?.activeSosAlert, sosAlerts]
  );

  const handleTriggerSos = useCallback(
    async (payload: {
      category: SosCategory;
      notes?: string;
      orderId?: string | null;
    }) => {
      if (!riderToken || !telemetry) return;
      setSosSubmitting(true);
      setSosError(null);
      try {
        const res = await fetch('/api/sos', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${riderToken}`,
          },
          body: JSON.stringify({
            ...payload,
            lat: telemetry.lat,
            lng: telemetry.lng,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setSosError(data.error || 'Could not log SOS alert.');
          return;
        }
        if (data.rider) setRider(data.rider);
        if (data.alert) {
          setSosAlerts((prev) =>
            prev.some((a) => a.id === data.alert.id)
              ? prev.map((a) => (a.id === data.alert.id ? data.alert : a))
              : [data.alert, ...prev]
          );
        }
        if (data.order) {
          setOrders((prev) =>
            prev.map((o) => (o.id === data.order.id ? data.order : o))
          );
        }
      } catch {
        setSosError('Network error while notifying dispatcher.');
      } finally {
        setSosSubmitting(false);
      }
    },
    [riderToken, telemetry]
  );

  const handleResolveSos = useCallback(
    async (alertId: string) => {
      if (!riderToken) return;
      setSosSubmitting(true);
      setSosError(null);
      try {
        const res = await fetch(`/api/sos/${encodeURIComponent(alertId)}/resolve`, {
          method: 'PATCH',
          headers: { Authorization: `Bearer ${riderToken}` },
        });
        const data = await res.json();
        if (!res.ok) {
          setSosError(data.error || 'Could not clear SOS flag.');
          return;
        }
        if (data.rider) setRider(data.rider);
        if (data.alert) {
          setSosAlerts((prev) =>
            prev.map((a) => (a.id === data.alert.id ? data.alert : a))
          );
        }
        if (data.order) {
          setOrders((prev) =>
            prev.map((o) => (o.id === data.order.id ? data.order : o))
          );
        }
        setShowSosModal(false);
      } catch {
        setSosError('Network error while resolving SOS.');
      } finally {
        setSosSubmitting(false);
      }
    },
    [riderToken]
  );

  // Fetch real OpenStreetMap OSRM route when active order or phase changes
  const fetchRouteForOrder = useCallback(
    async (o: DeliveryOrder, fromLat: number, fromLng: number) => {
      if (isTerminalDeliveryStatus(o.status)) {
        setRoute(null);
        return;
      }

      const hubTarget = isHubTargetPhase(o.status);
      const toLat = hubTarget ? (o.hubLat ?? 12.9718) : (o.lat ?? 12.9502);
      const toLng = hubTarget ? (o.hubLng ?? 77.6412) : (o.lng ?? 77.6426);

      setRouteLoading(true);
      try {
        const res = await fetch(
          `/api/route?fromLat=${fromLat}&fromLng=${fromLng}&toLat=${toLat}&toLng=${toLng}`
        );
        if (!res.ok) return;
        const data = (await res.json()) as RouteData;
        setRoute(data);
        routeStepCursorRef.current = 0;

        if (!trackParam && riderToken) {
          sendWs({
            type: 'order:route',
            token: riderToken,
            orderId: o.id,
            route: data,
          });
        }
      } catch {
        // Retain current route on transient network error
      } finally {
        setRouteLoading(false);
      }
    },
    [riderToken, sendWs, trackParam]
  );

  useEffect(() => {
    if (!telemetry || !activeOrder) {
      setRoute(null);
      return;
    }

    if (trackParam) return;

    // Skip route fetch if rider has no GPS fix yet
    if (telemetry.lat == null || telemetry.lng == null) return;

    const phaseKey = `${activeOrder.id}:${
      isHubTargetPhase(activeOrder.status) ? 'hub' : 'customer'
    }:${isTerminalDeliveryStatus(activeOrder.status) ? 'done' : 'live'}`;

    if (lastRoutedKeyRef.current !== phaseKey) {
      lastRoutedKeyRef.current = phaseKey;
      void fetchRouteForOrder(activeOrder, telemetry.lat, telemetry.lng);
    }
  }, [
    telemetry?.lat,
    telemetry?.lng,
    activeOrder,
    fetchRouteForOrder,
    trackParam,
  ]);

  async function getBatteryPercentage(): Promise<number | undefined> {
    try {
      const nav = navigator as Navigator & {
        getBattery?: () => Promise<{ level: number }>;
      };
      if (typeof nav.getBattery === 'function') {
        const bat = await nav.getBattery();
        if (typeof bat?.level === 'number') {
          return Math.round(bat.level * 100);
        }
      }
    } catch {}
    return undefined;
  }

  // Real Device GPS Tracking
  const handleToggleGps = useCallback(() => {
    if (gpsActive) {
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      setGpsActive(false);
      setGpsError(null);
      return;
    }

    if (!('geolocation' in navigator)) {
      setGpsError('Geolocation is not supported in this browser.');
      return;
    }

    if (!riderToken) return;
    setGpsError(null);
    setGpsActive(true);

    watchIdRef.current = navigator.geolocation.watchPosition(
      async (pos) => {
        const { latitude, longitude, heading, speed, accuracy } = pos.coords;
        const batteryLevel = await getBatteryPercentage();
        sendWs({
          type: 'rider:location',
          token: riderToken,
          lat: latitude,
          lng: longitude,
          heading:
            typeof heading === 'number' && Number.isFinite(heading)
              ? heading
              : undefined,
          speedKmh:
            typeof speed === 'number' && Number.isFinite(speed)
              ? Math.round(speed * 3.6)
              : undefined,
          accuracyM: accuracy,
          gpsSource: 'device',
          batteryLevel,
        });
      },
      (err) => {
        setGpsActive(false);
        setGpsError(
          err.code === err.PERMISSION_DENIED
            ? 'Location permission denied. Use Reposition or Step Route to move on OpenStreetMap.'
            : 'Unable to acquire device GPS signal.'
        );
      },
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 10000 }
    );
  }, [gpsActive, riderToken, sendWs]);

  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, []);

  const handleRelocateRider = useCallback(
    async (lat: number, lng: number) => {
      if (!riderToken || !telemetry) return;
      const heading = calculateBearing(
        { lat: telemetry.lat, lng: telemetry.lng },
        { lat, lng }
      );
      const batteryLevel = await getBatteryPercentage();
      sendWs({
        type: 'rider:location',
        token: riderToken,
        lat,
        lng,
        heading,
        speedKmh: 28,
        accuracyM: 6,
        gpsSource: 'waypoint',
        batteryLevel,
      });
    },
    [riderToken, telemetry, sendWs]
  );

  const handleStepAlongRoute = useCallback(async () => {
    if (!riderToken || !telemetry || !route || route.coordinates.length < 2)
      return;
    const totalPts = route.coordinates.length;
    const stepStride = Math.max(1, Math.floor(totalPts / 8));
    const nextIdx = Math.min(
      totalPts - 1,
      routeStepCursorRef.current + stepStride
    );
    routeStepCursorRef.current = nextIdx;
    const [nextLat, nextLng] = route.coordinates[nextIdx];
    const heading = calculateBearing(
      { lat: telemetry.lat, lng: telemetry.lng },
      { lat: nextLat, lng: nextLng }
    );
    const batteryLevel = await getBatteryPercentage();
    sendWs({
      type: 'rider:location',
      token: riderToken,
      lat: nextLat,
      lng: nextLng,
      heading,
      speedKmh: 31,
      accuracyM: 5,
      gpsSource: 'waypoint',
      batteryLevel,
    });
  }, [riderToken, telemetry, route, sendWs]);

  const handleShiftAction = async (action: 'check_in' | 'check_out') => {
    if (!rider || !riderToken) return;
    setShowProfileMenu(false);
    const res = await fetch(
      `/api/riders/${encodeURIComponent(rider.id)}/shift`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${riderToken}`,
        },
        body: JSON.stringify({ action }),
      }
    );
    if (res.ok) {
      const data = await res.json();
      if (data.rider) setRider(data.rider);
      // Auto-start GPS when rider checks in so location is written to rider_locations immediately
      if (action === 'check_in' && !gpsActive) {
        handleToggleGps();
      }
    }
  };

  const handleTransitionOrder = async (
    orderId: string,
    status: string,
    opts: Record<string, unknown> = {}
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!riderToken) return { ok: false, error: 'Not authenticated.' };
    setErrorBanner(null);
    const isOtpAction = status === 'send-otp' || status === 'verify-otp';
    const url = isOtpAction
      ? `/api/orders/${encodeURIComponent(orderId)}/${status}`
      : `/api/orders/${encodeURIComponent(orderId)}/status`;
    if (!isOtpAction) setSubmittingOrder(true);
    try {
      const res = await fetch(url, {
        method: isOtpAction ? 'POST' : 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${riderToken}`,
        },
        body: JSON.stringify(isOtpAction ? opts : { status, ...opts }),
      });
      const data = await res.json();
      if (!res.ok) {
        const msg = data.error || 'Could not update delivery order.';
        if (!isOtpAction) setErrorBanner(msg);
        return { ok: false, error: msg };
      }
      if (data.order) {
        const mapped = fromDbOrder(data.order as Record<string, unknown>);
        setOrders((prev) => prev.map((o) => (o.id === mapped.id ? mapped : o)));
      }
      if (data.activeOrderId !== undefined) {
        setActiveOrderId(data.activeOrderId);
      }
      return { ok: true };
    } catch {
      const msg = 'Network error while updating order status.';
      if (!isOtpAction) setErrorBanner(msg);
      return { ok: false, error: msg };
    } finally {
      if (!isOtpAction) setSubmittingOrder(false);
    }
  };

  const handleSelectOrder = (orderId: string) => {
    if (!riderToken) return;
    sendWs({ type: 'order:select', token: riderToken, orderId });
    setActiveOrderId(orderId);
    setActiveTab('navigate');
  };

  const handleRiderLogout = async () => {
    const token = riderToken;
    localStorage.removeItem(RIDER_TOKEN_KEY);
    setRiderToken(null);
    setRider(null);
    setTelemetry(null);
    setOrders([]);
    setActiveOrderId(null);
    setShowProfileMenu(false);
    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setGpsActive(false);
    if (token) {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }
  };

  // ─── Public Customer Live Tracker View (/?track=...) ────────────────────────
  if (trackParam) {
    if (!rider || !telemetry) {
      return (
        <div className="min-h-screen bg-light-surface flex items-center justify-center p-6">
          <div className="text-sm text-light-on-surface-variant">
            Connecting to live Sendit Rider telemetry...
          </div>
        </div>
      );
    }

    return (
      <div className="min-h-screen bg-light-surface text-light-on-surface">
        <header className="border-b border-light-outline-variant bg-light-surface-container-lowest">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
            <span className="font-headline text-lg font-bold tracking-tight whitespace-nowrap shrink-0">
              Sendit Rider
            </span>
            <a
              href="/"
              className="text-xs font-semibold text-light-primary hover:underline whitespace-nowrap shrink-0"
            >
              Rider Sign In
            </a>
          </div>
        </header>
        <LiveTrackerView
          rider={rider}
          telemetry={telemetry}
          order={activeOrder}
          route={route}
          wsConnected={wsConnected}
          connectedTrackers={connectedTrackers}
          darkMap={darkMap}
          onToggleDarkMap={() => setDarkMap((d) => !d)}
          isStandalonePublicView
        />
      </div>
    );
  }

  // ─── Startup Session Check ──────────────────────────────────────────────────
  if (authChecking) {
    return (
      <div className="min-h-screen bg-amber-hero flex items-center justify-center p-6">
        <div className="text-sm font-semibold text-on-amber-hero">
          Verifying Sendit Rider session...
        </div>
      </div>
    );
  }

  // ─── Rider Auth Gate ────────────────────────────────────────────────────────
  if (!riderToken || !rider || !telemetry) {
    return (
      <OtpLoginScreen
        onAuthenticated={(token, authRider, authTelemetry) => {
          localStorage.setItem(RIDER_TOKEN_KEY, token);
          setRiderToken(token);
          setRider(authRider);
          setTelemetry(authTelemetry);
        }}
      />
    );
  }

  const desktopNavItems: { id: NavTab; label: string }[] = [
    { id: 'orders', label: 'Orders' },
    { id: 'navigate', label: 'Active Delivery' },
    { id: 'route', label: 'Route' },
    { id: 'logs', label: 'Logs' },
    { id: 'account', label: 'Account' },
  ];

  const mobileBottomItems: {
    id: NavTab;
    label: string;
    icon: React.ReactNode;
    isActive: boolean;
  }[] = [
    {
      id: 'orders',
      label: 'Orders',
      icon: <Package className="w-5 h-5" />,
      isActive: activeTab === 'orders' || activeTab === 'reconcile',
    },
    {
      id: 'route',
      label: 'Route',
      icon: <Route className="w-5 h-5" />,
      isActive:
        activeTab === 'route' ||
        activeTab === 'navigate' ||
        activeTab === 'tracker',
    },
    {
      id: 'logs',
      label: 'Logs',
      icon: <ReceiptText className="w-5 h-5" />,
      isActive: activeTab === 'logs',
    },
    {
      id: 'account',
      label: 'Account',
      icon: <UserCircle2 className="w-5 h-5" />,
      isActive: activeTab === 'account',
    },
  ];

  const trulyOnline = isRiderTrulyOnline(rider);

  return (
    <div className="min-h-screen bg-light-surface text-light-on-surface flex flex-col pb-16 md:pb-0">
      {/* Desktop 3-Zone Top Bar */}
      <header className="hidden md:block sticky top-0 z-30 border-b border-amber-border bg-amber-hero text-on-amber-hero">
        <div className="max-w-[1440px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => setActiveTab('orders')}
            className="font-headline text-lg font-extrabold tracking-tight text-on-amber-hero whitespace-nowrap shrink-0 cursor-pointer"
          >
            Sendit Rider
          </button>

          <nav
            aria-label="Primary navigation"
            className="flex items-center gap-7 text-sm font-medium"
          >
            {desktopNavItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-5 border-b-2 transition-colors duration-[120ms] ease-out whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'border-navy text-navy font-bold'
                      : 'border-transparent text-on-amber-hero/75 hover:text-on-amber-hero'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => setShowProfileMenu((o) => !o)}
              className="min-h-[40px] pl-2 pr-3.5 py-1.5 rounded-full bg-white border border-amber-border/60 text-navy text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 shadow-xs cursor-pointer"
            >
              <span className="w-6 h-6 rounded-full overflow-hidden bg-light-primary text-light-on-primary flex items-center justify-center text-[10px] font-bold shrink-0">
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
              </span>
              <span>
                {rider.name.split(' ')[0]} ·{' '}
                {trulyOnline ? 'Active' : 'Off Shift'}
              </span>
              <ChevronDown className="w-3.5 h-3.5 opacity-80" />
            </button>

            {showProfileMenu && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  aria-hidden="true"
                  onClick={() => setShowProfileMenu(false)}
                />
                <div className="absolute right-0 mt-2 w-64 bg-white border border-light-outline-variant rounded-xl shadow-lg p-2 z-50 space-y-1 text-light-on-surface">
                  <div className="px-3 py-2 border-b border-light-outline-variant">
                    <div className="text-sm font-semibold">
                      {rider.name} ({rider.id})
                    </div>
                    <div className="text-xs text-light-on-surface-variant font-mono">
                      {rider.phone} · {rider.plate || rider.city}
                    </div>
                    {(rider.activeHubName ?? rider.hubName) && (
                      <div className="text-xs text-light-on-surface-variant mt-0.5">
                        {rider.activeHubId ? '⇄ ' : ''}{rider.activeHubName ?? rider.hubName}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setShowProfileMenu(false);
                      if (rider.isOnline) {
                        setActiveTab('reconcile');
                      } else {
                        void handleShiftAction('check_in');
                      }
                    }}
                    className="w-full text-left px-3 py-2 rounded-lg text-xs font-semibold hover:bg-light-surface-container cursor-pointer"
                  >
                    {rider.isOnline
                      ? 'End Shift & Cash Reconciliation'
                      : 'Start Shift'}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowProfileMenu(false);
                      setActiveTab('tracker');
                    }}
                    className="w-full text-left px-3 py-2 rounded-lg text-xs font-semibold hover:bg-light-surface-container cursor-pointer"
                  >
                    Share Live Location
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowProfileMenu(false);
                      setShowSosModal(true);
                    }}
                    className="w-full text-left px-3 py-2 rounded-lg text-xs font-semibold bg-danger-container/60 hover:bg-danger-container text-on-danger-container flex items-center gap-2 cursor-pointer"
                  >
                    <ShieldAlert className="w-3.5 h-3.5" />
                    <span>{activeSosAlert ? 'Active SOS Alert' : 'Quick SOS'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleRiderLogout()}
                    className="w-full text-left px-3 py-2 rounded-lg text-xs font-semibold hover:bg-danger-container text-on-danger-container flex items-center gap-2 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign Out</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Active Emergency Flag Banner */}
      {activeSosAlert && (
        <div
          role="alert"
          className="bg-danger text-on-danger border-b border-danger/30 px-4 py-2"
        >
          <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <ShieldAlert className="w-4 h-4 shrink-0 animate-pulse" />
              <span className="font-semibold truncate">
                SOS Flag Active ({activeSosAlert.id}) · {activeSosAlert.category} ·
                Dispatcher Notified
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <a
                href={`tel:${activeSosAlert.dispatcherPhone || dispatcherPhone}`}
                className="px-2.5 py-1 rounded-lg bg-white text-danger font-semibold inline-flex items-center gap-1 hover:opacity-95 transition-opacity duration-[120ms] ease-out"
              >
                <Phone className="w-3 h-3" />
                <span>Call Dispatch</span>
              </a>
              <button
                type="button"
                onClick={() => setShowSosModal(true)}
                className="px-2.5 py-1 rounded-lg bg-white/20 hover:bg-white/30 text-white font-semibold cursor-pointer transition-colors duration-[120ms] ease-out"
              >
                Manage
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Viewport */}
      <main className="flex-1 w-full">
        {activeTab === 'orders' && (
          <OrdersView
            rider={rider}
            orders={orders}
            activeOrderId={activeOrderId}
            riderLat={telemetry.lat}
            riderLng={telemetry.lng}
            onSelectOrder={handleSelectOrder}
            onStartShift={() => handleShiftAction('check_in')}
            onOpenEndShift={() => setActiveTab('reconcile')}
          />
        )}

        {activeTab === 'navigate' && (
          <div className="max-w-[1440px] mx-auto px-3 sm:px-6 py-3 sm:py-5">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-stretch">
              <div className="lg:col-span-7 lg:h-[calc(100vh-112px)]">
                <RiderMap
                  rider={rider}
                  telemetry={telemetry}
                  order={activeOrder}
                  route={route}
                  routeLoading={routeLoading}
                  darkMap={darkMap}
                  onToggleDarkMap={() => setDarkMap((d) => !d)}
                  gpsActive={gpsActive}
                  gpsError={gpsError}
                  onToggleGps={handleToggleGps}
                  onRecalculateRoute={() => {
                    if (activeOrder) {
                      void fetchRouteForOrder(
                        activeOrder,
                        telemetry.lat,
                        telemetry.lng
                      );
                    }
                  }}
                  interactiveMode="rider"
                  clickToMove={clickToMove}
                  onToggleClickToMove={() => setClickToMove((c) => !c)}
                  onRelocateRider={handleRelocateRider}
                  onStepAlongRoute={handleStepAlongRoute}
                />
              </div>

              <div className="lg:col-span-5 lg:h-[calc(100vh-112px)]">
                <ActiveOrderPanel
                  order={activeOrder}
                  orderIndex={activeOrderIndex}
                  totalActiveOrders={activeOrdersList.length}
                  riderLat={telemetry.lat}
                  riderLng={telemetry.lng}
                  client={activeClient ?? null}
                  route={route}
                  connectedTrackers={connectedTrackers}
                  submitting={submittingOrder}
                  errorBanner={errorBanner}
                  hasNextPendingOrder={Boolean(nextPendingOrder)}
                  portalSettings={portalSettings}
                  onTransitionStatus={handleTransitionOrder}
                  onSelectNextOrder={() => {
                    if (nextPendingOrder) {
                      handleSelectOrder(nextPendingOrder.id);
                    }
                  }}
                  onOpenOrders={() => setActiveTab('orders')}
                  activeSosAlert={activeSosAlert}
                  onOpenSos={() => {
                    setSosError(null);
                    setShowSosModal(true);
                  }}
                />
              </div>
            </div>
          </div>
        )}

        {activeTab === 'route' && (
          <RouteOptimizationView
            rider={rider}
            telemetry={telemetry}
            orders={orders}
            activeOrder={activeOrder}
            route={route}
            routeLoading={routeLoading}
            darkMap={darkMap}
            onToggleDarkMap={() => setDarkMap((d) => !d)}
            gpsActive={gpsActive}
            gpsError={gpsError}
            onToggleGps={handleToggleGps}
            onRecalculateRoute={() => {
              if (activeOrder) {
                void fetchRouteForOrder(
                  activeOrder,
                  telemetry.lat,
                  telemetry.lng
                );
              }
            }}
            clickToMove={clickToMove}
            onToggleClickToMove={() => setClickToMove((c) => !c)}
            onRelocateRider={handleRelocateRider}
            onStepAlongRoute={handleStepAlongRoute}
            onSelectOrder={handleSelectOrder}
            onOpenLiveTracker={() => setActiveTab('tracker')}
          />
        )}

        {activeTab === 'logs' && (
          <ShiftHeartbeatView
            rider={rider}
            orders={orders}
            onShiftAction={handleShiftAction}
            onOpenReconciliation={() => setActiveTab('reconcile')}
          />
        )}

        {activeTab === 'reconcile' && (
          <EndShiftReconciliationView
            rider={rider}
            orders={orders}
            authToken={riderToken ?? ''}
            onBack={() => setActiveTab('orders')}
            onConfirmEndShift={async () => {
              if (rider.isOnline) {
                await handleShiftAction('check_out');
              }
              setActiveTab('orders');
            }}
          />
        )}

        {activeTab === 'account' && (
          <RiderProfileView
            rider={rider}
            sosAlerts={sosAlerts}
            activeSosAlert={activeSosAlert}
            dispatcherName={dispatcherName}
            dispatcherPhone={dispatcherPhone}
            onBack={() => setActiveTab('orders')}
            onOpenReconciliation={() => setActiveTab('reconcile')}
            onOpenLiveTracker={() => setActiveTab('tracker')}
            onOpenSos={() => {
              setSosError(null);
              setShowSosModal(true);
            }}
            onResolveSos={(id) => void handleResolveSos(id)}
            onSignOut={() => void handleRiderLogout()}
          />
        )}

        {activeTab === 'tracker' && (
          <LiveTrackerView
            rider={rider}
            telemetry={telemetry}
            order={activeOrder}
            route={route}
            wsConnected={wsConnected}
            connectedTrackers={connectedTrackers}
            darkMap={darkMap}
            onToggleDarkMap={() => setDarkMap((d) => !d)}
          />
        )}
      </main>

      <QuickSosModal
        open={showSosModal}
        rider={rider}
        telemetry={telemetry}
        activeOrder={activeOrder}
        dispatcherName={dispatcherName}
        dispatcherPhone={dispatcherPhone}
        activeAlert={activeSosAlert}
        submitting={sosSubmitting}
        error={sosError}
        onClose={() => setShowSosModal(false)}
        onTriggerSos={handleTriggerSos}
        onResolveSos={handleResolveSos}
      />

      {/* Mobile Fixed Bottom Tab Bar */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-16 bg-white/95 backdrop-blur-md border-t border-light-outline-variant grid grid-cols-4 items-center"
      >
        {mobileBottomItems.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setActiveTab(item.id)}
            className={`h-full relative flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors cursor-pointer ${
              item.isActive
                ? 'text-light-primary font-bold'
                : 'text-light-on-surface-variant'
            }`}
          >
            {item.isActive && (
              <span className="absolute top-0 w-8 h-0.5 rounded-full bg-tangerine" />
            )}
            {item.icon}
            <span>{item.label}</span>
          </button>
        ))}
      </nav>
      <UpdateBanner />
    </div>
  );
}
