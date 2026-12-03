export enum UserRole {
  ADMIN = 'ADMIN',
  MANAGER = 'MANAGER',
  HUB_MANAGER = 'HUB_MANAGER',
  TEAM_LEAD = 'TEAM_LEAD',
  RECRUITER = 'RECRUITER',
  RIDER = 'RIDER',
}

export enum RiderStatus {
  PENDING = 'PENDING',
  ACTIVE = 'ACTIVE',
  SUSPENDED = 'SUSPENDED',
  OFFBOARDED = 'OFFBOARDED',
}

export interface User {
  id: string;
  name: string;
  email: string;
  loginId?: string;
  mobile?: string;
  password?: string;
  role: UserRole;
  region?: string;
  parentId?: string;
  inviteToken?: string;
  inviteExpiry?: string; // ISO timestamp
}

export interface Client {
  id: string;
  name: string;
  industry?: string;
  contactPerson?: string;
  contactPhone?: string;
  contactEmail?: string;
  hubLocation?: string;
  hubLat?: number;
  hubLng?: number;
  createdAt: string;
  isActive?: boolean;
  requireCustomerOtp?: boolean;
  upiVpa?: string;
  upiPayeeName?: string;
}

export interface RiderMetric {
  date: string;
  deliveries: number;
  hoursWorked: number;
  rating: number;
  earnings: number;
  checkInTime?: string;
  checkOutTime?: string;
}

export interface Rider {
  id: string;
  name: string;
  phone: string;
  status: RiderStatus;
  recruiterId: string;
  onboardingDate: string;
  vehicleType: string;
  city: string;
  clientName: string;
  earningType: string;
  clientId?: string;
  plate?: string;
  performanceHistory: RiderMetric[];
  achievements?: string[];
  loyaltyLevel?: number;
  completedModules?: string[];
  isOnline?: boolean;
  currentCheckIn?: {
    startTime: string;
    date: string;
    lastSeen?: string; // ISO timestamp written by rider heartbeat every 2 min
  };
  activeSosAlert?: SosAlert | null;
  photoUrl?: string;
  aadhaarUrl?: string;
  licenseUrl?: string;
  hubId?: string;
  hubName?: string;
  activeHubId?: string;
  activeHubName?: string;
}

export type SosCategory =
  | 'Accident / Injury'
  | 'Vehicle Breakdown'
  | 'Safety Threat'
  | 'Medical Emergency'
  | 'Other';

export type SosAlertStatus = 'ACTIVE' | 'ACKNOWLEDGED' | 'RESOLVED';

export interface SosAlert {
  id: string;
  riderId: string;
  riderName: string;
  riderPhone: string;
  orderId?: string | null;
  clientName: string;
  hubName?: string;
  dispatcherName?: string;
  dispatcherPhone?: string;
  category: SosCategory;
  notes?: string;
  lat: number;
  lng: number;
  status: SosAlertStatus;
  emergencyFlag: boolean;
  dispatcherNotifiedAt: string;
  notifiedChannels: ('WEBSOCKET_DISPATCH' | 'DISPATCH_LOG' | 'WEBHOOK')[];
  resolvedAt?: string;
  resolvedBy?: string;
  createdAt: string;
}

export interface TrainingModule {
  id: string;
  title: string;
  description: string;
  category: 'Safety' | 'SOP' | 'Customer Service' | 'Vehicle Care';
  duration: string;
  isRequired: boolean;
  slideCount: number;
}

export interface SupportTicket {
  id: string;
  riderId: string;
  riderName: string;
  subject: string;
  description: string;
  category: 'Vehicle' | 'App' | 'Payment' | 'Safety' | 'General';
  status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  createdAt: string;
  updatedAt: string;
}

export interface BroadcastMessage {
  id: string;
  senderId: string;
  senderName: string;
  targetClient?: string;
  targetRegion?: string;
  subject: string;
  content: string;
  channel: 'PORTAL' | 'SMS' | 'WHATSAPP';
  timestamp: string;
}

export interface Notification {
  id: string;
  title: string;
  message: string;
  type: 'info' | 'warning' | 'critical' | 'success';
  timestamp: string;
  read: boolean;
}

export interface PortalSettings {
  id: string;
  requireOtpGlobal: boolean;
  requirePickupPhoto: boolean;
  requireDeliveryPhoto: boolean;
  requirePaymentScreenshot: boolean;
  updatedAt: string;
  updatedBy?: string;
}

export interface Banner {
  id: string;
  title: string;
  content: string;
  type: 'info' | 'warning' | 'urgent';
  imageUrl?: string;
  targetClientName?: string;
  createdAt: string;
  isActive: boolean;
}

// ─── Delivery Module ──────────────────────────────────────────────────────────

export enum DeliveryStatus {
  PENDING        = 'PENDING',         // order created, awaiting rider assignment
  ASSIGNED       = 'ASSIGNED',        // rider assigned by dispatcher
  PICKED_UP      = 'PICKED_UP',       // pre-pickup photo taken
  IN_TRANSIT     = 'IN_TRANSIT',      // rider navigating to customer
  DELIVERED      = 'DELIVERED',       // successfully delivered + photo
  UNDELIVERED    = 'UNDELIVERED',     // attempt failed
  RTO_IN_TRANSIT = 'RTO_IN_TRANSIT',  // returning to origin hub
  RTO_COMPLETE   = 'RTO_COMPLETE',    // returned and handed back to hub
  CANCELLED      = 'CANCELLED',       // cancelled before dispatch
}

export type FailureReason =
  | 'Customer not available'
  | 'Wrong address'
  | 'Customer refused delivery'
  | 'Phone unreachable'
  | 'Access denied / gated community'
  | 'Damaged package'
  | 'Other';

export interface OrderItem {
  name: string;
  qty: number;
  rate?: number;
  sku?: string;
  weight?: string;
}

export interface DeliveryOrder {
  id: string;                // unique delivery record ID
  waresyncOrderId?: string;  // WareSync source order ID (for integration)
  riderId: string;
  customerName: string;
  customerPhone: string;
  deliveryAddress: string;
  city: string;
  pincode: string;
  lat?: number;
  lng?: number;
  hubLat?: number;
  hubLng?: number;
  items: OrderItem[];
  scheduledDate: string;     // YYYY-MM-DD
  clientName?: string;       // Client this order belongs to (for UPI QR, OTP settings)
  hubName: string;           // Return-to-origin hub / pickup point name
  hubAddress: string;
  status: DeliveryStatus;
  specialInstructions?: string;
  deliveryOtp?: string;      // 4-digit OTP verified when client.requireCustomerOtp is true
  payoutInr?: number;
  // COD payment
  isCOD: boolean;
  codAmount?: number;        // amount in INR to collect
  paymentCollected?: boolean;
  paymentMethod?: 'cash' | 'qr_scan';
  paymentCollectedAt?: string;
  codReconciled?: boolean;
  codReconciledAt?: string;
  codReconciledBy?: string;
  // photos (base64 data URLs or cloud storage URLs)
  prePickupPhotoUrl?: string;
  deliveryPhotoUrl?: string;
  attemptPhotoUrl?: string;
  paymentPhotoUrl?: string;   // screenshot of customer's UPI payment success screen
  paymentCorrectedBy?: string;
  paymentCorrectedAt?: string;
  paymentPreviousMethod?: string;
  paymentAiVerdict?: 'valid' | 'suspicious' | 'invalid';
  paymentAiReason?: string;
  paymentAiVerifiedAt?: string;
  // failure handling
  failureReason?: FailureReason;
  failureNotes?: string;
  attemptCount: number;
  // pickup issue (pre-pickup flag)
  pickupIssueType?: string;
  pickupIssuePhotoUrl?: string;
  pickupIssueReportedAt?: string;
  // timestamps
  pickedUpAt?: string;
  deliveredAt?: string;
  undeliveredAt?: string;
  rtoInitiatedAt?: string;
  rtoCompletedAt?: string;
  // RTO warehouse inscan
  rtoInscanAt?: string;
  rtoInscanBy?: string;
  rtoInscanCondition?: 'Good' | 'Damaged' | 'Partial';
  rtoInscanNotes?: string;
  waresyncPushStatus?: 'pushed' | 'failed' | 'skipped';
  hasSosFlag?: boolean;
  sosAlertId?: string;
  createdAt: string;
}

// ─── Real-Time GPS Tracking & OpenStreetMap Navigation ────────────────────────

export interface Coordinates {
  lat: number;
  lng: number;
}

export interface RouteStep {
  instruction: string;
  roadName: string;
  distanceM: number;
  durationS: number;
  maneuverType: string;
  maneuverModifier?: string;
  location: Coordinates;
}

export interface RouteData {
  coordinates: [number, number][]; // [lat, lng] pairs for Leaflet
  distanceM: number;
  durationS: number;
  steps: RouteStep[];
  source: 'osrm' | 'direct';
  fetchedAt: string;
}

export interface TrailPoint {
  lat: number;
  lng: number;
  timestamp: string;
}

export interface RiderLocationTelemetry {
  riderId: string;
  lat: number;
  lng: number;
  heading: number;
  speedKmh: number;
  accuracyM: number;
  gpsSource: 'device' | 'waypoint' | 'initial';
  batteryLevel?: number;
  updatedAt: string;
  trail: TrailPoint[];
}

export interface GeocodeResult {
  displayName: string;
  shortLabel: string;
  lat: number;
  lng: number;
}

export type ServerWsMessage =
  | {
      type: 'sync:init';
      rider: Rider;
      telemetry: RiderLocationTelemetry;
      orders: DeliveryOrder[];
      clients: Client[];
      activeOrderId: string | null;
      activeRoute: RouteData | null;
      connectedTrackers: number;
      sosAlerts?: SosAlert[];
    }
  | {
      type: 'fleet:init';
      riders: Rider[];
      telemetryByRider: Record<string, RiderLocationTelemetry>;
      orders: DeliveryOrder[];
      clients: Client[];
      sosAlerts?: SosAlert[];
    }
  | {
      type: 'rider:updated';
      rider: Rider;
      telemetry: RiderLocationTelemetry;
    }
  | {
      type: 'order:updated';
      order: DeliveryOrder;
      activeOrderId?: string | null;
    }
  | {
      type: 'order:created';
      order: DeliveryOrder;
      activeOrderId?: string | null;
    }
  | {
      type: 'route:updated';
      orderId: string;
      route: RouteData | null;
    }
  | {
      type: 'trackers:count';
      count: number;
    }
  | {
      type: 'sos:triggered';
      alert: SosAlert;
      rider: Rider;
      order?: DeliveryOrder;
    }
  | {
      type: 'sos:resolved';
      alert: SosAlert;
      rider: Rider;
      order?: DeliveryOrder;
    }
  | {
      type: 'error';
      message: string;
    };

export type ClientWsMessage =
  | {
      type: 'rider:location';
      token: string;
      lat: number;
      lng: number;
      heading?: number;
      speedKmh?: number;
      accuracyM?: number;
      gpsSource: 'device' | 'waypoint';
      batteryLevel?: number;
    }
  | {
      type: 'rider:heartbeat';
      token: string;
    }
  | {
      type: 'order:select';
      token: string;
      orderId: string;
    }
  | {
      type: 'order:route';
      token: string;
      orderId: string;
      route: RouteData;
    };
