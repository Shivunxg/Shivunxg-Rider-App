import React, { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { Rider, RiderMetric, RiderStatus, User, UserRole, Client, Notification, Banner, TrainingModule, SupportTicket, DeliveryOrder } from './types';
import { ADMIN_CREDENTIALS, MOCK_ADMIN } from './constants';
import Layout from './components/Layout';
import Dashboard from './components/Dashboard';
import RiderManagement from './components/RiderManagement';
import UserManagement from './components/UserManagement';
import ClientManagement from './components/ClientManagement';
import InsightsHub from './components/InsightsHub';
import CodMonitor from './components/CodMonitor';
import TrainingAcademy from './components/TrainingAcademy';
import OrdersManagement from './components/OrdersManagement';
import LiveMap from './components/LiveMap';
import Login from './components/Login';
import RiderLogin from './components/RiderLogin';
import SetPasswordScreen from './components/SetPasswordScreen';
import RiderDashboard from './components/RiderDashboard';
import CloudSettingsModal from './components/CloudSettingsModal';
import { auth, logOut, onAuthStateChanged, isFirebaseConfigured } from './services/firebase';
import {
  isSupabaseConfigured,
  subscribeToUsers, upsertUser, deleteUser, findUserByEmail,
  findUserByInviteToken, consumeInviteToken, clearInviteToken,
  subscribeToRiders, upsertRider, deleteRider,
  subscribeToClients, upsertClient, deleteClient,
  subscribeToBanners,
  upsertTicket,
  patchRiderPresence, markRiderOffline,
} from './services/supabaseDB';
import { isRiderTrulyOnline } from './services/presence';
import { upsertDeliveryOrder, subscribeToDeliveryOrders, migrateOrderPhotos } from './services/supabase';

const SESSION_TIMEOUT = 4 * 60 * 60 * 1000;
const INACTIVITY_TIMEOUT = 30 * 60 * 1000; // 30 min idle → auto-checkout

const App: React.FC = () => {
  const [isInitializing, setIsInitializing] = useState(true);
  const [isAuthed, setIsAuthed] = useState(false);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [currentRider, setCurrentRider] = useState<Rider | null>(null);
  const [viewMode, setViewMode] = useState<'MANAGEMENT' | 'RIDER_PORTAL'>('MANAGEMENT');
  const [inviteUser, setInviteUser] = useState<User | null>(null);

  const [activeTab, setActiveTab] = useState('dashboard');
  const [syncStatus, setSyncStatus] = useState<'offline' | 'syncing' | 'live' | 'error'>(
    isSupabaseConfigured ? 'syncing' : 'offline'
  );
  const [isCloudModalOpen, setIsCloudModalOpen] = useState(false);

  const [riders, setRiders] = useState<Rider[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [clients, setClients] = useState<Client[]>([]);

  // Always-current ref used by beforeunload and inactivity handlers (closures capture stale state)
  const currentRiderRef = useRef<Rider | null>(null);
  useEffect(() => { currentRiderRef.current = currentRider; }, [currentRider]);
  const [banners, setBanners] = useState<Banner[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [trainingModules, setTrainingModules] = useState<TrainingModule[]>([]);
  const [supportTickets, setSupportTickets] = useState<SupportTicket[]>([]);
  const [deliveryOrders, setDeliveryOrders] = useState<DeliveryOrder[]>([]);
  const migrationRanRef = useRef(false);

  // ── Auto-migrate base64 photos → Storage (runs once per session) ─────────────
  useEffect(() => {
    if (migrationRanRef.current || deliveryOrders.length === 0) return;
    const hasBase64 = deliveryOrders.some(o =>
      o.prePickupPhotoUrl?.startsWith('data:') ||
      o.deliveryPhotoUrl?.startsWith('data:') ||
      o.attemptPhotoUrl?.startsWith('data:') ||
      o.paymentPhotoUrl?.startsWith('data:') ||
      o.pickupIssuePhotoUrl?.startsWith('data:')
    );
    if (!hasBase64) return;
    migrationRanRef.current = true;
    migrateOrderPhotos(deliveryOrders).catch(console.error);
  }, [deliveryOrders]);

  // ── Invite token detection ────────────────────────────────────────────────────
  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get('invite');
    if (!token) return;
    findUserByInviteToken(token).then(user => {
      if (!user) return;
      const expired = user.inviteExpiry && new Date(user.inviteExpiry) < new Date();
      if (expired) return;
      setInviteUser(user);
    });
  }, []);

  // ── Seed mock training + tickets (no DB table for these yet) ────────────────
  useEffect(() => {
    setTrainingModules([
      { id: 'TR-001', title: 'Operational Safety 101', description: 'Mandatory safety protocol for last-mile delivery partners.', category: 'Safety', duration: '15m', isRequired: true, slideCount: 12 },
      { id: 'TR-002', title: 'Customer Experience Gold', description: 'Standard operating procedures for premium client interactions.', category: 'Customer Service', duration: '10m', isRequired: false, slideCount: 8 },
      { id: 'TR-003', title: 'Vehicle Maintenance SOP', description: 'Daily checklist and preventative care for electric fleets.', category: 'Vehicle Care', duration: '20m', isRequired: true, slideCount: 15 },
      { id: 'TR-004', title: 'Cold Chain Protocols', description: 'Specialized handling for perishable and pharma deliveries.', category: 'SOP', duration: '25m', isRequired: false, slideCount: 20 },
    ]);
    setSupportTickets([
      { id: 'TKT-1001', riderId: 'R-7721', riderName: 'Samuel Omot', subject: 'Inverter Malfunction', description: 'Vehicle EV-09 Power unit failing intermittently.', category: 'Vehicle', priority: 'CRITICAL', status: 'IN_PROGRESS', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
      { id: 'TKT-1002', riderId: 'R-8821', riderName: 'John Doe', subject: 'App Sync Failure', description: 'Cannot log delivery completion in sector 9.', category: 'App', priority: 'HIGH', status: 'OPEN', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
    ]);
  }, []);

  // ── Firebase Auth state (for Google login + session restore) ─────────────────
  useEffect(() => {
    if (!auth) return;
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setIsAuthed(!!firebaseUser);
      if (firebaseUser && !firebaseUser.isAnonymous && !currentUser && !currentRider) {
        const userEmail = firebaseUser.email?.toLowerCase();
        const isAdmin = userEmail === ADMIN_CREDENTIALS.email.toLowerCase();
        const foundUser = users.find(u => u.email.toLowerCase() === userEmail);

        let targetUser: User | null = null;
        if (isAdmin) {
          targetUser = { ...MOCK_ADMIN, id: firebaseUser.uid, email: userEmail!, name: firebaseUser.displayName || MOCK_ADMIN.name };
        } else if (foundUser) {
          targetUser = { ...foundUser, id: firebaseUser.uid, name: firebaseUser.displayName || foundUser.name };
        }

        if (targetUser) {
          setCurrentUser(targetUser);
          setViewMode('MANAGEMENT');
          localStorage.setItem('rf_auth_user', JSON.stringify(targetUser));
          localStorage.setItem('rf_last_activity', Date.now().toString());
        }
      }
    });
    return () => unsubscribe();
  }, [users, currentUser, currentRider]);

  // ── Session restore from localStorage ────────────────────────────────────────
  useEffect(() => {
    const savedUser = localStorage.getItem('rf_auth_user');
    const savedRider = localStorage.getItem('rf_auth_rider');
    const lastActivity = localStorage.getItem('rf_last_activity');

    if (lastActivity && Date.now() - parseInt(lastActivity, 10) < SESSION_TIMEOUT) {
      if (savedUser) {
        try {
          setCurrentUser(JSON.parse(savedUser));
          setViewMode('MANAGEMENT');
        } catch {}
      } else if (savedRider) {
        try {
          const parsed = JSON.parse(savedRider);
          const fullRider = riders.find(r => r.id === parsed.id);
          setCurrentRider(fullRider ?? parsed);
          setViewMode('RIDER_PORTAL');
        } catch {}
      }
    }
  }, [riders]);

  // ── Supabase real-time subscriptions ─────────────────────────────────────────
  const mergeUsers = useCallback((dbUsers: User[]) => dbUsers, []);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setSyncStatus('offline');
      setIsInitializing(false);
      return;
    }

    setSyncStatus('syncing');
    let usersReady = false;
    let ridersReady = false;

    const checkReady = () => {
      if (usersReady && ridersReady) {
        setIsInitializing(false);
        setSyncStatus('live');
      }
    };

    const u1 = subscribeToUsers(
      (data) => { setUsers(mergeUsers(data)); usersReady = true; checkReady(); },
      () => { setSyncStatus('error'); setIsInitializing(false); }
    );
    const u2 = subscribeToRiders(
      (data) => { setRiders(data); ridersReady = true; checkReady(); },
      () => { setSyncStatus('error'); setIsInitializing(false); }
    );
    const u3 = subscribeToClients(
      (data) => setClients(data),
      () => setSyncStatus('error')
    );
    const u4 = subscribeToBanners(
      (data) => setBanners(data),
      () => setSyncStatus('error')
    );
    const u5 = subscribeToDeliveryOrders(
      (data) => setDeliveryOrders(data)
    );

    // Fail-safe: don't block the UI forever if Supabase is slow
    const failSafe = setTimeout(() => {
      if (isInitializing) setIsInitializing(false);
    }, 3000);

    return () => {
      u1(); u2(); u3(); u4(); u5();
      clearTimeout(failSafe);
    };
  }, [mergeUsers]);

  // ── Subscribe to this rider's orders when they log in ───────────────────────
  useEffect(() => {
    if (!currentRider || !isSupabaseConfigured) return;
    const unsub = subscribeToDeliveryOrders(
      (orders) => setDeliveryOrders(orders),
      currentRider.id
    );

    const today = new Date().toISOString().split('T')[0];

    // If the rider has an open check-in from a previous day, auto-archive it so
    // today starts fresh and the previous day's hours are recorded properly.
    if (currentRider.currentCheckIn && currentRider.currentCheckIn.date < today) {
      const prevDate = currentRider.currentCheckIn.date;
      const prevLog = currentRider.performanceHistory?.find(m => m.date === prevDate);
      if (prevLog?.checkInTime && !prevLog?.checkOutTime) {
        const [h, m] = prevLog.checkInTime.split(':').map(Number);
        const hoursWorked = Math.min(12, ((23 * 60 + 59) - (h * 60 + m)) / 60);
        handleRiderAction(currentRider.id, {
          ...prevLog,
          checkOutTime: '23:59',
          hoursWorked: Number(hoursWorked.toFixed(2)),
        });
      } else {
        markRiderOffline(currentRider.id);
      }
    }

    // Auto-correct same-day mismatch: shift is open in history but isOnline=false in DB.
    const todayLog = currentRider.performanceHistory?.find(m => m.date === today);
    if (todayLog?.checkInTime && !todayLog?.checkOutTime && !currentRider.isOnline) {
      handleRiderAction(currentRider.id, todayLog);
    }

    return unsub;
  }, [currentRider?.id]);

  // ── Login ─────────────────────────────────────────────────────────────────────
  const handleLogin = async (authData: { email: string; password?: string; isGoogle?: boolean; googleUser?: any }) => {
    const userEmail = authData.email.toLowerCase().trim();
    const isAdmin = userEmail === ADMIN_CREDENTIALS.email.toLowerCase().trim();
    let foundUser = users.find(u => u.email.toLowerCase().trim() === userEmail);

    // If not found in local state, query Supabase directly (handles race before subscription hydrates)
    if (!isAdmin && !foundUser && isSupabaseConfigured) {
      foundUser = (await findUserByEmail(userEmail)) ?? undefined;
    }

    if (!isAdmin && !foundUser) {
      return { success: false, error: 'User identity not found in registry.' };
    }

    let targetUser: User | null = null;
    if (isAdmin && (authData.isGoogle || authData.password === ADMIN_CREDENTIALS.password)) {
      const uid = authData.isGoogle ? authData.googleUser.uid : (foundUser?.id || `admin-${userEmail}`);
      targetUser = { ...MOCK_ADMIN, id: uid, email: userEmail, name: authData.googleUser?.displayName || MOCK_ADMIN.name };
    } else if (foundUser && (authData.isGoogle || authData.password === foundUser.password)) {
      const uid = authData.isGoogle ? authData.googleUser.uid : foundUser.id;
      targetUser = { ...foundUser, id: uid, name: authData.googleUser?.displayName || foundUser.name };
    }

    if (targetUser) {
      // Persist profile to Supabase so it's findable on next login
      if (isSupabaseConfigured) {
        await upsertUser(targetUser).catch(e => console.warn('User sync deferred:', e));
      }
      setCurrentUser(targetUser);
      setViewMode('MANAGEMENT');
      localStorage.setItem('rf_auth_user', JSON.stringify(targetUser));
      localStorage.setItem('rf_last_activity', Date.now().toString());
      return { success: true };
    }
    return { success: false, error: 'Authentication challenge failed.' };
  };

  const handleRiderLogin = (rider: Rider) => {
    setCurrentRider(rider);
    setViewMode('RIDER_PORTAL');
    localStorage.setItem('rf_auth_rider', JSON.stringify(rider));
    localStorage.setItem('rf_last_activity', Date.now().toString());
  };

  const handleLogout = async () => {
    // Mark rider offline in DB before clearing local session
    const rider = currentRiderRef.current ?? currentRider;
    if (rider?.isOnline) {
      await markRiderOffline(rider.id).catch(() => {});
    }
    logOut();
    setCurrentUser(null);
    setCurrentRider(null);
    localStorage.removeItem('rf_auth_user');
    localStorage.removeItem('rf_auth_rider');
    localStorage.removeItem('rf_last_activity');
  };

  // ── Presence: mark rider offline when tab/browser closes ────────────────────
  useEffect(() => {
    const handleBeforeUnload = () => {
      const rider = currentRiderRef.current;
      if (!rider?.isOnline) return;
      // keepalive: true ensures the browser sends this even during page unload
      fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/rest/v1/riders?id=eq.${rider.id}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'apikey': import.meta.env.VITE_SUPABASE_ANON_KEY,
            'Authorization': `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`,
            'Prefer': 'return=minimal',
          },
          body: JSON.stringify({ is_online: false, current_check_in: null }),
          keepalive: true,
        }
      ).catch(() => {});
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, []);

  // ── Presence: keep rf_last_activity fresh while rider is active ──────────────
  useEffect(() => {
    if (!currentRider) return;
    const bump = () => localStorage.setItem('rf_last_activity', Date.now().toString());
    const opts = { passive: true } as AddEventListenerOptions;
    window.addEventListener('mousemove', bump, opts);
    window.addEventListener('keydown', bump, opts);
    window.addEventListener('click', bump, opts);
    window.addEventListener('touchstart', bump, opts);
    window.addEventListener('scroll', bump, opts);
    return () => {
      window.removeEventListener('mousemove', bump);
      window.removeEventListener('keydown', bump);
      window.removeEventListener('click', bump);
      window.removeEventListener('touchstart', bump);
      window.removeEventListener('scroll', bump);
    };
  }, [currentRider]);

  // ── Presence: heartbeat — write lastSeen every 2 min while rider is checked in ─
  useEffect(() => {
    if (!currentRider?.isOnline || !currentRider?.currentCheckIn) return;
    // Write immediately so the admin sees a fresh heartbeat right after check-in
    patchRiderPresence(currentRider.id, currentRider.currentCheckIn);
    const interval = setInterval(() => {
      const rider = currentRiderRef.current;
      if (rider?.isOnline && rider?.currentCheckIn) {
        patchRiderPresence(rider.id, rider.currentCheckIn);
      }
    }, 2 * 60 * 1000);
    return () => clearInterval(interval);
  }, [currentRider?.isOnline, currentRider?.id]);

  // ── Presence: admin auto-correction — mark stale riders offline in DB ─────────
  useEffect(() => {
    if (!currentUser || !riders.length) return;
    riders.forEach(rider => {
      if (rider.isOnline && !isRiderTrulyOnline(rider)) {
        markRiderOffline(rider.id);
      }
    });
  }, [riders, currentUser]);

  // ── Presence: visibilitychange heartbeat — fires when mobile user foregrounds app ─
  useEffect(() => {
    if (!currentRider?.isOnline || !currentRider?.currentCheckIn) return;
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        const rider = currentRiderRef.current;
        if (rider?.isOnline && rider?.currentCheckIn) {
          patchRiderPresence(rider.id, rider.currentCheckIn);
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [currentRider?.isOnline, currentRider?.id]);

  // ── Presence: auto-checkout + logout rider after 30 min of inactivity ────────
  useEffect(() => {
    if (!currentRider?.isOnline) return;
    const interval = setInterval(async () => {
      const last = parseInt(localStorage.getItem('rf_last_activity') ?? '0', 10);
      if (Date.now() - last < INACTIVITY_TIMEOUT) return;
      const rider = currentRiderRef.current;
      if (rider) await markRiderOffline(rider.id).catch(() => {});
      logOut();
      setCurrentUser(null);
      setCurrentRider(null);
      localStorage.removeItem('rf_auth_user');
      localStorage.removeItem('rf_auth_rider');
      localStorage.removeItem('rf_last_activity');
    }, 60_000);
    return () => clearInterval(interval);
  }, [currentRider?.isOnline, currentRider?.id]);

  // ── Rider check-in / performance sync ────────────────────────────────────────
  const handleRiderAction = async (riderId: string, metric: RiderMetric) => {
    // Fall back to currentRider if the riders list hasn't loaded yet in this session
    const target = riders.find(r => r.id === riderId)
      ?? (currentRider?.id === riderId ? currentRider : null);
    if (!target) return;

    const existingHistory = target.performanceHistory || [];
    const existingIndex = existingHistory.findIndex(m => m.date === metric.date);
    let newHistory = [...existingHistory];
    if (existingIndex !== -1) {
      newHistory[existingIndex] = { ...newHistory[existingIndex], ...metric };
    } else {
      newHistory = [metric, ...newHistory];
    }

    const shiftActive = !!(metric.checkInTime && !metric.checkOutTime);
    const updated: Rider = {
      ...target,
      performanceHistory: newHistory.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 31),
      isOnline: shiftActive,
      currentCheckIn: shiftActive
        ? { startTime: metric.checkInTime!, date: metric.date }
        : undefined,
    };
    setRiders(prev => prev.map(r => r.id === riderId ? updated : r));
    if (currentRider?.id === riderId) {
      setCurrentRider(updated);
      localStorage.setItem('rf_auth_rider', JSON.stringify(updated));
    }
    await upsertRider(updated).catch(e => console.error('Rider action sync failed:', e));
  };

  // ── Data repair (normalise date formats) ──────────────────────────────────────
  const handleRepairData = async () => {
    for (const r of riders) {
      if (!r.performanceHistory?.length) continue;
      let changed = false;
      const newHistory = r.performanceHistory.map(log => {
        const dateStr = (log.date || '').toString().trim();
        const parts = dateStr.split(/[/.-]/);
        if (parts.length !== 3) return log;
        const [p0, p1, p2] = parts.map((p, i) => i < 2 ? p.padStart(2, '0') : p);
        let normalized = dateStr;
        if (p2.length === 4)      normalized = `${p2}-${p1}-${p0}`;
        else if (p2.length === 2) normalized = `20${p2}-${p1}-${p0}`;
        else if (p0.length === 4) normalized = `${p0}-${p1}-${parts[2].padStart(2, '0')}`;
        if (normalized !== dateStr) { changed = true; return { ...log, date: normalized }; }
        return log;
      });
      if (changed) {
        await upsertRider({ ...r, performanceHistory: newHistory.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 31) });
      }
    }
  };

  // ── Derived data ──────────────────────────────────────────────────────────────
  const accessibleRecruiters = useMemo(() => {
    if (!currentUser) return [];
    const recs = users.filter(u => u.role === UserRole.RECRUITER);
    if (currentUser.role === UserRole.ADMIN || currentUser.role === UserRole.MANAGER) return recs;
    if (currentUser.role === UserRole.TEAM_LEAD) return recs.filter(u => u.parentId === currentUser.id);
    if (currentUser.role === UserRole.RECRUITER) return [currentUser];
    return [];
  }, [currentUser, users]);

  const filteredRiders = useMemo(() => {
    if (!currentUser) return [];
    if (currentUser.role === UserRole.ADMIN || currentUser.role === UserRole.MANAGER) return riders;
    if (currentUser.role === UserRole.HUB_MANAGER) {
      if (!currentUser.region) return [];
      const hubLower = currentUser.region.toLowerCase();
      return riders.filter(r => r.clientName.toLowerCase() === hubLower);
    }
    if (currentUser.role === UserRole.TEAM_LEAD) {
      const recIds = accessibleRecruiters.map(r => r.id);
      return riders.filter(r => recIds.includes(r.recruiterId));
    }
    return riders.filter(r => r.recruiterId === currentUser.id);
  }, [currentUser, riders, accessibleRecruiters]);

  // ── Rider portal ──────────────────────────────────────────────────────────────
  if (viewMode === 'RIDER_PORTAL') {
    if (!currentRider) {
      return <RiderLogin riders={riders} onLogin={handleRiderLogin} onSwitchToManagement={() => setViewMode('MANAGEMENT')} />;
    }
    return (
      <RiderDashboard
        rider={currentRider}
        banners={banners}
        trainingModules={trainingModules}
        deliveryOrders={deliveryOrders.filter(o => o.riderId === currentRider.id)}
        requireCustomerOtp={clients.find(c => c.name === currentRider.clientName)?.requireCustomerOtp ?? false}
        clients={clients}
        onLogout={handleLogout}
        onAction={handleRiderAction}
        onUpdateDeliveryOrder={(id, updates) => {
          setDeliveryOrders(prev => prev.map(o => o.id === id ? { ...o, ...updates } : o));
          const order = deliveryOrders.find(o => o.id === id);
          if (order) upsertDeliveryOrder({ ...order, ...updates });
        }}
        onCreateTicket={(t) => {
          const id = `TKT-${Date.now()}`;
          const newTicket: SupportTicket = { ...t, id, status: 'OPEN', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
          setSupportTickets(prev => [newTicket, ...prev]);
          upsertTicket(newTicket);
        }}
      />
    );
  }

  // ── Invite set-password screen ────────────────────────────────────────────────
  if (inviteUser && !currentUser) {
    return (
      <SetPasswordScreen
        user={inviteUser}
        onSetPassword={async (password) => {
          await consumeInviteToken(inviteUser.id, password);
          // Update local users list and log them in
          const updatedUser: User = { ...inviteUser, password, inviteToken: undefined, inviteExpiry: undefined };
          setUsers(prev => prev.map(u => u.id === inviteUser.id ? updatedUser : u));
          setInviteUser(null);
          // Clean URL
          window.history.replaceState({}, '', window.location.pathname);
          setCurrentUser(updatedUser);
          localStorage.setItem('rf_auth_user', JSON.stringify(updatedUser));
        }}
        onGoogleSignIn={async () => {
          const { signInWithGoogle } = await import('./services/firebase');
          const gUser = await signInWithGoogle();
          if (gUser?.email?.toLowerCase() === inviteUser.email.toLowerCase()) {
            // Clear the invite token — no password update needed for Google auth
            await clearInviteToken(inviteUser.id);
            const updatedUser: User = { ...inviteUser, inviteToken: undefined, inviteExpiry: undefined };
            setUsers(prev => prev.map(u => u.id === inviteUser.id ? updatedUser : u));
            setInviteUser(null);
            window.history.replaceState({}, '', window.location.pathname);
            setCurrentUser(updatedUser);
            localStorage.setItem('rf_auth_user', JSON.stringify(updatedUser));
          } else {
            throw new Error('Google account does not match the invited email.');
          }
        }}
      />
    );
  }

  // ── Auth gate ─────────────────────────────────────────────────────────────────
  if (!currentUser) {
    return (
      <Login
        onLogin={handleLogin}
        syncStatus={isInitializing ? 'syncing' : syncStatus}
        onOpenSyncSettings={() => setIsCloudModalOpen(true)}
        onSwitchToRider={() => setViewMode('RIDER_PORTAL')}
      />
    );
  }

  // ── Management portal ─────────────────────────────────────────────────────────
  return (
    <Layout
      user={currentUser}
      onLogout={handleLogout}
      activeTab={activeTab}
      setActiveTab={setActiveTab}
      syncStatus={syncStatus}
      onOpenSyncSettings={() => setIsCloudModalOpen(true)}
      notifications={notifications}
      onMarkRead={(id) => setNotifications(prev => prev.map(n => n.id === id ? { ...n, read: true } : n))}
      onClearAll={() => setNotifications([])}
      onDismiss={(id) => setNotifications(prev => prev.filter(n => n.id !== id))}
    >
      {activeTab === 'dashboard' && <Dashboard user={currentUser} riders={filteredRiders} clients={clients} deliveryOrders={deliveryOrders} />}

      {activeTab === 'riders' && (
        <RiderManagement
          user={currentUser}
          riders={filteredRiders}
          users={users}
          clients={clients}
          onUpdateStatus={(id, s) => {
            const r = riders.find(r => r.id === id);
            if (!r) return;
            const updated = { ...r, status: s };
            setRiders(prev => prev.map(x => x.id === id ? updated : x));
            upsertRider(updated);
          }}
          onDeleteRider={(id) => {
            setRiders(prev => prev.filter(x => x.id !== id));
            deleteRider(id);
          }}
          onBulkUpdateStatus={(ids, s) => {
            setRiders(prev => prev.map(r => ids.includes(r.id) ? { ...r, status: s } : r));
            ids.forEach(id => { const r = riders.find(r => r.id === id); if (r) upsertRider({ ...r, status: s }); });
          }}
          onBulkDeleteRiders={(ids) => {
            setRiders(prev => prev.filter(r => !ids.includes(r.id)));
            ids.forEach(id => deleteRider(id));
          }}
          onBulkTransfer={(ids, recruiterId) => {
            setRiders(prev => prev.map(r => ids.includes(r.id) ? { ...r, recruiterId } : r));
            ids.forEach(id => { const r = riders.find(r => r.id === id); if (r) upsertRider({ ...r, recruiterId }); });
          }}
          onUpdateTraining={(id, completed) => {
            const r = riders.find(r => r.id === id);
            if (!r) return;
            const updated = { ...r, completedModules: completed ? ['TR-001', 'TR-003'] : [] };
            setRiders(prev => prev.map(x => x.id === id ? updated : x));
            upsertRider(updated);
          }}
          onMarkAttendance={(id, metric) => {
            const r = riders.find(r => r.id === id);
            if (!r) return;
            const history = [...(r.performanceHistory || [])];
            const idx = history.findIndex(h => h.date === metric.date);
            if (idx > -1) history[idx] = { ...history[idx], ...metric };
            else history.push(metric);
            const updated = { ...r, performanceHistory: history.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 31) };
            setRiders(prev => prev.map(x => x.id === id ? updated : x));
            upsertRider(updated);
          }}
          onUpdateRider={(id, data) => {
            const r = riders.find(r => r.id === id);
            if (!r) return;
            const updated = { ...r, ...data };
            setRiders(prev => prev.map(x => x.id === id ? updated : x));
            upsertRider(updated);
          }}
          onAddRider={(rider) => {
            setRiders(prev => [...prev, rider]);
            upsertRider(rider);
          }}
          deliveryOrders={deliveryOrders}
        />
      )}

      {activeTab === 'insights' && (
        currentUser.role === UserRole.ADMIN ||
        currentUser.role === UserRole.MANAGER ||
        currentUser.role === UserRole.TEAM_LEAD
      ) && (
        <InsightsHub
          user={currentUser}
          riders={filteredRiders}
          clients={clients}
          teamLeads={users.filter(u => u.role === UserRole.TEAM_LEAD)}
          recruiters={users.filter(u => u.role === UserRole.RECRUITER)}
          deliveryOrders={deliveryOrders}
        />
      )}

      {activeTab === 'users' && (currentUser.role === UserRole.ADMIN || currentUser.role === UserRole.MANAGER) && (
        <UserManagement
          users={users}
          currentUserRole={currentUser.role}
          onAddUser={async (u) => {
            const prefix = u.role === UserRole.MANAGER ? 'MGR' : u.role === UserRole.HUB_MANAGER ? 'HUB' : u.role === UserRole.TEAM_LEAD ? 'TL' : 'REC';
            const id = `${prefix}-${Date.now()}`;
            const newUser: User = { ...u, id };
            setUsers(prev => [...prev, newUser]);
            await upsertUser(newUser);
          }}
          onUpdateUser={async (u) => {
            setUsers(prev => prev.map(x => x.id === u.id ? u : x));
            await upsertUser(u);
          }}
          onDeleteUser={async (id) => {
            setUsers(prev => prev.filter(x => x.id !== id));
            await deleteUser(id);
          }}
        />
      )}

      {activeTab === 'clients' && (currentUser.role === UserRole.ADMIN || currentUser.role === UserRole.MANAGER) && (
        <ClientManagement
          clients={clients}
          onAddClient={async (c) => {
            const id = `CL-${Date.now()}`;
            const newClient: Client = { ...c, id, createdAt: new Date().toISOString() };
            setClients(prev => [...prev, newClient]);
            await upsertClient(newClient);
          }}
          onUpdateClient={async (c) => {
            setClients(prev => prev.map(x => x.id === c.id ? c : x));
            await upsertClient(c);
          }}
          onDeleteClient={async (id) => {
            setClients(prev => prev.filter(x => x.id !== id));
            await deleteClient(id);
          }}
        />
      )}

      {activeTab === 'academy' && <TrainingAcademy modules={trainingModules} user={currentUser} />}

      {activeTab === 'cod' && (currentUser.role === UserRole.ADMIN || currentUser.role === UserRole.MANAGER || currentUser.role === UserRole.HUB_MANAGER) && (
        <CodMonitor
          orders={deliveryOrders}
          riders={filteredRiders}
          currentUserName={currentUser.name}
          onUpdateOrder={(id, updates) => {
            setDeliveryOrders(prev => prev.map(o => o.id === id ? { ...o, ...updates } : o));
            const order = deliveryOrders.find(o => o.id === id);
            if (order) upsertDeliveryOrder({ ...order, ...updates });
          }}
        />
      )}

      {activeTab === 'orders' && (currentUser.role === UserRole.ADMIN || currentUser.role === UserRole.MANAGER || currentUser.role === UserRole.HUB_MANAGER) && (
        <OrdersManagement
          riders={filteredRiders}
          clients={clients}
          hubFilter={currentUser.role === UserRole.HUB_MANAGER ? currentUser.region : undefined}
          deliveryOrders={currentUser.role === UserRole.HUB_MANAGER
            ? deliveryOrders.filter(o => o.hubName?.toLowerCase() === currentUser.region?.toLowerCase())
            : deliveryOrders}
          onAssignRider={(orderId, riderId) => {
            setDeliveryOrders(prev => prev.map(o =>
              o.id === orderId ? { ...o, riderId: riderId ?? '' } : o
            ));
          }}
          onAddOrders={(newOrders) => {
            setDeliveryOrders(prev => [...newOrders, ...prev]);
          }}
          onUpdateOrder={(orderId, updates) => {
            setDeliveryOrders(prev => prev.map(o => o.id === orderId ? { ...o, ...updates } : o));
          }}
        />
      )}

      {activeTab === 'map' && (
        currentUser.role === UserRole.ADMIN ||
        currentUser.role === UserRole.MANAGER ||
        currentUser.role === UserRole.HUB_MANAGER ||
        currentUser.role === UserRole.TEAM_LEAD
      ) && (
        <LiveMap
          riders={filteredRiders}
          clients={clients}
          deliveryOrders={currentUser.role === UserRole.HUB_MANAGER
            ? deliveryOrders.filter(o => o.hubName === currentUser.region)
            : deliveryOrders}
        />
      )}

      {isCloudModalOpen && (
        <CloudSettingsModal onClose={() => setIsCloudModalOpen(false)} onRepairData={handleRepairData} />
      )}
    </Layout>
  );
};

export default App;
