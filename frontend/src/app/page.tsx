"use client";
import { BACKEND_URL, WS_URL } from "@/config";

import React, { useEffect, useState, useRef, useCallback } from "react";
import { useStore, Shot, Session, Candidate, type ViewRole } from "@/store/useStore";
import { getDeterministicMockShots, getTargetNumber } from "@/store/mockData";
import ShooterDashboard from "@/components/dashboard/ShooterDashboard";
import TechnicianDashboard from "@/components/dashboard/TechnicianDashboard";
import InstructorDashboard from "@/components/dashboard/InstructorDashboard";
import AdminPanel, { type AdminTab } from "@/components/dashboard/AdminPanel";
import NewSessionWizard from "@/components/dashboard/NewSessionWizard";
import ManageTargetsModal from "@/components/dashboard/ManageTargetsModal";
import { AppShellHeader } from "@/components/shell/app-shell-header";
import { InstructorWorkspaceNav } from "@/components/shell/instructor-workspace-nav";
import { RoleHotbar, type HotbarSection } from "@/components/shell/role-hotbar";
import { logout, fetchMe, redirectToLogin } from "@/lib/auth";
import { fetchActiveSessions } from "@/lib/activeSession";
import { closeSessionRequest } from "@/lib/sessionActions";
import { createLatestOnlyGuard, type LatestOnlyGuard } from "@/lib/latestOnlyGuard";
import { parseSessionClosedEvent, sessionClosedAppliesTo } from "@/lib/sessionClosedEvent";
import { loadSessionDetails } from "@/lib/sessionDetails";
import { PREVIEW_VIEW_ROLES, readSavedViewRole, resolveViewRoleAfterAuth } from "@/lib/viewRole";
import { submitShotValidity, fetchReviewQueue } from "@/lib/reviewActions";
import { Trash } from "lucide-react";
import ToastHost, { ToastItem, ToastVariant } from "@/components/dashboard/ToastHost";
import { alertDialog, confirmDialog } from "@/components/ui/confirm-dialog";
import { ErrorBoundary } from "@/components/error-boundary";
import { playCaptureSound, playSuccessSound, playNeutralSound, playErrorSound } from "@/lib/sound";
import { applyThemeClass, persistThemePref, readThemePref, ThemePref } from "@/lib/theme";

export default function DashboardPage() {
  const {
    activeSession,
    setActiveSession,
    setWsStatus,
    setShots,
    shots,
    addShot,
    setStatistics,
    setBaselineUrl,
    baselineUrl,
    setCurrentFrameUrl,
    setTargetDefinition,
    candidates,
    setCandidates,
    userRole,
    setUserRole,
    updateShot,
    user,
    isAuthenticated,
    authInitialized,
    setAuth,
    setAuthInitialized
  } = useStore();

  const [theme, setTheme] = useState<ThemePref>("system");
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    setIsMounted(true);
    // Kiosk preview restore (unchanged behavior): a signed-out visitor may
    // preview the three field workspaces. The saved value is a view
    // preference, not authorization; the developer (administrator) view is
    // deliberately not part of this pre-auth restore — it is restored after
    // the authoritative /auth/me answer below (Stage 4-N).
    const savedRole = readSavedViewRole();
    if (savedRole !== null && PREVIEW_VIEW_ROLES.includes(savedRole)) {
      setUserRole(savedRole);
    }
  }, [setUserRole]);

  // Auth init — restore session on load
  useEffect(() => {
    if (authInitialized) return;

    fetchMe().then((u) => {
      // null is the backend's explicit "no session" (401); anything else
      // here is a confirmed account.
      setAuth(u);
      setAuthInitialized(true);
      if (!u) {
        redirectToLogin();
      }
    }).catch((error) => {
      // Network failure, server restart or malformed payload — a failed
      // lookup, not an explicit sign-out answer. Keep auth state as-is
      // without falsely redirecting to /login during server reload.
      console.warn("Auth check failed; auth state kept as-is:", error);
    });
  }, [authInitialized, setAuth, setAuthInitialized]);

  // Restore/lock the workspace view once the authoritative /auth/me answer
  // is known (Stage 4-N): non-developers are locked to their real account
  // role (a saved preview can never override it), while a developer gets
  // the saved view back — including the administrator view, which the
  // pre-auth kiosk restore does not apply — defaulting to the developer
  // workspace. A failed/absent auth answer forces nothing.
  useEffect(() => {
    const resolved = resolveViewRoleAfterAuth(user?.role ?? null, readSavedViewRole());
    if (resolved !== null && userRole !== resolved) setUserRole(resolved);
  }, [user, userRole, setUserRole]);

  const handleLogout = useCallback(async () => {
    try {
      await logout();
    } catch (e) {
      console.warn("Logout request failed:", e);
    }
    setAuth(null);
    redirectToLogin();
  }, [setAuth]);

  // Session expiration watcher: intercept 401 API responses & monitor focus/interval
  useEffect(() => {
    const handleCheckSession = async () => {
      if (!authInitialized) return;
      try {
        const u = await fetchMe();
        if (!u) {
          redirectToLogin();
        } else if (u.id !== user?.id) {
          setAuth(u);
        }
      } catch {
        // Network offline / server transient error — don't treat as logout
      }
    };

    const handleFocus = () => {
      void handleCheckSession();
    };

    window.addEventListener("focus", handleFocus);
    const intervalId = window.setInterval(handleCheckSession, 60000);

    // Intercept 401 API responses
    const originalFetch = window.fetch;
    const interceptedFetch: typeof window.fetch = async (...args) => {
      const response = await originalFetch(...args);
      if (response.status === 401) {
        const input = args[0];
        const url = typeof input === "string" ? input : (input instanceof Request ? input.url : String(input));
        if (!url.includes("/auth/login") && !url.includes("/auth/signup") && !url.includes("/auth/me")) {
          redirectToLogin();
        }
      }
      return response;
    };
    window.fetch = interceptedFetch;

    return () => {
      window.removeEventListener("focus", handleFocus);
      window.clearInterval(intervalId);
      if (window.fetch === interceptedFetch) {
        window.fetch = originalFetch;
      }
    };
  }, [authInitialized, user, setAuth]);

    const [activeShooterCandidate, setActiveShooterCandidate] = useState<any | null>(null);
  const [instructorTab, setInstructorTab] = useState<"session" | "review">("session");
  const [adminTab, setAdminTab] = useState<AdminTab>("users");
  const [reviewShots, setReviewShots] = useState<Shot[]>([]);
  const [reviewQueueError, setReviewQueueError] = useState<string | null>(null);
  const [unitRosterError, setUnitRosterError] = useState(false);
  const [activeUnitShooters, setActiveUnitShooters] = useState<any[]>([]);
  const [laneStates, setLaneStates] = useState<{ [lane: number]: any }>({});

  // Toast + sound alert system
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const dismissToast = (id: number) => setToasts((prev) => prev.filter((t) => t.id !== id));
  const notify = (variant: ToastVariant, title: string, message?: string) => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev, { id, variant, title, message }]);
    if (variant === "success") playSuccessSound();
    else if (variant === "error") playErrorSound();
    else if (variant === "capture") playCaptureSound();
    else playNeutralSound();
  };

  // Initialize laneStates when activeUnitShooters or activeSession changes
  useEffect(() => {
    if (!activeSession) {
      setLaneStates({});
      return;
    }

    const saved = localStorage.getItem(`taris_lane_states_${activeSession.id}`) ?? localStorage.getItem(`pilss_lane_states_${activeSession.id}`);
    if (saved) {
      try {
        setLaneStates(JSON.parse(saved));
        return;
      } catch (e) {
        console.error("Failed to parse saved lane states:", e);
      }
    }

    if (activeUnitShooters.length === 0) return;

    const initialStates: { [lane: number]: any } = {};
    const laneGroups: { [lane: number]: any[] } = {};

    activeUnitShooters.forEach(s => {
      if (s.lane !== undefined && s.lane !== null) {
        if (!laneGroups[s.lane]) laneGroups[s.lane] = [];
        laneGroups[s.lane].push(s);
      }
    });

    Object.entries(laneGroups).forEach(([laneStr, shooters]) => {
      const laneNum = parseInt(laneStr);
      // Sort shooters deterministically by ID to assign Initial Shooter vs Buddy
      const sorted = [...shooters].sort((a, b) => a.id.localeCompare(b.id));
      initialStates[laneNum] = {
        lane: laneNum,
        shooterId: sorted[0]?.id || null,
        buddyId: sorted[1]?.id || null,
        round: 1,
        groupingStatus: "Not Started",
        applicationStatus: "Not Started",
        snapStatus: "Not Started",
        movingStatus: "Not Started",
        groupingStartedAt: null,
        groupingEndedAt: null,
        applicationStartedAt: null,
        applicationEndedAt: null,
        snapStartedAt: null,
        snapEndedAt: null,
        movingStartedAt: null,
        movingEndedAt: null
      };
    });

    setLaneStates(initialStates);
  }, [activeUnitShooters, activeSession]);

  // Persist laneStates changes to localStorage
  useEffect(() => {
    if (activeSession && Object.keys(laneStates).length > 0) {
      localStorage.setItem(`taris_lane_states_${activeSession.id}`, JSON.stringify(laneStates));
      localStorage.setItem(`pilss_lane_states_${activeSession.id}`, JSON.stringify(laneStates));
    }
  }, [laneStates, activeSession]);

  // Range control actions
  const handleStartGrouping = async (laneNum: number) => {
    const laneState = laneStates[laneNum];
    if (!laneState) return;

    if (laneState.applicationStatus === "Active" || laneState.snapStatus === "Active" || laneState.movingStatus === "Active") {
      void alertDialog({
        title: "Phase already active",
        description: "Cannot start Grouping while another phase is active.",
        tone: "warning",
      });
      return;
    }

    if (laneState.groupingStatus === "Completed") {
      const confirmReset = await confirmDialog({
        title: "Restart Grouping?",
        description: "Are you sure you want to restart the Grouping phase? This will reset the shot count progress for the current shooter.",
        confirmLabel: "Restart phase",
        tone: "warning",
      });
      if (!confirmReset) return;
    }

    addLog(`Lane ${laneNum.toString().padStart(2, "0")} started Grouping phase.`);
    setLaneStates(prev => ({
      ...prev,
      [laneNum]: {
        ...prev[laneNum],
        groupingStatus: "Active",
        groupingStartedAt: new Date().toISOString(),
        groupingEndedAt: null
      }
    }));
  };

  const handleEndGrouping = async (laneNum: number) => {
    const laneState = laneStates[laneNum];
    if (!laneState) return;

    const expectedCount = activeSession?.bullets_per_drill || 5;
    const phaseShots = shots.filter(
      s => s.lane === laneNum &&
           s.shooter_id === laneState.shooterId &&
           laneState.groupingStartedAt &&
           new Date(s.created_at).getTime() >= new Date(laneState.groupingStartedAt).getTime() &&
           s.is_valid
    );
    const detectedCount = phaseShots.length;

    if (detectedCount < expectedCount) {
      const diff = expectedCount - detectedCount;
      const confirmEnd = await confirmDialog({
        title: "Rounds not detected",
        description: `${diff} expected round${diff > 1 ? "s were" : " was"} not detected. Continue anyway?`,
        confirmLabel: "Continue anyway",
        tone: "warning",
      });
      if (!confirmEnd) return;
    }

    addLog(`Lane ${laneNum.toString().padStart(2, "0")} completed Grouping phase. Detected ${detectedCount}/${expectedCount} shots.`);
    setLaneStates(prev => ({
      ...prev,
      [laneNum]: {
        ...prev[laneNum],
        groupingStatus: "Completed",
        groupingEndedAt: new Date().toISOString()
      }
    }));
  };

  const handleStartApplication = async (laneNum: number) => {
    const laneState = laneStates[laneNum];
    if (!laneState) return;

    if (laneState.groupingStatus === "Active" || laneState.snapStatus === "Active" || laneState.movingStatus === "Active") {
      void alertDialog({
        title: "Phase already active",
        description: "Cannot start Application while another phase is active.",
        tone: "warning",
      });
      return;
    }

    if (laneState.applicationStatus === "Completed") {
      const confirmReset = await confirmDialog({
        title: "Restart Application?",
        description: "Are you sure you want to restart the Application phase? This will reset the shot count progress for the current shooter.",
        confirmLabel: "Restart phase",
        tone: "warning",
      });
      if (!confirmReset) return;
    }

    addLog(`Lane ${laneNum.toString().padStart(2, "0")} started Application phase.`);
    setLaneStates(prev => ({
      ...prev,
      [laneNum]: {
        ...prev[laneNum],
        applicationStatus: "Active",
        applicationStartedAt: new Date().toISOString(),
        applicationEndedAt: null
      }
    }));
  };

  const handleEndApplication = async (laneNum: number) => {
    const laneState = laneStates[laneNum];
    if (!laneState) return;

    const expectedCount = activeSession?.bullets_per_drill || 5;
    const phaseShots = shots.filter(
      s => s.lane === laneNum &&
           s.shooter_id === laneState.shooterId &&
           laneState.applicationStartedAt &&
           new Date(s.created_at).getTime() >= new Date(laneState.applicationStartedAt).getTime() &&
           s.is_valid
    );
    const detectedCount = phaseShots.length;

    if (detectedCount < expectedCount) {
      const diff = expectedCount - detectedCount;
      const confirmEnd = await confirmDialog({
        title: "Rounds not detected",
        description: `${diff} expected round${diff > 1 ? "s were" : " was"} not detected. Continue anyway?`,
        confirmLabel: "Continue anyway",
        tone: "warning",
      });
      if (!confirmEnd) return;
    }

    addLog(`Lane ${laneNum.toString().padStart(2, "0")} completed Application phase. Detected ${detectedCount}/${expectedCount} shots.`);
    setLaneStates(prev => ({
      ...prev,
      [laneNum]: {
        ...prev[laneNum],
        applicationStatus: "Completed",
        applicationEndedAt: new Date().toISOString()
      }
    }));
  };

  const handleStartSnap = async (laneNum: number) => {
    const laneState = laneStates[laneNum];
    if (!laneState) return;

    if (laneState.groupingStatus === "Active" || laneState.applicationStatus === "Active" || laneState.movingStatus === "Active") {
      void alertDialog({
        title: "Phase already active",
        description: "Cannot start Snap while another phase is active.",
        tone: "warning",
      });
      return;
    }

    if (laneState.snapStatus === "Completed") {
      const confirmReset = await confirmDialog({
        title: "Restart Snap?",
        description: "Are you sure you want to restart the Snap phase? This will reset the shot count progress for the current shooter.",
        confirmLabel: "Restart phase",
        tone: "warning",
      });
      if (!confirmReset) return;
    }

    addLog(`Lane ${laneNum.toString().padStart(2, "0")} started Snap phase.`);
    setLaneStates(prev => ({
      ...prev,
      [laneNum]: {
        ...prev[laneNum],
        snapStatus: "Active",
        snapStartedAt: new Date().toISOString(),
        snapEndedAt: null
      }
    }));
  };

  const handleEndSnap = async (laneNum: number) => {
    const laneState = laneStates[laneNum];
    if (!laneState) return;

    const expectedCount = activeSession?.bullets_per_drill || 5;
    const phaseShots = shots.filter(
      s => s.lane === laneNum &&
           s.shooter_id === laneState.shooterId &&
           laneState.snapStartedAt &&
           new Date(s.created_at).getTime() >= new Date(laneState.snapStartedAt).getTime() &&
           s.is_valid
    );
    const detectedCount = phaseShots.length;

    if (detectedCount < expectedCount) {
      const diff = expectedCount - detectedCount;
      const confirmEnd = await confirmDialog({
        title: "Rounds not detected",
        description: `${diff} expected round${diff > 1 ? "s were" : " was"} not detected. Continue anyway?`,
        confirmLabel: "Continue anyway",
        tone: "warning",
      });
      if (!confirmEnd) return;
    }

    addLog(`Lane ${laneNum.toString().padStart(2, "0")} completed Snap phase. Detected ${detectedCount}/${expectedCount} shots.`);
    setLaneStates(prev => ({
      ...prev,
      [laneNum]: {
        ...prev[laneNum],
        snapStatus: "Completed",
        snapEndedAt: new Date().toISOString()
      }
    }));
  };

  const handleStartMoving = async (laneNum: number) => {
    const laneState = laneStates[laneNum];
    if (!laneState) return;

    if (laneState.groupingStatus === "Active" || laneState.applicationStatus === "Active" || laneState.snapStatus === "Active") {
      void alertDialog({
        title: "Phase already active",
        description: "Cannot start Moving while another phase is active.",
        tone: "warning",
      });
      return;
    }

    if (laneState.movingStatus === "Completed") {
      const confirmReset = await confirmDialog({
        title: "Restart Moving?",
        description: "Are you sure you want to restart the Moving phase? This will reset the shot count progress for the current shooter.",
        confirmLabel: "Restart phase",
        tone: "warning",
      });
      if (!confirmReset) return;
    }

    addLog(`Lane ${laneNum.toString().padStart(2, "0")} started Moving phase.`);
    setLaneStates(prev => ({
      ...prev,
      [laneNum]: {
        ...prev[laneNum],
        movingStatus: "Active",
        movingStartedAt: new Date().toISOString(),
        movingEndedAt: null
      }
    }));
  };

  const handleEndMoving = async (laneNum: number) => {
    const laneState = laneStates[laneNum];
    if (!laneState) return;

    const expectedCount = activeSession?.bullets_per_drill || 5;
    const phaseShots = shots.filter(
      s => s.lane === laneNum &&
           s.shooter_id === laneState.shooterId &&
           laneState.movingStartedAt &&
           new Date(s.created_at).getTime() >= new Date(laneState.movingStartedAt).getTime() &&
           s.is_valid
    );
    const detectedCount = phaseShots.length;

    if (detectedCount < expectedCount) {
      const diff = expectedCount - detectedCount;
      const confirmEnd = await confirmDialog({
        title: "Rounds not detected",
        description: `${diff} expected round${diff > 1 ? "s were" : " was"} not detected. Continue anyway?`,
        confirmLabel: "Continue anyway",
        tone: "warning",
      });
      if (!confirmEnd) return;
    }

    addLog(`Lane ${laneNum.toString().padStart(2, "0")} completed Moving phase. Detected ${detectedCount}/${expectedCount} shots.`);
    setLaneStates(prev => ({
      ...prev,
      [laneNum]: {
        ...prev[laneNum],
        movingStatus: "Completed",
        movingEndedAt: new Date().toISOString()
      }
    }));
  };

  const handleSwapRoles = (laneNum: number) => {
    const laneState = laneStates[laneNum];
    if (!laneState) return;

    const shooterObj = activeUnitShooters.find(s => s.id === laneState.shooterId);
    const buddyObj = activeUnitShooters.find(s => s.id === laneState.buddyId);
    const shooterName = shooterObj ? shooterObj.name : `Shooter ${laneState.shooterId}`;
    const buddyName = buddyObj ? buddyObj.name : `Shooter ${laneState.buddyId}`;

    addLog(`Lane ${laneNum.toString().padStart(2, "0")} swapped roles: ${buddyName} is now the Shooter (Round ${laneState.round + 1}).`);

    setLaneStates(prev => {
      const current = prev[laneNum];
      return {
        ...prev,
        [laneNum]: {
          ...current,
          shooterId: current.buddyId,
          buddyId: current.shooterId,
          round: current.round + 1,
          groupingStatus: "Not Started",
          applicationStatus: "Not Started",
          snapStatus: "Not Started",
          movingStatus: "Not Started",
          groupingStartedAt: null,
          groupingEndedAt: null,
          applicationStartedAt: null,
          applicationEndedAt: null,
          snapStartedAt: null,
          snapEndedAt: null,
          movingStartedAt: null,
          movingEndedAt: null
        }
      };
    });
  };

  useEffect(() => {
    setTheme(readThemePref());
  }, []);

  // Single writer for the dashboard route: applies stored/OS TARIS mode
  // and follows OS changes live while SYSTEM is selected. The layout
  // boot (theme-init) covers first paint on every route.
  useEffect(() => {
    return applyThemeClass(theme);
  }, [theme]);

  const toggleTheme = () => {
    const order: ThemePref[] = ["dark", "light", "system"];
    const nextTheme = order[(order.indexOf(theme) + 1) % order.length];
    setTheme(nextTheme);
    persistThemePref(nextTheme);
  };

  useEffect(() => {
    const fetchShooters = async () => {
      // Stage 4-A: no fabricated roster. Without a session (or without a
      // unit number) there are no real unit shooters to show, and a
      // failed request is surfaced as a failure — never replaced with
      // mock people.
      if (!activeSession?.unit_number) {
        setActiveUnitShooters([]);
        setUnitRosterError(false);
        return;
      }
      try {
        let res = await fetch(`${BACKEND_URL}/api/v1/units/shooters?unit_number=${encodeURIComponent(activeSession.unit_number)}`, { credentials: "include" });
        if (!res.ok) {
          res = await fetch(`${BACKEND_URL}/api/v1/units/${encodeURIComponent(activeSession.unit_number)}/shooters`, { credentials: "include" });
        }
        if (!res.ok) {
          setActiveUnitShooters([]);
          setUnitRosterError(true);
          return;
        }
        const list: any[] = await res.json();
        setActiveUnitShooters(list);
        setUnitRosterError(false);
        // Default the monitored shooter to the first real roster entry;
        // keep an existing selection. Never invent a candidate identity.
        setActiveShooterCandidate((prev: any) => prev || (list.length > 0 ? list[0] : null));
      } catch (err) {
        console.error("Failed to fetch active unit shooters:", err);
        setActiveUnitShooters([]);
        setUnitRosterError(true);
      }
    };
    fetchShooters();
  }, [activeSession?.unit_number, shots.length]);

  const handleCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      addLog(`Uploading shooters CSV "${file.name}"...`);
      const formData = new FormData();
      formData.append("file", file);

      const res = await fetch(`${BACKEND_URL}/api/v1/units/upload-csv`, {
        credentials: "include",
        method: "POST",
        body: formData
      });

      if (res.ok) {
        const data = await res.json();
        addLog(`Import success: ${data.message}`);
        void alertDialog({
          title: "CSV import complete",
          description: data.message,
          tone: "success",
        });
        
        if (activeSession?.unit_number) {
          const shooterRes = await fetch(`${BACKEND_URL}/api/v1/units/shooters?unit_number=${encodeURIComponent(activeSession.unit_number)}`, { credentials: "include" });
          if (shooterRes.ok) {
            const shooterData = await shooterRes.json();
            setActiveUnitShooters(shooterData);
          }
        }
      } else {
        const errData = await res.json();
        addLog(`CSV Import failed: ${errData.detail || "Unknown error"}`);
        void alertDialog({
          title: "CSV import failed",
          description: errData.detail || "Unknown error",
          tone: "danger",
        });
      }
    } catch (err) {
      console.error("Failed to upload CSV:", err);
      addLog(`CSV Import error: Connection failed`);
      void alertDialog({
        title: "Connection failed",
        description: "The CSV could not be uploaded because the TARIS workstation was unreachable.",
        tone: "danger",
      });
    } finally {
      e.target.value = "";
    }
  };

  // Helper for weapon type display
  const getWeaponType = (caliber: number | undefined | null): string => {
    if (!caliber) return "N/A";
    if (caliber === 5.56) return "Rifle (5.56mm)";
    if (caliber === 7.62) return "Rifle (7.62mm)";
    if (caliber === 9) return "Pistol (9mm)";
    return `${caliber}mm`;
  };

  // Target-number extraction uses the shared store helper
  // (`@/store/mockData`): it carries the P001–P010 lane mapping and a
  // correctly escaped trailing-number/letter regex. The previous local copy
  // had a double-escaped pattern (`/(\\d+|[A-Z])$/i`) that never matched
  // digits, silently mapping every P-series shooter to "All".

  // Mobile stats configuration loading from localStorage
  const [pointAllocations, setPointAllocations] = useState<{ [key: number]: number }>({
    10: 10, 9: 9, 8: 8, 7: 7, 6: 6, 5: 5, 4: 4, 3: 3, 2: 2, 1: 1, 0: 0
  });
  const [scoreMultiplier, setScoreMultiplier] = useState<number>(1.0);

  useEffect(() => {
    const savedAllocations = localStorage.getItem("taris_point_allocations") ?? localStorage.getItem("pilss_point_allocations");
    const savedMultiplier = localStorage.getItem("taris_score_multiplier") ?? localStorage.getItem("pilss_score_multiplier");
    if (savedAllocations) {
      try {
        setPointAllocations(JSON.parse(savedAllocations));
      } catch (e) {}
    }
    if (savedMultiplier) {
      setScoreMultiplier(parseFloat(savedMultiplier) || 1.0);
    }
  }, [shots]);

  const getShooterShotsMobile = () => {
    if (!activeSession) return [];
    const actualShots = (() => {
      if (!activeShooterCandidate) return shots;
      const targetNum = getTargetNumber(activeShooterCandidate);
      if (shots.some(s => s.shooter_id)) {
        return shots.filter(s => s.shooter_id === activeShooterCandidate.id);
      }
      if (targetNum === "1") {
        return shots.filter(s => s.shot_number % 3 === 1);
      } else if (targetNum === "2") {
        return shots.filter(s => s.shot_number % 3 === 2);
      } else if (targetNum === "3") {
        return shots.filter(s => s.shot_number % 3 === 0);
      }
      return shots;
    })();

    if (actualShots.length === 0 && (userRole === "shooter" || activeShooterCandidate !== null)) {
      const shooterId = activeShooterCandidate ? activeShooterCandidate.id : "shooter-01";
      return getDeterministicMockShots(activeSession.id, shooterId);
    }
    return actualShots;
  };

  const mobileShots = getShooterShotsMobile();
  const mobileValidShots = mobileShots.filter((s) => s.is_valid);
  const mobileMissedShots = mobileValidShots.filter(
    (s) => s.score === 0 || s.score === null || s.score === undefined
  ).length;

  const getMobileGroupingDistanceMm = (): number => {
    if (mobileValidShots.length < 2) return 0;
    let maxDist = 0;
    for (let i = 0; i < mobileValidShots.length; i++) {
      for (let j = i + 1; j < mobileValidShots.length; j++) {
        const dx = (mobileValidShots[i].x_calibrated || 0) - (mobileValidShots[j].x_calibrated || 0);
        const dy = (mobileValidShots[i].y_calibrated || 0) - (mobileValidShots[j].y_calibrated || 0);
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist > maxDist) {
          maxDist = dist;
        }
      }
    }
    return maxDist;
  };

  const mobileGroupingMm = getMobileGroupingDistanceMm();
  const mobileGroupingInches = mobileGroupingMm / 25.4;

  const getMobileAllocatedPoints = (zoneScore: number | null | undefined): number => {
    if (zoneScore === null || zoneScore === undefined) return 0;
    const basePoints = pointAllocations[zoneScore] !== undefined ? pointAllocations[zoneScore] : zoneScore;
    return parseFloat((basePoints * scoreMultiplier).toFixed(2));
  };

  const mobileTotalScore = mobileValidShots.reduce(
    (sum, s) => sum + getMobileAllocatedPoints(s.score),
    0
  );



  const fetchReviewShots = async () => {
    // Stage 4-A: the queue failure is a visible state, not a silent
    // console line — the review tab shows the error and a retry control.
    const result = await fetchReviewQueue();
    if (result.ok) {
      setReviewShots(result.shots);
      setReviewQueueError(null);
    } else {
      setReviewQueueError(
        result.status === null
          ? "The review queue could not be reached (network error)."
          : `The review queue request failed (server returned ${result.status}).`
      );
    }
  };

  const handleApproveReviewShot = async (shot: Shot) => {
    // Stage 4-A: approve now sends the only server-verified review
    // transition — `is_valid: true` (the old `boundary_status` payload was
    // ignored by the backend, so it always "succeeded" invisibly: D2).
    // The UI never claims more than the actual request/response establish.
    const outcome = await submitShotValidity(shot.id, true);
    if (!outcome.ok) {
      notify(
        "error",
        `Shot #${shot.shot_number} was not approved`,
        outcome.status === null
          ? "The workstation could not be reached (network error)."
          : `The server rejected the request (HTTP ${outcome.status}).`
      );
      addLog(
        `Review approval failed for shot #${shot.shot_number}` +
          (outcome.status !== null ? ` (HTTP ${outcome.status}).` : " (network error).")
      );
      return;
    }

    addLog(`Approved shot #${shot.shot_number} — reinstated as valid on the server.`);
    if (activeSession && shot.session_id === activeSession.id) {
      setShots(
        useStore.getState().shots.map((s) => (s.id === shot.id ? { ...s, is_valid: true } : s))
      );
    }

    // Re-read the queue so the message reflects what the server actually
    // returns afterwards (it decides whether the shot leaves the queue).
    const after = await fetchReviewQueue();
    if (!after.ok) {
      setReviewQueueError(
        after.status === null
          ? "The review queue could not be reached (network error)."
          : `The review queue request failed (server returned ${after.status}).`
      );
      notify(
        "success",
        `Shot #${shot.shot_number} approved`,
        "The queue could not be refreshed to confirm removal."
      );
      return;
    }
    setReviewQueueError(null);
    setReviewShots(after.shots);
    if (after.shots.some((s) => s.id === shot.id)) {
      notify(
        "info",
        `Shot #${shot.shot_number} approved`,
        "It still appears in the review queue — queue removal is decided by the backend review filter."
      );
    } else {
      notify("success", `Shot #${shot.shot_number} approved`, "Removed from the review queue.");
    }
  };

  const handleExcludeReviewShot = (shot: Shot) => {
    // Stage 4-A: deliberately NOT wired to the UI. With today's backend
    // filter, `is_valid: false` keeps the shot in the queue (D3), so
    // "Exclude" cannot honestly succeed — the control is rendered
    // disabled, and this guard keeps that invariant if it is re-enabled
    // in Stage 4-B.
    notify(
      "info",
      "Exclude is unavailable",
      `Shot #${shot.shot_number} was not changed — excluding a shot needs backend review-state support (planned).`
    );
  };

  const handleViewReviewShot = (shot: Shot) => {
    if (activeSession && shot.session_id === activeSession.id) {
      // Stage 4-A: only a real roster shooter is selected for monitoring;
      // the previous mock candidate fallback was removed. With no real
      // roster the live view opens without a monitored shooter.
      setInstructorTab("session");
      const firstRealShooter = (activeUnitShooters || [])[0];
      if (firstRealShooter) {
        setActiveShooterCandidate(firstRealShooter);
      } else {
        addLog("No shooter roster is available to monitor; showing the live session view.");
      }
      return;
    }
    addLog(`Warning: Shot #${shot.shot_number} belongs to session ${shot.session_id.slice(0, 8)} which is not currently active; it cannot be shown on the live target.`);
    notify(
      "info",
      `Shot #${shot.shot_number} is from another session`,
      "Only shots from the active session can be shown on the live target."
    );
  };

  useEffect(() => {
    if (userRole === "instructor") {
      fetchReviewShots();
    }
  }, [userRole, instructorTab, shots.length]);

  const [newSessionName, setNewSessionName] = useState("");
  const [newSessionTargetType, setNewSessionTargetType] = useState("bp_target_lab");
  const [newSessionBulletCaliber, setNewSessionBulletCaliber] = useState(5.56);
  const [newSessionRange, setNewSessionRange] = useState("100m");
  const [newSessionDrillType, setNewSessionDrillType] = useState("stationary");
  const [newSessionBulletsPerDrill, setNewSessionBulletsPerDrill] = useState<number>(5);
  const [newSessionUnitNumber, setNewSessionUnitNumber] = useState("");
  const [newSessionDate, setNewSessionDate] = useState("");
  const [targetDefinitions, setTargetDefinitions] = useState<any[]>([]);
  const [showCreateModal, setShowCreateModal] = useState(false);

  // Shell state that used to be interleaved with the New Session wizard
  // states; still page-owned. The wizard draft fields above remain here:
  // handleCreateSession (kept, currently unreferenced) and the mount-time
  // date default still read/write them, and NewSessionWizard receives them
  // as controlled props.
  const [dashboardRefreshing, setDashboardRefreshing] = useState(false);
  const dashboardRefreshingRef = useRef(false);
  const [aiVerifierEnabled, setAiVerifierEnabled] = useState(false);
  const [sessionDetailsTab, setSessionDetailsTab] = useState<"shots" | "candidates" | "stats">("stats");
  const [showCameraControls, setShowCameraControls] = useState(false);
  const [registrationMode, setRegistrationMode] = useState<"apriltag" | "tagless_sift">(() => {
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem("taris_registration_mode");
      if (saved === "tagless_sift" || saved === "apriltag") return saved;
    }
    return "tagless_sift";
  });

  const handleSetRegistrationMode = async (mode: "apriltag" | "tagless_sift") => {
    setRegistrationMode(mode);
    if (typeof window !== "undefined") {
      localStorage.setItem("taris_registration_mode", mode);
    }
    try {
      await fetch(`${BACKEND_URL}/api/v1/pipeline/config`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ registration_mode: mode })
      });
      addLog(`Registration mode updated to: ${mode === "apriltag" ? "Tag Homography (AprilTag)" : "Force SIFT Homography (Tagless)"}`);
      notify("info", "Registration Mode Updated", mode === "apriltag" ? "Switched to AprilTag Fiducials" : "Switched to Forced Tagless SIFT");
    } catch (e) {
      console.warn("Could not sync registration mode to backend config:", e);
    }
  };

  
  // Custom Target creation states
  const [showCreateTargetModal, setShowCreateTargetModal] = useState(false);
  const [showManageTargetsModal, setShowManageTargetsModal] = useState(false);
  const [customTargetName, setCustomTargetName] = useState("");
  const [customTargetWidth, setCustomTargetWidth] = useState(80.0);
  const [customTargetHeight, setCustomTargetHeight] = useState(80.0);
  const [customTargetDecimalScoring, setCustomTargetDecimalScoring] = useState(true);
  const [customTargetRingSpacing, setCustomTargetRingSpacing] = useState(2.5);
  const [customTargetCalibers, setCustomTargetCalibers] = useState<string[]>(["5.56", "7.62", "9.0"]);
  const [customTargetRings, setCustomTargetRings] = useState<{ value: number; outer_radius_mm: number }[]>([
    { value: 10, outer_radius_mm: 2.5 },
    { value: 9, outer_radius_mm: 5.0 },
    { value: 8, outer_radius_mm: 7.5 },
    { value: 7, outer_radius_mm: 10.0 },
    { value: 6, outer_radius_mm: 12.5 },
    { value: 5, outer_radius_mm: 15.0 },
    { value: 4, outer_radius_mm: 17.5 },
    { value: 3, outer_radius_mm: 20.0 },
    { value: 2, outer_radius_mm: 22.5 },
    { value: 1, outer_radius_mm: 25.0 }
  ]);
  const [customTargetPreviewBase64, setCustomTargetPreviewBase64] = useState<string | null>(null);
  const [customTargetType, setCustomTargetType] = useState<"circular" | "rectangular">("rectangular");
  const [customTargetTagSizeMm, setCustomTargetTagSizeMm] = useState(50.0);
  const [customTargetTagMarginMm, setCustomTargetTagMarginMm] = useState(20.0);
  const [customTargetRegions, setCustomTargetRegions] = useState<{ id: number; name: string; value: number; x_min_mm: number; y_min_mm: number; x_max_mm: number; y_max_mm: number }[]>([
    { id: 1, name: "Outer Torso", value: 4, x_min_mm: 40.0, y_min_mm: 42.5, x_max_mm: 540.0, y_max_mm: 842.5 },
    { id: 2, name: "Inner Center", value: 5, x_min_mm: 190.0, y_min_mm: 292.5, x_max_mm: 390.0, y_max_mm: 592.5 }
  ]);
  const [isDraggingCenter, setIsDraggingCenter] = useState(false);
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [dragCurrent, setDragCurrent] = useState<{ x: number; y: number } | null>(null);
  const [circularCenterMm, setCircularCenterMm] = useState<{ x: number; y: number }>({ x: 40.0, y: 40.0 });
  const [hoverMm, setHoverMm] = useState<{ x: number; y: number } | null>(null);
  const [selectedZoneId, setSelectedZoneId] = useState<number | null>(null);
  const [selectedRingIdx, setSelectedRingIdx] = useState<number | null>(null);

  const [isUploadingBaseline, setIsUploadingBaseline] = useState(false);
  const [isDetecting, setIsDetecting] = useState(false);
  const [logs, setLogs] = useState<string[]>([]);
  
  // Camera Integration states
  const [cameraSource, setCameraSource] = useState("0");
  const [cameraResolution, setCameraResolution] = useState("native");
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [isCalibrating, setIsCalibrating] = useState(false);
  const [zoomFactor, setZoomFactor] = useState(1.0);
  const [isCapturingBeforeFire, setIsCapturingBeforeFire] = useState(false);
  const [cameraOnline, setCameraOnline] = useState(false);
  const [pingCooldown, setPingCooldown] = useState(0);

  // Persistent Lane -> Camera source mapping states
  const [cameraMappings, setCameraMappings] = useState<{ [lane: number]: string }>({});
  const [cameraMappingsError, setCameraMappingsError] = useState(false);
  const [selectedLane, setSelectedLane] = useState<number>(1);
  const [isTestingConnection, setIsTestingConnection] = useState(false);
  const [isSavingMapping, setIsSavingMapping] = useState(false);

  const fetchCameraMappings = async () => {
    try {
      const res = await fetch(`${BACKEND_URL}/api/v1/camera/mappings`, { credentials: "include" });
      if (res.ok) {
        const data = await res.json();
        const mappingObj: { [lane: number]: string } = {};
        data.forEach((m: any) => {
          mappingObj[m.lane_id] = m.camera_source;
        });
        setCameraMappings(mappingObj);
        setCameraMappingsError(false);
      } else {
        // Stage 4-A: an unavailable mappings list reads as unavailable —
        // it is never shown as "nothing configured".
        setCameraMappingsError(true);
      }
    } catch (e) {
      console.error("Failed to fetch camera mappings:", e);
      setCameraMappingsError(true);
    }
  };

  useEffect(() => {
    fetchCameraMappings();
  }, []);

  useEffect(() => {
    const mapped = cameraMappings[selectedLane];
    if (mapped !== undefined) {
      setCameraSource(mapped);
    } else {
      setCameraSource("0");
    }
  }, [selectedLane, cameraMappings]);

  const handleSelectLane = (laneNum: number) => {
    setSelectedLane(laneNum);
    const mappedSource = cameraMappings[laneNum] || "0";
    setCameraSource(mappedSource);
    addLog(`Selected Lane ${laneNum}. Loaded camera source: "${mappedSource}"`);
  };

  const handleTestConnection = async (source: string) => {
    setIsTestingConnection(true);
    addLog(`Testing connection to camera source: "${source}"...`);
    try {
      const res = await fetch(`${BACKEND_URL}/api/v1/camera/test-connection?source=${encodeURIComponent(source)}`, { credentials: "include", method: "POST" });
      const data = await res.json();
      if (data.success) {
        addLog(`✅ Connection test successful: ${data.message}`);
        void alertDialog({
          title: "Camera connection OK",
          description: data.message,
          tone: "success",
        });
      } else {
        addLog(`❌ Connection test failed: ${data.message}`);
        void alertDialog({
          title: "Camera connection failed",
          description: data.message,
          tone: "danger",
        });
      }
    } catch (err) {
      addLog(`❌ Error testing camera connection.`);
      void alertDialog({
        title: "Camera connection failed",
        description: "The connection test could not reach the camera service.",
        tone: "danger",
      });
    } finally {
      setIsTestingConnection(false);
    }
  };

  const handleSaveCameraMapping = async (laneId: number, source: string) => {
    setIsSavingMapping(true);
    addLog(`Verifying and saving camera mapping for Lane ${laneId} -> "${source}"...`);
    try {
      const res = await fetch(`${BACKEND_URL}/api/v1/camera/mappings`, {
        credentials: "include",
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lane_id: laneId, camera_source: source })
      });
      if (res.ok) {
        addLog(`✅ Camera mapping saved successfully for Lane ${laneId}.`);
        void alertDialog({
          title: "Camera mapping saved",
          description: `Lane ${laneId} now uses "${source}".`,
          tone: "success",
        });
        fetchCameraMappings(); // Refresh mappings list
      } else {
        const errData = await res.json();
        addLog(`❌ Failed to save camera mapping: ${errData.detail || "Server validation error"}`);
        void alertDialog({
          title: "Camera mapping not saved",
          description: errData.detail || "The server rejected the camera verification.",
          tone: "danger",
        });
      }
    } catch (err) {
      addLog("❌ Error saving camera mapping.");
      void alertDialog({
        title: "Camera mapping not saved",
        description: "The TARIS workstation could not be reached while saving the camera mapping.",
        tone: "danger",
      });
    } finally {
      setIsSavingMapping(false);
    }
  };

  const checkCameraStatus = async () => {
    try {
      const res = await fetch(`${BACKEND_URL}/api/v1/camera/ping`, { credentials: "include" });
      if (res.ok) {
        const data = await res.json();
        setCameraOnline(data.online);
        setIsCameraActive(data.online);
      }
    } catch (e) {
      console.error("Failed to ping camera:", e);
      setCameraOnline(false);
      setIsCameraActive(false);
    }
  };

  const handlePingCamera = async () => {
    if (pingCooldown > 0) return;
    await checkCameraStatus();
    setPingCooldown(15);
  };

  // Drops the displayed session and every session-scoped view resource after
  // a confirmed close — locally through the close request, or remotely
  // through a SESSION_CLOSED event from another workstation. In-flight
  // detail loads are invalidated first so a late response can never
  // resurrect the closed session's shots/statistics (Stage 4-N).
  const applyConfirmedSessionClose = () => {
    sessionDetailsGuard().begin();
    setActiveSession(null);
    setBaselineUrl(null);
    setCurrentFrameUrl(null);
    setShots([]);
    setCandidates([]);
    setStatistics({
      total_shots: 0,
      average_diameter_px: 0.0,
      largest_diameter_px: 0.0,
      smallest_diameter_px: 0.0,
      last_shot_time: null,
      session_status: "inactive",
      camera_status: isCameraActive ? "online" : "offline"
    });
  };

  // Session switch / "no active session" reset (Stage 4-N): the displayed
  // session's shots, statistics, baseline and frame are dropped before a
  // different session's guarded details load, so the previous session's
  // data can never render as belonging to the new one. If that detail load
  // then fails, this cleared state stays with an honest log — never the
  // previous session's data. The camera status is workstation state, not
  // session data, so its current value is kept.
  const resetSessionScopedViewState = (sessionStatus: string) => {
    setBaselineUrl(null);
    setCurrentFrameUrl(null);
    setShots([]);
    setCandidates([]);
    setStatistics({
      total_shots: 0,
      average_diameter_px: 0.0,
      largest_diameter_px: 0.0,
      smallest_diameter_px: 0.0,
      last_shot_time: null,
      session_status: sessionStatus,
      camera_status: useStore.getState().statistics.camera_status
    });
  };

  const handleCloseSession = async () => {
    if (!activeSession) return;
    const sessionIdToClose = activeSession.id;
    addLog(`Closing session ${sessionIdToClose.slice(0, 8)}...`);
    // The close request outcome decides whether the workspace may clear:
    // clearing on an unconfirmed close silently discarded a live session's
    // shots/statistics. A failure keeps the session state and surfaces the
    // reason (Stage 4-M).
    const outcome = await closeSessionRequest(sessionIdToClose);
    if (!outcome.ok) {
      const reason =
        outcome.status === null
          ? "The workstation could not be reached."
          : `The server rejected the request (HTTP ${outcome.status}).`;
      addLog(`Failed to close session. ${reason}`);
      notify("error", "Session was not closed", reason);
      return;
    }
    addLog("Session closed successfully.");
    applyConfirmedSessionClose();
  };

  // Cooldown timer effect
  useEffect(() => {
    if (pingCooldown <= 0) return;
    const timer = setInterval(() => {
      setPingCooldown((prev) => prev - 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [pingCooldown]);

  // Initial status check
  useEffect(() => {
    checkCameraStatus();
  }, [isCameraActive]);


  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimeoutRef = useRef<number | null>(null);

  // Helper to append log lines
  const addLog = (message: string) => {
    const time = new Date().toLocaleTimeString();
    setLogs((prev) => [`[${time}] ${message}`, ...prev.slice(0, 20)]);
  };

  const withCacheBuster = (filePath: string) => {
    const separator = filePath.includes("?") ? "&" : "?";
    return `${filePath}${separator}v=${Date.now()}`;
  };

  const syncTargetsFromServer = async () => {
    try {
      const res = await fetch(`${BACKEND_URL}/api/v1/targets`, { credentials: "include" });
      if (res.ok) {
        const data = await res.json();
        setTargetDefinitions(data);
      }
    } catch (err) {
      console.error("Failed to load target definitions:", err);
    }
  };

  // Fetch target config details
  const fetchTargetDefinition = async (targetType: string) => {
    try {
      const res = await fetch(`${BACKEND_URL}/api/v1/targets/${targetType}`, { credentials: "include" });
      if (res.ok) {
        const data = await res.json();
        setTargetDefinition(data);
      }
    } catch (e) {
      console.error("Failed to load target definition", e);
    }
  };

  // Stage 4-K: single active-session discovery path shared by the mount
  // bootstrap and the header refresh, so endpoint use, parsing, failure/empty
  // logging and session-detail loading stay identical (see
  // src/lib/activeSession.ts for the /sessions/active/all workaround). The
  // latest-only guard guarantees an older overlapping response can never
  // overwrite a newer result; a failed request never clears or invents a
  // session.
  const sessionDiscoveryGuardRef = useRef<LatestOnlyGuard | null>(null);
  const sessionDiscoveryGuard = (): LatestOnlyGuard => {
    if (sessionDiscoveryGuardRef.current === null) {
      sessionDiscoveryGuardRef.current = createLatestOnlyGuard();
    }
    return sessionDiscoveryGuardRef.current;
  };

  // Latest-only gate for session-detail loads (shots/statistics/baseline):
  // a newer load, a close, a newly created/activated session or a cleared
  // workspace invalidates every earlier load, so a late response can never
  // overwrite newer session state (Stage 4-N).
  const sessionDetailsGuardRef = useRef<LatestOnlyGuard | null>(null);
  const sessionDetailsGuard = (): LatestOnlyGuard => {
    if (sessionDetailsGuardRef.current === null) {
      sessionDetailsGuardRef.current = createLatestOnlyGuard();
    }
    return sessionDetailsGuardRef.current;
  };

  const applyActiveSessionDiscovery = async (source: "startup" | "refresh") => {
    const guard = sessionDiscoveryGuard();
    const token = guard.begin();
    const { ok, sessions, error } = await fetchActiveSessions();
    if (!guard.isCurrent(token)) {
      // A newer discovery started after this one; applying now would
      // overwrite its newer result with older data.
      addLog("Ignoring an outdated active-session response from an earlier request.");
      return;
    }
    if (!ok) {
      addLog(
        source === "startup"
          ? `Could not check for an active session: ${error}`
          : `Dashboard refresh failed: ${error}`
      );
      return;
    }
    const session: Session | null = sessions[0] ?? null;
    const displayedSessionId = useStore.getState().activeSession?.id ?? null;
    if (session) {
      if (displayedSessionId !== session.id) {
        // A different session is now displayed (or none was): drop the
        // previous session's view resources before the guarded detail load
        // so they can never render as the new session's data (Stage 4-N).
        resetSessionScopedViewState(session.status);
        if (displayedSessionId !== null) {
          addLog("Session changed; the previous session's shots, statistics and baseline were cleared.");
        }
      }
      setActiveSession(session);
      await fetchSessionDetails(session.id);
      await fetchTargetDefinition(session.target_type);
      addLog(
        source === "startup"
          ? `Found active session: "${session.name}"`
          : `Dashboard refreshed: "${session.name}"`
      );
    } else {
      // Authoritative "no active session": invalidate any in-flight detail
      // load and, when a session was on screen, drop its resources exactly
      // like a confirmed close (Stage 4-N).
      sessionDetailsGuard().begin();
      if (displayedSessionId !== null) {
        resetSessionScopedViewState("inactive");
        addLog("The displayed session is no longer active; its shots, statistics and baseline were cleared.");
      }
      setActiveSession(null);
      addLog(
        source === "startup"
          ? "No active session detected. Awaiting configuration..."
          : "Dashboard refreshed: no active session."
      );
    }
  };

  useEffect(() => {
    setCircularCenterMm({
      x: customTargetWidth / 2,
      y: customTargetHeight / 2
    });
  }, [customTargetWidth, customTargetHeight]);

  // Load target definitions list and active session on mount
  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const roleParam = params.get("role");
      if (roleParam === "shooter" || roleParam === "instructor" || roleParam === "technician") {
        setUserRole(roleParam);
      }
    }

    const now = new Date();
    const tzOffset = now.getTimezoneOffset() * 60000;
    setNewSessionDate(new Date(now.getTime() - tzOffset).toISOString().slice(0, 16));

    syncTargetsFromServer();

    async function loadAiVerifierStatus() {
      try {
        const res = await fetch(`${BACKEND_URL}/api/v1/config/ai-verifier`, { credentials: "include" });
        if (res.ok) {
          const data = await res.json();
          setAiVerifierEnabled(data.enabled);
        }
      } catch (err) {
        console.error("Failed to load AI verifier status:", err);
      }
    }
    loadAiVerifierStatus();

    async function initSession() {
      addLog("Initializing TARIS...");
      try {
        // Startup bootstrap through the shared discovery routine above
        // (Stage 4-K): a failed or malformed check is logged with its reason
        // and is never presented as "no active session".
        await applyActiveSessionDiscovery("startup");
      } catch (error) {
        addLog("Error connecting to backend API. Ensure Uvicorn server is running on port 8000.");
        console.error("Session init failed:", error);
      }
    }
    initSession();
    
    return () => {
      if (wsRef.current) wsRef.current.close();
      if (reconnectTimeoutRef.current) clearTimeout(reconnectTimeoutRef.current);
    };
  }, []);

  // 2. Fetch shots and image baseline info
  // Header refresh action: re-fetches the authoritative dashboard state
  // (active session + details + target) through the shared discovery routine
  // above (Stage 4-K). Guarded by ref so rapid clicks cannot pile up
  // requests; unrelated UI state is untouched.
  const refreshDashboard = async () => {
    if (dashboardRefreshingRef.current) return;
    dashboardRefreshingRef.current = true;
    setDashboardRefreshing(true);
    try {
      addLog("Refreshing dashboard…");
      await applyActiveSessionDiscovery("refresh");
    } catch {
      addLog("Dashboard refresh failed: unexpected client error.");
    } finally {
      dashboardRefreshingRef.current = false;
      setDashboardRefreshing(false);
    }
  };
  // Guarded detail load (Stage 4-N): the shared loader invalidates any
  // previous in-flight load and applies each resource only while it is
  // still the newest, so an older response can never overwrite a newer
  // session's shots/statistics/baseline. Failures are reported per
  // resource and leave existing data untouched (a failed baseline request
  // is no longer presented as "no baseline").
  const fetchSessionDetails = async (sessionId: string) => {
    await loadSessionDetails(sessionId, sessionDetailsGuard(), {
      onShots: (shotsData) => {
        setShots(shotsData);
        addLog(`Loaded ${shotsData.length} existing shots for this session.`);
      },
      onStatistics: (statsData) => {
        setStatistics(statsData);
      },
      onBaseline: (filePath) => {
        if (filePath) {
          setBaselineUrl(withCacheBuster(filePath));
          addLog("Loaded existing target baseline calibration.");
        } else {
          setBaselineUrl(null);
          addLog("No baseline calibration found. Connect camera and calibrate target.");
        }
      },
      onFailure: (resource, status) => {
        addLog(
          status === null
            ? `Could not read the session ${resource} response; nothing was changed.`
            : `Could not load session ${resource} (HTTP ${status}); nothing was changed.`
        );
      },
    });
  };

  // 3. Connect to WebSockets
  // Keyed on the session ID (not the session object): dashboard refreshes
  // replace the session object with an identical copy, and reconnecting
  // the live socket on every refresh would churn connections and spam
  // reconnect/error logs. A genuinely different session still reconnects.
  const activeSessionId = activeSession?.id ?? null;
  useEffect(() => {
    if (!activeSessionId) {
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      return;
    }

    const connectWebSocket = () => {
      setWsStatus("connecting");
      addLog(`Connecting WebSocket subscription for session ${activeSessionId.slice(0, 8)}...`);

      const ws = new WebSocket(`${WS_URL}/ws/session/${activeSessionId}`);
      wsRef.current = ws;

      ws.onopen = () => {
        setWsStatus("connected");
        addLog("WebSocket link established. Awaiting live trigger events...");
      };

      ws.onmessage = (event) => {
        try {
          // Check if heartbeat echo
          if (event.data.startsWith("heartbeat")) return;

          const payload = JSON.parse(event.data);
          if (payload.event === "SHOT_DETECTED") {
            const newShot: Shot = payload.data;
            addShot(newShot);
            const scoreStr = newShot.score !== undefined && newShot.score !== null ? `Score: ${newShot.score} (Decimal: ${newShot.decimal_score?.toFixed(1) || '0.0'})` : `at (${newShot.x_raw.toFixed(1)}, ${newShot.y_raw.toFixed(1)})`;
            addLog(`LIVE TELEMETRY: Shot #${newShot.shot_number} detected. ${scoreStr} (confidence ${(newShot.confidence * 100).toFixed(0)}%)`);
            notify("capture", `Shot #${newShot.shot_number} Detected`, scoreStr);
          } else if (payload.event === "CANDIDATES_DETECTED") {
            const newCandidates: Candidate[] = payload.data;
            setCandidates(newCandidates);
            addLog(`LIVE TELEMETRY: Resolved ${newCandidates.length} classical CV candidate proposals.`);
          } else if (payload.event === "BASELINE_UPLOADED") {
            setBaselineUrl(withCacheBuster(payload.data.file_path));
            setCurrentFrameUrl(null);
            if (payload.data.method === "fallback") {
              addLog("⚠️ LIVE TELEMETRY: Baseline updated via fallback center-crop (corners not detected).");
              notify("info", "Baseline Captured", "Center-crop fallback — add AprilTags for accurate zones.");
            } else {
              addLog("LIVE TELEMETRY: Baseline target calibration completed successfully.");
              notify("capture", "Baseline Calibrated", "Target locked & calibrated.");
            }
          } else if (payload.event === "SHOTS_CLEARED") {
            setShots([]);
            setCandidates([]);
            setStatistics({
              total_shots: 0,
              average_diameter_px: 0.0,
              largest_diameter_px: 0.0,
              smallest_diameter_px: 0.0,
              last_shot_time: null,
              session_status: activeSession ? activeSession.status : "active",
              camera_status: "online"
            });
            addLog("LIVE TELEMETRY: All shot markings cleared from this session.");
          } else if (payload.event === "SHOT_UPDATED") {
            const updatedShot: Shot = payload.data;
            updateShot(updatedShot);
            addLog(`LIVE TELEMETRY: Shot #${updatedShot.shot_number} updated status.`);
          } else if (payload.event === "FRAME_UPDATED") {
            setCurrentFrameUrl(withCacheBuster(payload.data.current_frame_url));
          } else if (payload.event === "SESSION_CLOSED") {
            // Documented contract: the close endpoint broadcasts
            // {"event":"SESSION_CLOSED","data":{"session_id": …}} to the
            // closed session's subscribers. Only the session currently
            // displayed may clear the workspace; a malformed or foreign
            // event is logged and ignored (Stage 4-N).
            const closed = parseSessionClosedEvent(payload);
            if (closed === null) {
              addLog("Ignoring a SESSION_CLOSED event with an unrecognized payload.");
            } else if (sessionClosedAppliesTo(closed, activeSessionId)) {
              addLog(`LIVE TELEMETRY: Session ${closed.sessionId.slice(0, 8)} was closed. Workspace cleared.`);
              notify("info", "Session closed", "This session was closed. Its live workspace has been cleared.");
              applyConfirmedSessionClose();
            } else {
              addLog("Ignoring a SESSION_CLOSED event for a session that is not displayed.");
            }
          }
        } catch (e) {
          console.error("Failed to parse websocket message", e);
        }
      };

      ws.onclose = () => {
        setWsStatus("disconnected");
        addLog("WebSocket disconnected. Retrying connection in 5 seconds...");
        reconnectTimeoutRef.current = window.setTimeout(() => {
          connectWebSocket();
        }, 5000);
      };

      ws.onerror = () => {
        // Browser Error events carry no detail (they stringify as
        // "[object Event]") — log the actionable context instead: which
        // session socket failed and in what state. The close handler
        // below owns the 5s reconnect; this just closes to trigger it.
        addLog(`WebSocket error on session ${activeSessionId.slice(0, 8)} (readyState ${ws.readyState}). Retrying…`);
        setWsStatus("disconnected");
        ws.close();
      };
    };

    connectWebSocket();

    return () => {
      if (wsRef.current) {
        wsRef.current.onclose = null; // Prevent reconnect callbacks
        wsRef.current.close();
      }
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }
    };
  }, [activeSessionId]);

  // 4. API Event: Create Session
  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSessionName.trim()) return;

    try {
      addLog(`Creating session "${newSessionName}"...`);
      const res = await fetch(`${BACKEND_URL}/api/v1/sessions`, {
        credentials: "include",
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ 
          name: newSessionName, 
          target_type: newSessionTargetType,
          bullet_caliber: newSessionBulletCaliber,
          session_range: newSessionRange,
          drill_type: newSessionDrillType,
          bullets_per_drill: newSessionBulletsPerDrill,
          unit_number: newSessionUnitNumber,
          session_date: newSessionDate
        })
      });

      if (res.ok) {
        const session: Session = await res.json();
        // A newer session exists now; a detail load still in flight for the
        // previous session must not apply its late responses (Stage 4-N).
        sessionDetailsGuard().begin();
        setActiveSession(session);
        setShots([]);
        setCandidates([]);
        setBaselineUrl(null);
        setCurrentFrameUrl(null);
        await fetchTargetDefinition(session.target_type);
        setNewSessionName("");
        setNewSessionUnitNumber("");
        setNewSessionBulletsPerDrill(5);
        setNewSessionRange("100m");
        setNewSessionDrillType("stationary");
        // Reset date
        const now = new Date();
        const tzOffset = now.getTimezoneOffset() * 60000;
        setNewSessionDate(new Date(now.getTime() - tzOffset).toISOString().slice(0, 16));
        setShowCreateModal(false);
        addLog(`New session active: ${session.name} (Target: ${session.target_type}, Caliber: ${session.bullet_caliber}mm)`);
        // Force refresh stats
        setStatistics({
          total_shots: 0,
          average_diameter_px: 0.0,
          largest_diameter_px: 0.0,
          smallest_diameter_px: 0.0,
          last_shot_time: null,
          session_status: "active",
          camera_status: "online"
        });
      }
    } catch (error) {
      addLog("Failed to create new session.");
      console.error(error);
    }
  };

  // Page-side effects of starting a session from the New Session wizard.
  // The body below is the block that previously ran inline inside the
  // wizard's start handler (moved verbatim, same order): activate the
  // session, load its target definition and shooters, then reset statistics.
  const activateSessionFromWizard = async (session: Session) => {
    // Stage 4-K: this activation is newer than any discovery still in
    // flight; invalidate older attempts so their late responses cannot
    // overwrite the just-started session.
    sessionDiscoveryGuard().begin();
    // Stage 4-N: same for an in-flight detail load of the previous session.
    sessionDetailsGuard().begin();
    setActiveSession(session);
    setShots([]);
    setCandidates([]);
    setBaselineUrl(null);
    setCurrentFrameUrl(null);
    await fetchTargetDefinition(session.target_type);
    
    // NOTE: String(...) keeps the previous runtime behaviour for a
    // null unit_number (encodeURIComponent(null) === "null").
    let shooterRes = await fetch(`${BACKEND_URL}/api/v1/units/shooters?unit_number=${encodeURIComponent(String(session.unit_number))}`, { credentials: "include" });
    if (!shooterRes.ok) {
      shooterRes = await fetch(`${BACKEND_URL}/api/v1/units/${encodeURIComponent(String(session.unit_number))}/shooters`, { credentials: "include" });
    }
    if (shooterRes.ok) {
      const shooterData = await shooterRes.json();
      setActiveUnitShooters(shooterData);
    }
    
    setStatistics({
      total_shots: 0,
      average_diameter_px: 0.0,
      largest_diameter_px: 0.0,
      smallest_diameter_px: 0.0,
      last_shot_time: null,
      session_status: "active",
      camera_status: "online"
    });
  };

  const handleEndSession = async () => {
    if (!activeSession) return;
    const confirmed = await confirmDialog({
      title: "End shooting session?",
      description: "The current shooting session will be closed for every lane. This cannot be undone.",
      confirmLabel: "End session",
      tone: "danger",
    });
    if (!confirmed) return;
    await handleCloseSession();
    setActiveShooterCandidate(null);
    setActiveUnitShooters([]);
  };

  // API Event: Create Target
  const handlePreviewImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onloadend = () => {
      setCustomTargetPreviewBase64(reader.result as string);
    };
    reader.readAsDataURL(file);
  };

  const handleAddRing = () => {
    const nextValue = customTargetRings.length > 0 
      ? Math.min(...customTargetRings.map(r => r.value)) - 1
      : 10;
    const finalValue = Math.max(nextValue, 0);
    const nextRadius = customTargetRings.length > 0
      ? Math.max(...customTargetRings.map(r => r.outer_radius_mm)) + 2.5
      : 2.5;
    setCustomTargetRings([...customTargetRings, { value: finalValue, outer_radius_mm: nextRadius }]);
  };

  const handleRemoveRing = (index: number) => {
    setCustomTargetRings(customTargetRings.filter((_, i) => i !== index));
  };

  const handleRingChange = (index: number, field: "value" | "outer_radius_mm", val: number) => {
    const updated = customTargetRings.map((r, i) => {
      if (i === index) {
        return { ...r, [field]: val };
      }
      return r;
    });
    // Sort rings descending by radius
    updated.sort((a, b) => b.outer_radius_mm - a.outer_radius_mm);
    setCustomTargetRings(updated);
  };

  const handleAddRegion = () => {
    const nextId = customTargetRegions.length > 0 ? Math.max(...customTargetRegions.map(r => r.id)) + 1 : 1;
    setCustomTargetRegions([
      ...customTargetRegions,
      { id: nextId, name: `Zone ${nextId}`, value: 1, x_min_mm: 0, y_min_mm: 0, x_max_mm: 100, y_max_mm: 100 }
    ]);
  };

  const handleRemoveRegion = (id: number) => {
    setCustomTargetRegions(customTargetRegions.filter(r => r.id !== id));
  };

  const handleRegionChange = (id: number, field: string, val: any) => {
    setCustomTargetRegions(
      customTargetRegions.map(r => (r.id === id ? { ...r, [field]: val } : r))
    );
  };

  const handleCreateTarget = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customTargetName.trim()) return;

    const targetPayload = {
      name: customTargetName,
      width_mm: parseFloat(customTargetWidth.toString()) || 80.0,
      height_mm: parseFloat(customTargetHeight.toString()) || 80.0,
      bullet_compatibility: customTargetCalibers,
      decimal_scoring_supported: customTargetDecimalScoring,
      ring_spacing_mm: parseFloat(customTargetRingSpacing.toString()) || 2.5,
      tag_size_mm: parseFloat(customTargetTagSizeMm.toString()) || 50.0,
      tag_margin_mm: parseFloat(customTargetTagMarginMm.toString()) || 20.0,
      bullseyes: customTargetType === "circular" ? [
        {
          id: 1,
          center_x_mm: (parseFloat(customTargetWidth.toString()) || 80.0) / 2.0,
          center_y_mm: (parseFloat(customTargetHeight.toString()) || 80.0) / 2.0,
          scoring_rule: "inward",
          rings: customTargetRings.map(r => ({
            value: parseInt(r.value.toString()),
            outer_radius_mm: parseFloat(r.outer_radius_mm.toString())
          }))
        }
      ] : [],
      scoring_regions: customTargetType === "rectangular" ? customTargetRegions.map(r => ({
        id: r.id,
        name: r.name,
        value: parseInt(r.value.toString()),
        x_min_mm: parseFloat(r.x_min_mm.toString()),
        y_min_mm: parseFloat(r.y_min_mm.toString()),
        x_max_mm: parseFloat(r.x_max_mm.toString()),
        y_max_mm: parseFloat(r.y_max_mm.toString())
      })) : [],
      preview_image_base64: customTargetPreviewBase64
    };

    try {
      addLog(`Creating custom target "${customTargetName}"...`);
      const res = await fetch(`${BACKEND_URL}/api/v1/targets`, {
        credentials: "include",
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(targetPayload)
      });

      if (res.ok) {
        addLog(`Custom target "${customTargetName}" successfully added.`);
        const targetsRes = await fetch(`${BACKEND_URL}/api/v1/targets`, { credentials: "include" });
        if (targetsRes.ok) {
          const data = await targetsRes.json();
          setTargetDefinitions(data);
          const newTargetId = data.find((t: any) => t.name === customTargetName)?.id;
          if (newTargetId) {
            setNewSessionTargetType(newTargetId);
          }
        }
        
        setCustomTargetName("");
        setCustomTargetWidth(80.0);
        setCustomTargetHeight(80.0);
        setCustomTargetPreviewBase64(null);
        setShowCreateTargetModal(false);
      } else {
        const errData = await res.json();
        addLog(`Failed to add target: ${errData.detail || 'unknown error'}`);
      }
    } catch (error) {
      addLog("Failed to connect to target creation endpoint.");
      console.error(error);
    }
  };

  const handleDeleteTarget = async (targetId: string) => {
    const confirmed = await confirmDialog({
      title: "Delete target definition?",
      description: `“${targetId}” will be removed from the target library. Sessions that already reference it keep their captured data.`,
      confirmLabel: "Delete target",
      tone: "danger",
    });
    if (!confirmed) {
      return;
    }
    try {
      addLog(`Deleting custom target "${targetId}"...`);
      const res = await fetch(`${BACKEND_URL}/api/v1/targets/${targetId}`, {
        credentials: "include",
        method: "DELETE"
      });
      if (res.ok) {
        addLog(`Custom target "${targetId}" successfully deleted.`);
        const targetsRes = await fetch(`${BACKEND_URL}/api/v1/targets`, { credentials: "include" });
        if (targetsRes.ok) {
          const data = await targetsRes.json();
          setTargetDefinitions(data);
          if (newSessionTargetType === targetId) {
            setNewSessionTargetType("bp_target_lab");
          }
        }
      } else {
        const errData = await res.json();
        void alertDialog({
          title: "Target not deleted",
          description: errData.detail || "The server rejected the delete request.",
          tone: "danger",
        });
      }
    } catch (err) {
      console.error("Error deleting target:", err);
      void alertDialog({
        title: "Target not deleted",
        description: "The TARIS workstation could not be reached.",
        tone: "danger",
      });
    }
  };


  // 5. API Event: Upload Baseline Image
  const handleBaselineUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0 || !activeSession) return;

    const file = files[0];
    e.target.value = "";
    const formData = new FormData();
    formData.append("file", file);
    formData.append("registration_mode", registrationMode);

    setIsUploadingBaseline(true);
    addLog(`Uploading baseline target frame: "${file.name}"...`);

    try {
      const res = await fetch(`${BACKEND_URL}/api/v1/sessions/${activeSession.id}/baseline`, {
        credentials: "include",
        method: "POST",
        body: formData
      });

      if (res.ok) {
        const data = await res.json();
        // Extract static path
        setBaselineUrl(withCacheBuster(data.file_path));
        setCurrentFrameUrl(withCacheBuster(data.file_path));
        addLog("Baseline target registered successfully.");
      } else {
        addLog("Failed to register baseline target image.");
      }
    } catch (err) {
      addLog("Error uploading baseline.");
      console.error(err);
    } finally {
      setIsUploadingBaseline(false);
    }
  };

  // 6. API Event: Trigger Detection Frame
  const handleDetectUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0 || !activeSession) return;
    if (!baselineUrl) {
      void alertDialog({
        title: "Baseline required",
        description: "Please upload a baseline target image before analyzing shooting frames.",
        tone: "warning",
      });
      return;
    }

    const file = files[0];
    e.target.value = "";
    const formData = new FormData();
    formData.append("file", file);
    formData.append("registration_mode", registrationMode);

    setIsDetecting(true);
    addLog(`Ingesting capture frame: "${file.name}" (${registrationMode === "apriltag" ? "AprilTag" : "Force SIFT"})...`);

    try {
      const res = await fetch(`${BACKEND_URL}/api/v1/sessions/${activeSession.id}/detect`, {
        credentials: "include",
        method: "POST",
        body: formData
      });

      if (res.ok) {
        const data = await res.json();
        addLog(`Analysis complete. Found ${data.new_shots_count} new bullet holes in frame.`);
        if (data.shots_detected && data.shots_detected.length > 0) {
          data.shots_detected.forEach((shot: Shot) => {
            addShot(shot);
          });
        }
        if (data.candidates_detected) {
          setCandidates(data.candidates_detected);
        }
        if (data.current_frame_url) {
          setCurrentFrameUrl(withCacheBuster(data.current_frame_url));
        }
      } else {
        let errorDetail = "Server error";
        try {
          const errorData = await res.json();
          errorDetail = errorData.detail || errorDetail;
        } catch {
          errorDetail = `HTTP ${res.status}: ${res.statusText}`;
        }
        addLog(`Error during CV detection: ${errorDetail}`);
        notify("error", "Detection Failed", errorDetail);
      }
    } catch (err: any) {
      const msg = err?.message || "Network error or backend unreachable.";
      addLog(`Error running target detection pipeline: ${msg}`);
      notify("error", "Detection Pipeline Error", msg);
      console.error(err);
    } finally {
      setIsDetecting(false);
    }
  };

  // 7. API Event: Camera Controls
  const toggleCamera = async () => {
    if (!activeSession) return;
    if (isCameraActive) {
      try {
        addLog("Disconnecting camera source...");
        const res = await fetch(`${BACKEND_URL}/api/v1/camera/stop`, { credentials: "include", method: "POST" });
        if (res.ok) {
          setIsCameraActive(false);
          addLog("Camera disconnected.");
        }
      } catch (err) {
        addLog("Failed to disconnect camera.");
      }
    } else {
      try {
        addLog(`Connecting camera source: "${cameraSource}"...`);
        let url = `${BACKEND_URL}/api/v1/camera/start?source=${encodeURIComponent(cameraSource)}`;
        if (cameraResolution !== "native") {
          const [w, h] = cameraResolution.split("x");
          url += `&width=${w}&height=${h}`;
        }
        const res = await fetch(url, { credentials: "include", method: "POST" });
        if (res.ok) {
          setIsCameraActive(true);
          addLog(
            cameraResolution === "native"
              ? "Camera connected. Native high/maximum resolution feed active."
              : `Camera connected. Live feed active at ${cameraResolution}.`
          );
        } else {
          addLog("Failed to connect to camera. Check source index or URL.");
        }
      } catch (err) {
        addLog("Error starting camera service.");
      }
    }
  };

  const handleCalibrate = async (bypassAprilTag = false) => {
    if (!activeSession || !isCameraActive) return;
    setIsCalibrating(true);
    addLog(
      bypassAprilTag
        ? "Analyzing frame using Contour Detection ONLY (bypassing AprilTags)..."
        : "Analyzing frame for rectangular paper target. Calibrating homography..."
    );
    const effectiveBypass = bypassAprilTag || registrationMode === "tagless_sift";
    try {
      const res = await fetch(`${BACKEND_URL}/api/v1/camera/calibrate?session_id=${activeSession.id}&bypass_apriltag=${effectiveBypass}&registration_mode=${encodeURIComponent(registrationMode)}`, { credentials: "include", method: "POST" });
      if (res.ok) {
        const data = await res.json();
        setBaselineUrl(withCacheBuster(data.file_path));
        setCurrentFrameUrl(null);
        if (data.method === "fallback") {
          addLog("⚠️ Calibration completed using fallback center-crop. (Paper corners not detected. Check lighting/contrast).");
        } else {
          addLog("Target calibration completed. Perspective rectified to 1000x1000 pixels.");
        }
      } else {
        const errorData = await res.json();
        addLog(`Calibration failed: ${errorData.detail || "Paper borders not detected"}`);
      }
    } catch (err) {
      addLog("Error executing target calibration.");
    } finally {
      setIsCalibrating(false);
    }
  };

  const handleBeforeFire = async () => {
    if (!activeSession || !isCameraActive) return;
    setIsCapturingBeforeFire(true);
    addLog("Capturing pristine baseline target frame (before fire)...");
    try {
      const res = await fetch(`${BACKEND_URL}/api/v1/camera/before_fire?session_id=${activeSession.id}`, { credentials: "include", method: "POST" });
      if (res.ok) {
        const data = await res.json();
        setBaselineUrl(withCacheBuster(data.file_path));
        setCurrentFrameUrl(null);
        if (data.method === "fallback") {
          addLog("📷 Pristine baseline target frame captured via fallback center-crop.");
        } else {
          addLog("📷 Pristine baseline target frame captured and registered (perspective rectified).");
        }
      } else {
        const errorData = await res.json();
        addLog(`Capture failed: ${errorData.detail || "Server error"}`);
      }
    } catch (err) {
      addLog("Error executing target baseline capture.");
    } finally {
      setIsCapturingBeforeFire(false);
    }
  };



  const handleZoomChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    setZoomFactor(val);
    try {
      await fetch(`${BACKEND_URL}/api/v1/camera/zoom?factor=${val}`, { credentials: "include", method: "POST" });
    } catch (err) {
      console.error("Failed to update camera zoom:", err);
    }
  };

  const handleFire = async (shooterParam?: any) => {
    if (!activeSession || !isCameraActive || !baselineUrl) return;
    
    // Resolve current active shooter based on monitored lane/rimester
    let activeShooterId: string | null = null;
    if (typeof shooterParam === "string" && shooterParam !== "[object Object]") {
      activeShooterId = shooterParam.trim() || null;
    } else if (shooterParam && typeof shooterParam === "object" && typeof shooterParam.id === "string") {
      activeShooterId = shooterParam.id.trim() || null;
    }

    let activeLane = activeShooterCandidate?.lane;
    if (!activeShooterId && activeShooterCandidate) {
      if (typeof activeShooterCandidate === "string") {
        activeShooterId = activeShooterCandidate;
      } else if (activeShooterCandidate.id && typeof activeShooterCandidate.id === "string") {
        activeShooterId = activeShooterCandidate.id;
      } else {
        const laneKey = typeof activeShooterCandidate.lane === "number" ? activeShooterCandidate.lane : parseInt(activeShooterCandidate.lane, 10);
        const laneState = laneStates[laneKey];
        if (laneState?.shooterId) {
          activeShooterId = typeof laneState.shooterId === "object" ? laneState.shooterId?.id : laneState.shooterId;
        }
      }
    }
    if (typeof activeLane === "string") {
      const parsed = parseInt(activeLane, 10);
      if (!isNaN(parsed)) activeLane = parsed;
    }
    if (activeShooterId === "[object Object]" || typeof activeShooterId !== "string") {
      activeShooterId = null;
    }

    setIsDetecting(true);
    addLog(`FIRED! Capturing camera frame and analyzing bullet hole impacts${activeShooterId ? ` for shooter ${activeShooterId}` : ""}...`);
    try {
      let url = `${BACKEND_URL}/api/v1/camera/fire?session_id=${activeSession.id}&registration_mode=${encodeURIComponent(registrationMode)}`;
      if (activeShooterId) {
        url += `&shooter_id=${encodeURIComponent(activeShooterId)}`;
      }
      if (activeLane !== undefined && activeLane !== null) {
        url += `&lane=${encodeURIComponent(activeLane)}`;
      }
      
      const res = await fetch(url, { credentials: "include", method: "POST" });
      if (res.ok) {
        const data = await res.json();
        addLog(`Analysis complete. Found ${data.new_shots_count} new bullet holes in frame.`);
        if (data.shots_detected && data.shots_detected.length > 0) {
          data.shots_detected.forEach((shot: Shot) => {
            addShot(shot);
          });
        }
        if (data.candidates_detected) {
          setCandidates(data.candidates_detected);
        }
        if (data.current_frame_url) {
          setCurrentFrameUrl(withCacheBuster(data.current_frame_url));
        }
      } else {
        const errorData = await res.json();
        addLog(`Analysis failed: ${errorData.detail || "Server error"}`);
      }
    } catch (err) {
      addLog("Error executing target detection pipeline.");
      console.error(err);
    } finally {
      setIsDetecting(false);
    }
  };

  const toggleAiVerifier = async () => {
    try {
      const nextVal = !aiVerifierEnabled;
      const res = await fetch(`${BACKEND_URL}/api/v1/config/ai-verifier?enabled=${nextVal}`, {
        method: "POST",
        // Stage 4-R: the toggle is authenticated now (technician/developer) —
        // send the session cookie cross-origin so a signed-in technician's
        // click still works.
        credentials: "include"
      });
      if (res.ok) {
        const data = await res.json();
        setAiVerifierEnabled(data.enabled);
        addLog(`SYSTEM CONFIG: YOLO AI Verification has been turned ${data.enabled ? "ON" : "OFF"}.`);
      }
    } catch (err) {
      addLog("Failed to update AI verifier configuration.");
      console.error(err);
    }
  };


  // Header operations: keep the exact original sequence — targets are
  // refreshed from the server before the modal opens.
  const openCreateSession = async () => {
    await syncTargetsFromServer();
    setShowCreateModal(true);
  };

  const openManageTargets = async () => {
    await syncTargetsFromServer();
    setShowManageTargetsModal(true);
  };

  // Stage 4-A role hotbar: the bar renders only for a recognized,
  // signed-in workspace. Developers may preview any workspace role;
  // every other account must have a view role matching its real role.
  // Anything else (signed out, auth still resolving, transient role
  // mismatch, offline restore) fails closed — no shortcuts are shown.
  const hotbarRole: ViewRole | null =
    authInitialized && isAuthenticated && user
      ? user.role === "developer"
        ? userRole
        : userRole === user.role
          ? userRole
          : null
      : null;

  const scrollToHotbarSection = (section: HotbarSection) => {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    const reduceMotion =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const behavior: ScrollBehavior = reduceMotion ? "auto" : "smooth";
    if (section === "top") {
      window.scrollTo({ top: 0, behavior });
      return;
    }
    const id =
      section === "technician-cameras"
        ? typeof window.matchMedia === "function" && window.matchMedia("(min-width: 1280px)").matches
          ? "technician-camera-panel-desktop"
          : "technician-camera-panel-mobile"
        : section === "instructor-roster"
          ? "instructor-roster-panel"
          : "developer-admin-panel";
    document.getElementById(id)?.scrollIntoView({ behavior, block: "start" });
  };

  // Shared workspace-tab handler for the instructor nav and hotbar. Kept
  // byte-for-byte with the original inline behavior (candidate cleared on
  // "session") so the Stage 2/3 contract is unchanged.
  const handleInstructorTabChange = (tab: "session" | "review") => {
    setInstructorTab(tab);
    if (tab === "session") setActiveShooterCandidate(null);
  };

  if (!isMounted || !authInitialized) {
    return (
      <main className="min-h-screen bg-bg-dark flex items-center justify-center text-xs text-text-disabled">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-neon animate-ping" />
          <span>Initializing TARIS System...</span>
        </div>
      </main>
    );
  }

  if (!user) {
    return (
      <main className="min-h-screen bg-bg-dark flex items-center justify-center text-xs text-text-disabled">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-neon animate-ping" />
          <span>Session expired. Redirecting to sign in...</span>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen flex flex-col p-4 md:p-6 lg:p-8 space-y-6">
      {/* Temporary Actions & Registration Mode Menu */}
      <div className="w-full bg-surface-secondary/80 border border-divider-custom rounded-xl p-3 px-4 shadow-lg backdrop-blur-md flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="flex h-2.5 w-2.5 relative">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
            </span>
            <span className="text-xs font-mono font-bold tracking-wider uppercase text-text-primary">
              Homography Registration Engine:
            </span>
          </div>
          <span className="hidden sm:inline-block px-2 py-0.5 rounded text-[11px] font-mono border border-divider-custom text-text-secondary bg-surface-primary">
            {registrationMode === "apriltag" ? "Tag Homography (AprilTag Fiducials)" : "Force SIFT Homography (Tagless Descriptors)"}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => handleSetRegistrationMode("apriltag")}
            className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold uppercase transition flex items-center gap-2 border ${
              registrationMode === "apriltag"
                ? "bg-emerald-500/20 text-emerald-400 border-emerald-500/60 shadow-[0_0_12px_rgba(16,185,129,0.3)]"
                : "bg-surface-primary hover:bg-surface-secondary text-text-disabled hover:text-text-primary border-divider-custom"
            }`}
            title="Use AprilTag corner markers for homography transformation"
          >
            <span className={`w-2 h-2 rounded-full ${registrationMode === "apriltag" ? "bg-emerald-400" : "bg-text-disabled"}`} />
            <span>Tag Homography (AprilTag)</span>
            {registrationMode === "apriltag" && (
              <span className="text-[10px] bg-emerald-500/30 text-emerald-300 px-1.5 py-0.2 rounded font-semibold">ACTIVE</span>
            )}
          </button>

          <button
            type="button"
            onClick={() => handleSetRegistrationMode("tagless_sift")}
            className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold uppercase transition flex items-center gap-2 border ${
              registrationMode === "tagless_sift"
                ? "bg-amber-500/20 text-amber-400 border-amber-500/60 shadow-[0_0_12px_rgba(245,158,11,0.3)]"
                : "bg-surface-primary hover:bg-surface-secondary text-text-disabled hover:text-text-primary border-divider-custom"
            }`}
            title="Force SIFT & visual anchor alignment, bypassing AprilTag detection"
          >
            <span className={`w-2 h-2 rounded-full ${registrationMode === "tagless_sift" ? "bg-amber-400" : "bg-text-disabled"}`} />
            <span>Force SIFT Homography</span>
            {registrationMode === "tagless_sift" && (
              <span className="text-[10px] bg-amber-500/30 text-amber-300 px-1.5 py-0.2 rounded font-semibold">ACTIVE</span>
            )}
          </button>
        </div>
      </div>

      {/* Application shell header: brand, live status, account & operations, session context */}
      <AppShellHeader
        user={user}
        isAuthenticated={isAuthenticated}
        authInitialized={authInitialized}
        userRole={userRole}
        theme={theme}
        onCycleTheme={toggleTheme}
        onRefresh={() => void refreshDashboard()}
        refreshing={dashboardRefreshing}
        onUserRoleChange={setUserRole}
        onLogout={handleLogout}
        activeSession={activeSession}
        shooters={activeUnitShooters}
        activeShooter={activeShooterCandidate}
        onShooterChange={setActiveShooterCandidate}
        aiVerifierEnabled={aiVerifierEnabled}
        onToggleAiVerifier={toggleAiVerifier}
        onCreateTarget={() => setShowCreateTargetModal(true)}
        onManageTargets={openManageTargets}
        onImportCsv={handleCsvUpload}
        onNewSession={openCreateSession}
        onCloseSession={handleCloseSession}
      />

      {/* Dashboard-level recovery: a crash inside the workspace subtree
          shows a TARIS retry panel; the header and toasts above/below
          this boundary stay functional. */}
      <ErrorBoundary>

      {/* Instructor workspace navigation (role-locked view switch) */}
      {userRole === "instructor" && (
        <InstructorWorkspaceNav
          activeTab={instructorTab}
          onTabChange={handleInstructorTabChange}
          reviewCount={reviewShots.length}
          hasActiveSession={Boolean(activeSession)}
          onEndSession={handleEndSession}
        />
      )}

      {/* Main Grid dashboard layout */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        
        {userRole === "developer" ? (
          <div id="developer-admin-panel" className="col-span-1 xl:col-span-12 w-full">
            <AdminPanel tab={adminTab} onTabChange={setAdminTab} />
          </div>
        ) : userRole === "shooter" ? (
          <ShooterDashboard
            userRole={userRole}
            activeShooterCandidate={activeShooterCandidate}
            setActiveShooterCandidate={setActiveShooterCandidate}
            activeSession={activeSession}
            mobileValidShots={mobileValidShots}
            mobileMissedShots={mobileMissedShots}
            mobileGroupingMm={mobileGroupingMm}
            mobileGroupingInches={mobileGroupingInches}
            mobileTotalScore={mobileTotalScore}
            handleBeforeFire={handleBeforeFire}
            handleFire={handleFire}
            isCameraActive={isCameraActive}
            isCapturingBeforeFire={isCapturingBeforeFire}
            baselineUrl={baselineUrl}
            isDetecting={isDetecting}
            cameraOnline={cameraOnline}
            pingCooldown={pingCooldown}
            handlePingCamera={handlePingCamera}
            sessionDetailsTab={sessionDetailsTab}
            setSessionDetailsTab={setSessionDetailsTab}
            showCameraControls={showCameraControls}
            setShowCameraControls={setShowCameraControls}
            isCalibrating={isCalibrating}
            handleCalibrate={handleCalibrate}
            zoomFactor={zoomFactor}
            handleZoomChange={handleZoomChange}
            getWeaponType={getWeaponType}
          />
        ) : userRole === "instructor" ? (
          <InstructorDashboard
            userRole={userRole}
            activeSession={activeSession}
            instructorTab={instructorTab}
            setInstructorTab={setInstructorTab}
            reviewShots={reviewShots}
            reviewQueueError={reviewQueueError}
            fetchReviewShots={fetchReviewShots}
            handleViewReviewShot={handleViewReviewShot}
            handleApproveReviewShot={handleApproveReviewShot}
            handleExcludeReviewShot={handleExcludeReviewShot}
            isCameraActive={isCameraActive}
            isCapturingBeforeFire={isCapturingBeforeFire}
            baselineUrl={baselineUrl}
            isDetecting={isDetecting}
            cameraOnline={cameraOnline}
            pingCooldown={pingCooldown}
            handlePingCamera={handlePingCamera}
            cameraSource={cameraSource}
            setCameraSource={setCameraSource}
            cameraResolution={cameraResolution}
            setCameraResolution={setCameraResolution}
            toggleCamera={toggleCamera}
            zoomFactor={zoomFactor}
            handleZoomChange={handleZoomChange}
            isCalibrating={isCalibrating}
            handleCalibrate={handleCalibrate}
            handleBeforeFire={handleBeforeFire}
            handleFire={handleFire}
            handleBaselineUpload={handleBaselineUpload}
            handleDetectUpload={handleDetectUpload}
            sessionDetailsTab={sessionDetailsTab}
            setSessionDetailsTab={setSessionDetailsTab}
            activeShooterCandidate={activeShooterCandidate}
            setActiveShooterCandidate={setActiveShooterCandidate}
            activeUnitShooters={activeUnitShooters}
            rosterError={unitRosterError}
            handleCloseSession={handleCloseSession}
            mobileValidShots={mobileValidShots}
            mobileMissedShots={mobileMissedShots}
            mobileGroupingMm={mobileGroupingMm}
            mobileGroupingInches={mobileGroupingInches}
            mobileTotalScore={mobileTotalScore}
            laneStates={laneStates}
            onStartGrouping={handleStartGrouping}
            onEndGrouping={handleEndGrouping}
            onStartApplication={handleStartApplication}
            onEndApplication={handleEndApplication}
            onStartSnap={handleStartSnap}
            onEndSnap={handleEndSnap}
            onStartMoving={handleStartMoving}
            onEndMoving={handleEndMoving}
            onSwapRoles={handleSwapRoles}
            cameraMappings={cameraMappings}
            onOpenCreateSession={() => setShowCreateModal(true)}
          />
        ) : (
          <TechnicianDashboard
            userRole={userRole}
            activeSession={activeSession}
            isCameraActive={isCameraActive}
            isCapturingBeforeFire={isCapturingBeforeFire}
            baselineUrl={baselineUrl}
            isDetecting={isDetecting}
            cameraOnline={cameraOnline}
            pingCooldown={pingCooldown}
            handlePingCamera={handlePingCamera}
            cameraSource={cameraSource}
            setCameraSource={setCameraSource}
            cameraResolution={cameraResolution}
            setCameraResolution={setCameraResolution}
            toggleCamera={toggleCamera}
            zoomFactor={zoomFactor}
            handleZoomChange={handleZoomChange}
            isCalibrating={isCalibrating}
            handleCalibrate={handleCalibrate}
            handleBeforeFire={handleBeforeFire}
            handleFire={handleFire}
            handleBaselineUpload={handleBaselineUpload}
            handleDetectUpload={handleDetectUpload}
            sessionDetailsTab={sessionDetailsTab}
            setSessionDetailsTab={setSessionDetailsTab}
            logs={logs}
            handleCloseSession={handleCloseSession}
            cameraMappings={cameraMappings}
            selectedLane={selectedLane}
            onSelectLane={handleSelectLane}
            onTestConnection={handleTestConnection}
            onSaveCameraMapping={handleSaveCameraMapping}
            isTestingConnection={isTestingConnection}
            isSavingMapping={isSavingMapping}
            cameraMappingsError={cameraMappingsError}
          />
        )}
      </div>

      {/* New Session wizard: extracted to components/dashboard/NewSessionWizard (Stage 3B). */}
      <NewSessionWizard
        open={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        onLog={addLog}
        onSyncTargets={syncTargetsFromServer}
        onShooterStatusChange={(personId, nextStatus) =>
          setActiveUnitShooters(prev => prev.map(s => (s.id === personId || s.shooter_id === personId) ? { ...s, status: nextStatus } : s))
        }
        onSessionActivated={activateSessionFromWizard}
        targetDefinitions={targetDefinitions}
        newSessionUnitNumber={newSessionUnitNumber}
        setNewSessionUnitNumber={setNewSessionUnitNumber}
        newSessionDate={newSessionDate}
        setNewSessionDate={setNewSessionDate}
        newSessionTargetType={newSessionTargetType}
        setNewSessionTargetType={setNewSessionTargetType}
        newSessionRange={newSessionRange}
        setNewSessionRange={setNewSessionRange}
        newSessionDrillType={newSessionDrillType}
        setNewSessionDrillType={setNewSessionDrillType}
        newSessionBulletsPerDrill={newSessionBulletsPerDrill}
        setNewSessionBulletsPerDrill={setNewSessionBulletsPerDrill}
        newSessionBulletCaliber={newSessionBulletCaliber}
        setNewSessionBulletCaliber={setNewSessionBulletCaliber}
      />

      {/* Target Management Portal: extracted to components/dashboard/ManageTargetsModal (Stage 3B). */}
      <ManageTargetsModal
        open={showManageTargetsModal}
        targetDefinitions={targetDefinitions}
        onClose={() => setShowManageTargetsModal(false)}
        onDeleteTarget={handleDeleteTarget}
      />

      {/* New Target Modal Overlay */}
      {showCreateTargetModal && (() => {
        const canvasDisplayWidth = 320;
        const aspect = customTargetWidth > 0 ? (customTargetHeight / customTargetWidth) : 1.0;
        let finalWidth = canvasDisplayWidth;
        let finalHeight = canvasDisplayWidth * aspect;
        if (finalHeight > 420) {
          finalHeight = 420;
          finalWidth = aspect > 0 ? (finalHeight / aspect) : canvasDisplayWidth;
        }

        return (
          <div className="fixed inset-0 flex items-center justify-center bg-black/75 backdrop-blur-md z-50 p-4">
            <div className="glass-panel max-w-5xl w-full max-h-[95vh] overflow-y-auto p-6 border-border-custom relative scrollbar-thin">
              <h3 className="text-base font-bold tracking-wider uppercase mb-4 text-text-primary">
                Target Designer Studio
              </h3>
              
              <form onSubmit={handleCreateTarget} className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
                  {/* Left Column: Configuration Settings */}
                  <div className="md:col-span-7 space-y-4">
                    <div className="space-y-1">
                      <label className="text-[11px] uppercase text-text-disabled">Target Name</label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Tactical Pistol 25m"
                        value={customTargetName}
                        onChange={(e) => setCustomTargetName(e.target.value)}
                        className="w-full bg-surface-secondary border border-border-custom rounded px-3 py-2 text-xs font-mono text-text-primary focus:outline-none focus:border-neon transition"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-1">
                        <label className="text-[11px] uppercase text-text-disabled">Width (mm)</label>
                        <input
                          type="number"
                          step="0.1"
                          min="10"
                          required
                          value={customTargetWidth}
                          onChange={(e) => setCustomTargetWidth(parseFloat(e.target.value) || 0)}
                          className="w-full bg-surface-secondary border border-border-custom rounded px-3 py-2 text-xs font-mono text-text-primary focus:outline-none focus:border-neon transition"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] uppercase text-text-disabled">Height (mm)</label>
                        <input
                          type="number"
                          step="0.1"
                          min="10"
                          required
                          value={customTargetHeight}
                          onChange={(e) => setCustomTargetHeight(parseFloat(e.target.value) || 0)}
                          className="w-full bg-surface-secondary border border-border-custom rounded px-3 py-2 text-xs font-mono text-text-primary focus:outline-none focus:border-neon transition"
                        />
                      </div>
                    </div>

                    {/* AprilTag Physical Configurations */}
                    <div className="space-y-1">
                      <label className="text-[11px] uppercase text-text-disabled">AprilTag Real Size (mm)</label>
                      <input
                        type="number"
                        step="0.1"
                        min="1"
                        required
                        value={customTargetTagSizeMm}
                        onChange={(e) => setCustomTargetTagSizeMm(parseFloat(e.target.value) || 50.0)}
                        className="w-full bg-surface-secondary border border-border-custom rounded px-3 py-2 text-xs font-mono text-text-primary focus:outline-none focus:border-neon transition"
                      />
                    </div>

                    {/* Target Image Preview Uploader */}
                    <div className="space-y-1.5 border-t border-divider-custom pt-3">
                      <label className="text-[11px] uppercase text-text-disabled block">Upload Soft Copy Image (Target Preview)</label>
                      <div className="flex items-center gap-3">
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handlePreviewImageChange}
                          className="text-xs font-mono text-text-disabled file:mr-3 file:py-1 file:px-3 file:rounded file:border-0 file:text-xs file:font-mono file:bg-surface-secondary file:text-text-secondary hover:file:bg-surface-secondary file:cursor-pointer"
                        />
                      </div>
                    </div>

                    {/* Zone Value Editor List */}
                    {customTargetType === "circular" ? (
                      <div className="space-y-2 border-t border-divider-custom pt-3">
                        <label className="text-[11px] uppercase text-text-disabled block">Circular Rings list (Sorted by radius)</label>
                        <div className="max-h-[180px] overflow-y-auto space-y-2 pr-1 scrollbar-thin">
                          {customTargetRings.map((ring, idx) => (
                            <div key={idx} className="flex items-center gap-2 bg-alternate p-2 rounded border border-white/2">
                              <span className="text-[11px] text-text-disabled min-w-[50px] font-bold">Ring {idx + 1}</span>
                              <div className="flex items-center gap-1.5 flex-1">
                                <label className="text-[11px] text-text-disabled uppercase">Val:</label>
                                <input
                                  type="number"
                                  min="0"
                                  value={ring.value}
                                  onChange={(e) => handleRingChange(idx, "value", parseInt(e.target.value) || 0)}
                                  className="w-12 bg-surface-secondary border border-border-custom rounded px-1.5 py-0.5 text-center text-xs font-mono text-text-primary focus:outline-none"
                                />
                              </div>
                              <div className="flex items-center gap-1.5 flex-1">
                                <label className="text-[11px] text-text-disabled uppercase">Rad (mm):</label>
                                <input
                                  type="number"
                                  step="0.05"
                                  min="0.1"
                                  value={ring.outer_radius_mm}
                                  onChange={(e) => handleRingChange(idx, "outer_radius_mm", parseFloat(e.target.value) || 0)}
                                  className="w-18 bg-surface-secondary border border-border-custom rounded px-1.5 py-0.5 text-center text-xs font-mono text-text-primary focus:outline-none"
                                />
                              </div>
                              <button
                                type="button"
                                onClick={() => handleRemoveRing(idx)}
                                className="p-1 text-red-500 hover:text-error-val hover:bg-red-500/10 rounded"
                                disabled={customTargetRings.length <= 1}
                              >
                                <Trash className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                          {customTargetRings.length === 0 && (
                            <p className="text-[11px] text-text-disabled text-center py-2">No rings added yet. Draw them on the canvas.</p>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-2 border-t border-divider-custom pt-3">
                        <label className="text-[11px] uppercase text-text-disabled block">Rectangular Zones list</label>
                        <div className="max-h-[180px] overflow-y-auto space-y-2 pr-1 scrollbar-thin">
                          {customTargetRegions.map((region) => (
                            <div key={region.id} className="flex items-center gap-2 bg-alternate p-2 rounded border border-white/2">
                              <input
                                type="text"
                                value={region.name}
                                onChange={(e) => handleRegionChange(region.id, "name", e.target.value)}
                                className="bg-surface-secondary border border-border-custom rounded px-1.5 py-0.5 text-xs font-mono text-text-primary focus:outline-none w-24"
                              />
                              <div className="flex items-center gap-1.5 flex-1">
                                <label className="text-[11px] text-text-disabled uppercase">Val:</label>
                                <input
                                  type="number"
                                  value={region.value}
                                  onChange={(e) => handleRegionChange(region.id, "value", parseInt(e.target.value) || 0)}
                                  className="w-10 bg-surface-secondary border border-border-custom rounded px-1 py-0.5 text-center text-xs font-mono text-text-primary focus:outline-none"
                                />
                              </div>
                              <span className="text-[11px] font-mono text-text-disabled">
                                {region.x_min_mm},{region.y_min_mm} to {region.x_max_mm},{region.y_max_mm} mm
                              </span>
                              <button
                                type="button"
                                onClick={() => handleRemoveRegion(region.id)}
                                className="p-1 text-red-500 hover:text-error-val hover:bg-red-500/10 rounded"
                              >
                                <Trash className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                          {customTargetRegions.length === 0 && (
                            <p className="text-[11px] text-text-disabled text-center py-2">No zones added yet. Click and drag on the canvas to draw.</p>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Right Column: Interactive Canvas Editor */}
                  <div className="md:col-span-5 flex flex-col items-center justify-start bg-alternate border border-divider-custom rounded-lg p-4 space-y-4 min-h-[480px]">
                    <div className="text-center w-full">
                      <h4 className="text-xs font-bold text-neon uppercase tracking-wider">Canvas Zone Designer</h4>
                      
                      {/* Zone Drawing Mode Selector */}
                      <div className="flex gap-2 justify-center mt-2 mb-1">
                        <button
                          type="button"
                          onClick={() => setCustomTargetType("rectangular")}
                          className={`px-3 py-1 text-[11px] font-bold rounded transition-all ${
                            customTargetType === "rectangular"
                              ? "bg-indigo-600 text-text-primary"
                              : "bg-surface-secondary text-text-disabled hover:text-text-primary border border-border-custom"
                          }`}
                        >
                          Rectangular Zones
                        </button>
                        <button
                          type="button"
                          onClick={() => setCustomTargetType("circular")}
                          className={`px-3 py-1 text-[11px] font-bold rounded transition-all ${
                            customTargetType === "circular"
                              ? "bg-indigo-600 text-text-primary"
                              : "bg-surface-secondary text-text-disabled hover:text-text-primary border border-border-custom"
                          }`}
                        >
                          Circular Rings
                        </button>
                      </div>

                      <p className="text-[11px] text-text-disabled mt-1">
                        {customTargetType === "circular" 
                          ? "Drag red crosshair to relocate target center. Drag outward from center to define ring boundaries."
                          : "Draw rectangular score zones by clicking and dragging directly on the image below."}
                      </p>
                    </div>

                    {/* Interactive Drawing Box */}
                    <div 
                      className="relative border border-border-custom bg-black/45 rounded overflow-hidden cursor-crosshair flex items-center justify-center transition-all shadow-inner"
                      style={{ width: finalWidth, height: finalHeight }}
                    >
                      {customTargetPreviewBase64 ? (
                        <img 
                          src={customTargetPreviewBase64} 
                          className="absolute inset-0 w-full h-full object-contain pointer-events-none select-none" 
                          alt="Target Soft Copy" 
                        />
                      ) : (
                        <div className="absolute inset-0 bg-white pointer-events-none border border-gray-300 flex items-center justify-center">
                          <span className="text-[11px] text-text-disabled">SOFT COPY PREVIEW SHEET</span>
                        </div>
                      )}

                      <svg
                        className="absolute inset-0 w-full h-full select-none"
                        onMouseDown={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect();
                          const x = e.clientX - rect.left;
                          const y = e.clientY - rect.top;
                          const x_mm = (x / finalWidth) * customTargetWidth;
                          const y_mm = (y / finalHeight) * customTargetHeight;

                          if (customTargetType === "circular") {
                            const cx_px = (circularCenterMm.x / customTargetWidth) * finalWidth;
                            const cy_px = (circularCenterMm.y / customTargetHeight) * finalHeight;
                            const dist = Math.sqrt((x - cx_px)**2 + (y - cy_px)**2);
                            if (dist < 15) {
                              setIsDraggingCenter(true);
                              return;
                            }
                            // Start drawing ring
                            setDragStart({ x: circularCenterMm.x, y: circularCenterMm.y });
                            setDragCurrent({ x: x_mm, y: y_mm });
                          } else {
                            // Start drawing rectangular zone
                            setDragStart({ x: x_mm, y: y_mm });
                            setDragCurrent({ x: x_mm, y: y_mm });
                          }
                        }}
                        onMouseMove={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect();
                          const x = e.clientX - rect.left;
                          const y = e.clientY - rect.top;
                          const x_mm = (x / finalWidth) * customTargetWidth;
                          const y_mm = (y / finalHeight) * customTargetHeight;
                          
                          setHoverMm({ x: parseFloat(x_mm.toFixed(1)), y: parseFloat(y_mm.toFixed(1)) });

                          if (isDraggingCenter) {
                            setCircularCenterMm({
                              x: Math.max(0, Math.min(customTargetWidth, parseFloat(x_mm.toFixed(1)))),
                              y: Math.max(0, Math.min(customTargetHeight, parseFloat(y_mm.toFixed(1))))
                            });
                          } else if (dragStart) {
                            setDragCurrent({ x: x_mm, y: y_mm });
                          }
                        }}
                        onMouseUp={() => {
                          if (isDraggingCenter) {
                            setIsDraggingCenter(false);
                          } else if (dragStart && dragCurrent) {
                            if (customTargetType === "rectangular") {
                              const x_min = Math.min(dragStart.x, dragCurrent.x);
                              const x_max = Math.max(dragStart.x, dragCurrent.x);
                              const y_min = Math.min(dragStart.y, dragCurrent.y);
                              const y_max = Math.max(dragStart.y, dragCurrent.y);
                              
                              if (x_max - x_min > 5 && y_max - y_min > 5) {
                                const nextId = customTargetRegions.length > 0 ? Math.max(...customTargetRegions.map(r => r.id)) + 1 : 1;
                                setCustomTargetRegions([
                                  ...customTargetRegions,
                                  {
                                    id: nextId,
                                    name: `Zone ${nextId}`,
                                    value: 1,
                                    x_min_mm: parseFloat(x_min.toFixed(1)),
                                    y_min_mm: parseFloat(y_min.toFixed(1)),
                                    x_max_mm: parseFloat(x_max.toFixed(1)),
                                    y_max_mm: parseFloat(y_max.toFixed(1))
                                  }
                                ]);
                                setSelectedZoneId(nextId);
                              }
                            } else if (customTargetType === "circular") {
                              const dist_mm = Math.sqrt((dragCurrent.x - circularCenterMm.x)**2 + (dragCurrent.y - circularCenterMm.y)**2);
                              if (dist_mm > 2) {
                                const nextVal = customTargetRings.length > 0 ? Math.min(...customTargetRings.map(r => r.value)) - 1 : 10;
                                const updated = [...customTargetRings, { value: nextVal, outer_radius_mm: parseFloat(dist_mm.toFixed(2)) }];
                                updated.sort((a, b) => b.outer_radius_mm - a.outer_radius_mm);
                                setCustomTargetRings(updated);
                              }
                            }
                          }
                          setDragStart(null);
                          setDragCurrent(null);
                        }}
                        onMouseLeave={() => {
                          setHoverMm(null);
                          setIsDraggingCenter(false);
                          setDragStart(null);
                          setDragCurrent(null);
                        }}
                      >
                        {/* Render Circular rings */}
                        {customTargetType === "circular" && (
                          <>
                            {customTargetRings.map((ring, idx) => {
                              const r_px = (ring.outer_radius_mm / customTargetWidth) * finalWidth;
                              const cx_px = (circularCenterMm.x / customTargetWidth) * finalWidth;
                              const cy_px = (circularCenterMm.y / customTargetHeight) * finalHeight;
                              return (
                                <circle
                                  key={idx}
                                  cx={cx_px}
                                  cy={cy_px}
                                  r={r_px}
                                  fill="none"
                                  stroke={selectedRingIdx === idx ? "#10b981" : "rgba(16, 185, 129, 0.4)"}
                                  strokeWidth={selectedRingIdx === idx ? 2.5 : 1.5}
                                  className="transition-all cursor-pointer"
                                  onClick={() => setSelectedRingIdx(idx)}
                                />
                              );
                            })}
                            
                            {/* Center Pin Indicator (draggable) */}
                            <g className="cursor-move">
                              <circle
                                cx={(circularCenterMm.x / customTargetWidth) * finalWidth}
                                cy={(circularCenterMm.y / customTargetHeight) * finalHeight}
                                r={6}
                                fill="#ef4444"
                                fillOpacity={0.7}
                              />
                              <line
                                x1={(circularCenterMm.x / customTargetWidth) * finalWidth - 15}
                                y1={(circularCenterMm.y / customTargetHeight) * finalHeight}
                                x2={(circularCenterMm.x / customTargetWidth) * finalWidth + 15}
                                y2={(circularCenterMm.y / customTargetHeight) * finalHeight}
                                stroke="#ef4444"
                                strokeWidth={2}
                              />
                              <line
                                x1={(circularCenterMm.x / customTargetWidth) * finalWidth}
                                y1={(circularCenterMm.y / customTargetHeight) * finalHeight - 15}
                                x2={(circularCenterMm.x / customTargetWidth) * finalWidth}
                                y2={(circularCenterMm.y / customTargetHeight) * finalHeight + 15}
                                stroke="#ef4444"
                                strokeWidth={2}
                              />
                            </g>

                            {/* Circular drawing preview */}
                            {dragStart && dragCurrent && (
                              <circle
                                cx={(circularCenterMm.x / customTargetWidth) * finalWidth}
                                cy={(circularCenterMm.y / customTargetHeight) * finalHeight}
                                r={(Math.sqrt((dragCurrent.x - circularCenterMm.x)**2 + (dragCurrent.y - circularCenterMm.y)**2) / customTargetWidth) * finalWidth}
                                fill="none"
                                stroke="#10b981"
                                strokeWidth={2}
                                strokeDasharray="4,4"
                              />
                            )}
                          </>
                        )}

                        {/* Render Rectangular zones */}
                        {customTargetType === "rectangular" && (
                          <>
                            {customTargetRegions.map((region) => {
                              const x_px = (region.x_min_mm / customTargetWidth) * finalWidth;
                              const y_px = (region.y_min_mm / customTargetHeight) * finalHeight;
                              const w_px = ((region.x_max_mm - region.x_min_mm) / customTargetWidth) * finalWidth;
                              const h_px = ((region.y_max_mm - region.y_min_mm) / customTargetHeight) * finalHeight;
                              const isSelected = selectedZoneId === region.id;
                              return (
                                <g key={region.id}>
                                  <rect
                                    x={x_px}
                                    y={y_px}
                                    width={w_px}
                                    height={h_px}
                                    fill={isSelected ? "rgba(16, 185, 129, 0.2)" : "rgba(99, 102, 241, 0.12)"}
                                    stroke={isSelected ? "#10b981" : "#6366f1"}
                                    strokeWidth={isSelected ? 2.5 : 1.5}
                                    className="transition-all cursor-pointer"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedZoneId(region.id);
                                    }}
                                  />
                                  <text
                                    x={x_px + w_px / 2}
                                    y={y_px + h_px / 2}
                                    fill={isSelected ? "#10b981" : "#ffffff"}
                                    fontSize={10}
                                    fontWeight="bold"
                                    textAnchor="middle"
                                    dominantBaseline="middle"
                                    className="pointer-events-none drop-shadow"
                                  >
                                    {region.name} ({region.value} pts)
                                  </text>
                                </g>
                              );
                            })}

                            {/* Rectangular drawing preview */}
                            {dragStart && dragCurrent && (
                              <rect
                                x={(Math.min(dragStart.x, dragCurrent.x) / customTargetWidth) * finalWidth}
                                y={(Math.min(dragStart.y, dragCurrent.y) / customTargetHeight) * finalHeight}
                                width={(Math.abs(dragCurrent.x - dragStart.x) / customTargetWidth) * finalWidth}
                                height={(Math.abs(dragCurrent.y - dragStart.y) / customTargetHeight) * finalHeight}
                                fill="rgba(16, 185, 129, 0.15)"
                                stroke="#10b981"
                                strokeWidth={2}
                                strokeDasharray="4,4"
                              />
                            )}
                          </>
                        )}
                      </svg>
                    </div>

                    {/* Coordinate HUD */}
                    <div className="w-full flex justify-between items-center text-[11px] text-text-disabled font-mono">
                      <span>HUD: {hoverMm ? `${hoverMm.x} mm, ${hoverMm.y} mm` : "hover to display position"}</span>
                      <span>SIZE: {customTargetWidth}x{customTargetHeight} mm</span>
                    </div>

                    <div className="flex gap-2 w-full pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          if (customTargetType === "circular") {
                            setCustomTargetRings([]);
                          } else {
                            setCustomTargetRegions([]);
                          }
                        }}
                        className="flex-1 py-1 rounded bg-red-950/20 border border-red-500/20 hover:bg-red-900/20 text-error-val hover:text-error-val text-xs transition"
                      >
                        CLEAR ALL ZONES
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (customTargetType === "circular") {
                            setCustomTargetRings([
                              { value: 10, outer_radius_mm: 2.5 },
                              { value: 9, outer_radius_mm: 5.0 },
                              { value: 8, outer_radius_mm: 7.5 },
                              { value: 7, outer_radius_mm: 10.0 },
                              { value: 6, outer_radius_mm: 12.5 },
                              { value: 5, outer_radius_mm: 15.0 },
                              { value: 4, outer_radius_mm: 17.5 },
                              { value: 3, outer_radius_mm: 20.0 },
                              { value: 2, outer_radius_mm: 22.5 },
                              { value: 1, outer_radius_mm: 25.0 }
                            ]);
                            setCircularCenterMm({ x: customTargetWidth/2, y: customTargetHeight/2 });
                          } else {
                            setCustomTargetRegions([
                              { id: 1, name: "Outer Torso", value: 4, x_min_mm: 40.0, y_min_mm: 42.5, x_max_mm: 540.0, y_max_mm: 842.5 },
                              { id: 2, name: "Inner Center", value: 5, x_min_mm: 190.0, y_min_mm: 292.5, x_max_mm: 390.0, y_max_mm: 592.5 }
                            ]);
                          }
                        }}
                        className="flex-1 py-1 rounded bg-surface-secondary border border-border-custom hover:bg-surface-secondary text-text-secondary text-xs transition"
                      >
                        RESET TEMPLATE
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex justify-end gap-3 pt-3 border-t border-divider-custom">
                  <button
                    type="button"
                    onClick={() => setShowCreateTargetModal(false)}
                    className="px-4 py-2 border border-border-custom hover:bg-surface-secondary rounded text-xs text-text-disabled hover:text-text-primary transition"
                  >
                    CANCEL
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 rounded text-xs text-text-primary font-bold transition"
                  >
                    SAVE TARGET
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      </ErrorBoundary>

      {/* Stage 4-A: bottom role hotbar + a matching content spacer so the
          bar can never cover the last row of dashboard content or primary
          actions. The bar renders nothing when no role is recognized. */}
      {hotbarRole ? <div aria-hidden="true" className="h-20 shrink-0" /> : null}
      <RoleHotbar
        role={hotbarRole}
        hasActiveSession={Boolean(activeSession)}
        aiVerifierEnabled={aiVerifierEnabled}
        instructorTab={instructorTab}
        sessionDetailsTab={sessionDetailsTab}
        adminTab={adminTab}
        reviewCount={reviewShots.length}
        onNewSession={openCreateSession}
        onEndSession={handleEndSession}
        onInstructorTab={handleInstructorTabChange}
        onShooterTab={setSessionDetailsTab}
        onAdminTab={setAdminTab}
        onManageTargets={openManageTargets}
        onToggleAiVerifier={toggleAiVerifier}
        onImportCsv={handleCsvUpload}
        onScrollTo={scrollToHotbarSection}
      />

      <ToastHost toasts={toasts} onDone={dismissToast} />
    </main>
  );
}