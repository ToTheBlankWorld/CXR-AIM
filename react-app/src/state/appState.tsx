/**
 * App state layer — three focused contexts (auth/pairing, notices, live
 * session) so screens subscribe only to what they render. Wraps the
 * singleton Container services.
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { AppState as RNAppState } from 'react-native';
import { container } from '../services/container';
import { AuthState, AuthenticatedUser, LoginMode, SessionUiState } from '../services/models';
import { AppNotice, NoticeCategory, NotificationSettings } from '../services/notifications';
import { PairedWorkstation, getPairedWorkstation } from '../services/stores/pairingStore';
import { getManualWorkstation, setManualWorkstation, clearManualWorkstation } from '../services/stores/workstationConfigStore';
import { WorkstationAddress } from '../services/workstation';

// ---------------------------------------------------------------------------
// Auth + pairing context
// ---------------------------------------------------------------------------

interface WorkstationInfo {
  paired: PairedWorkstation | null;
  manual: WorkstationAddress | null;
  /** active resolution: paired wins, else manual */
  active: WorkstationAddress | null;
}

interface AppContextValue {
  authState: AuthState;
  user: AuthenticatedUser | null;
  loginMode: LoginMode | null;
  workstation: WorkstationInfo;
  refreshWorkstation: () => Promise<void>;
  saveManualWorkstation: (a: WorkstationAddress) => Promise<void>;
  removeManualWorkstation: () => Promise<void>;
  afterPairingChanged: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [authState, setAuthState] = useState<AuthState>(container.auth.getState());
  const [user, setUser] = useState<AuthenticatedUser | null>(container.auth.getUser());
  const [loginMode, setLoginMode] = useState<LoginMode | null>(container.auth.getLoginMode());
  const [workstation, setWorkstation] = useState<WorkstationInfo>({ paired: null, manual: null, active: null });

  const refreshWorkstation = useCallback(async () => {
    const [paired, manual] = await Promise.all([getPairedWorkstation(), getManualWorkstation()]);
    setWorkstation({ paired, manual, active: paired ?? manual });
  }, []);

  useEffect(() => {
    void refreshWorkstation();
  }, [refreshWorkstation]);

  useEffect(() => {
    const unsub = container.auth.addListener((snap) => {
      setAuthState(snap.state);
      setUser(snap.user);
      setLoginMode(snap.mode);
    });
    return unsub;
  }, []);

  const saveManual = useCallback(async (a: WorkstationAddress) => {
    await setManualWorkstation(a);
    await refreshWorkstation();
  }, [refreshWorkstation]);

  const removeManual = useCallback(async () => {
    await clearManualWorkstation();
    await refreshWorkstation();
  }, [refreshWorkstation]);

  const afterPairing = useCallback(async () => {
    await refreshWorkstation();
  }, [refreshWorkstation]);

  const value = useMemo<AppContextValue>(
    () => ({
      authState,
      user,
      loginMode,
      workstation,
      refreshWorkstation,
      saveManualWorkstation: saveManual,
      removeManualWorkstation: removeManual,
      afterPairingChanged: afterPairing,
    }),
    [authState, user, loginMode, workstation, refreshWorkstation, saveManual, removeManual, afterPairing],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}

// ---------------------------------------------------------------------------
// Notices context
// ---------------------------------------------------------------------------

interface NoticesContextValue {
  notices: AppNotice[];
  dismiss: (id: string) => void;
  settings: NotificationSettings | null;
  reloadSettings: () => Promise<NotificationSettings>;
  setMaster: (v: boolean) => Promise<void>;
  setSound: (v: boolean) => Promise<void>;
  setCategory: (c: NoticeCategory, v: boolean) => Promise<void>;
}

const NoticesContext = createContext<NoticesContextValue | null>(null);

export function NoticesProvider({ children }: { children: React.ReactNode }) {
  const [notices, setNotices] = useState<AppNotice[]>([]);
  const [settings, setSettings] = useState<NotificationSettings | null>(container.notifications.getSettings());

  useEffect(() => {
    const unsub = container.notifications.subscribe(setNotices);
    void container.notifications.reloadSettings().then(setSettings);
    return unsub;
  }, []);

  const value = useMemo<NoticesContextValue>(
    () => ({
      notices,
      dismiss: (id) => container.notifications.dismiss(id),
      settings,
      reloadSettings: async () => {
        const s = await container.notifications.reloadSettings();
        setSettings(s);
        return s;
      },
      setMaster: async (v) => {
        await container.notifications.setMaster(v);
        setSettings(await container.notifications.reloadSettings());
      },
      setSound: async (v) => {
        await container.notifications.setSound(v);
        setSettings(await container.notifications.reloadSettings());
      },
      setCategory: async (c, v) => {
        await container.notifications.setCategory(c, v);
        setSettings(await container.notifications.reloadSettings());
      },
    }),
    [notices, settings],
  );

  return <NoticesContext.Provider value={value}>{children}</NoticesContext.Provider>;
}

export function useNotices(): NoticesContextValue {
  const ctx = useContext(NoticesContext);
  if (!ctx) throw new Error('useNotices must be used inside NoticesProvider');
  return ctx;
}

// ---------------------------------------------------------------------------
// Live session context (subscribed only inside the LIVE tab)
// ---------------------------------------------------------------------------

interface SessionContextValue {
  sessionState: SessionUiState;
  resync: () => Promise<void>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [sessionState, setSessionState] = useState<SessionUiState>(container.sessionRepository.getState());

  useEffect(() => {
    // the container keeps its own listener (haptics, revoke propagation);
    // we add ours for rendering only
    const unsub = container.sessionRepository.addListener({
      onUiState: (s) => setSessionState(s),
      onShotTick: () => undefined,
      onSessionClosed: () => undefined,
      onRevoked: () => undefined,
      onAuthFailed: () => undefined,
    });
    return unsub;
  }, []);

  const value = useMemo<SessionContextValue>(
    () => ({
      sessionState,
      resync: () => container.sessionRepository.fullResync(),
    }),
    [sessionState],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used inside SessionProvider');
  return ctx;
}

// ---------------------------------------------------------------------------
// App lifecycle bridge (heartbeat + session repository)
// ---------------------------------------------------------------------------

export function useAppLifecycleBridge() {
  useEffect(() => {
    const sub = RNAppState.addEventListener('change', (state) => {
      if (state === 'active') {
        container.heartbeat.onForeground();
        container.sessionRepository.onAppForeground();
      } else if (state === 'background') {
        container.heartbeat.onBackground();
        container.sessionRepository.onAppBackground();
      }
    });
    return () => sub.remove();
  }, []);
}
