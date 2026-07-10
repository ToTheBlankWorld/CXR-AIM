"use client";
import { BACKEND_URL, WS_URL } from "@/config";

import React, { useEffect, useState, useRef } from "react";
import { useStore, Shot, Session, Candidate } from "@/store/useStore";
import { getDeterministicMockShots } from "@/store/mockData";
import ShooterDashboard from "@/components/dashboard/ShooterDashboard";
import TechnicianDashboard from "@/components/dashboard/TechnicianDashboard";
import InstructorDashboard from "@/components/dashboard/InstructorDashboard";
import ConnectionStatus from "@/components/dashboard/ConnectionStatus";
import TargetPreview from "@/components/dashboard/TargetPreview";
import ToastHost, { ToastItem, ToastVariant } from "@/components/dashboard/ToastHost";
import { playCaptureSound, playSuccessSound, playNeutralSound, playErrorSound } from "@/lib/sound";
import { PlusCircle, Upload, Play, Terminal, CircleCheck, AlertTriangle, Trash, Users, ShieldAlert, Eye, Camera, Flame, Menu, X, ChevronDown, ChevronUp, Sun, Moon } from "lucide-react";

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
    updateShot
  } = useStore();

  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [activeShooterCandidate, setActiveShooterCandidate] = useState<any | null>(null);
  const [instructorTab, setInstructorTab] = useState<"session" | "review">("session");
  const [reviewShots, setReviewShots] = useState<Shot[]>([]);
  const [activeUnitShooters, setActiveUnitShooters] = useState<any[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);

  // Toast + sound alert system (ported from CXR-AIM).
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

  useEffect(() => {
    const savedTheme = localStorage.getItem("pilss-theme") as "dark" | "light" | null;
    const initialTheme = savedTheme || "dark";
    setTheme(initialTheme);
    if (initialTheme === "light") {
      document.documentElement.classList.add("light");
      document.body.classList.add("light");
    } else {
      document.documentElement.classList.remove("light");
      document.body.classList.remove("light");
    }
    // Dispatch custom theme change event to trigger updates
    window.dispatchEvent(new Event("pilss-theme-change"));
  }, []);

  const toggleTheme = () => {
    const nextTheme = theme === "dark" ? "light" : "dark";
    setTheme(nextTheme);
    localStorage.setItem("pilss-theme", nextTheme);
    if (nextTheme === "light") {
      document.documentElement.classList.add("light");
      document.body.classList.add("light");
    } else {
      document.documentElement.classList.remove("light");
      document.body.classList.remove("light");
    }
    // Dispatch custom theme change event to trigger updates
    window.dispatchEvent(new Event("pilss-theme-change"));
  };

  useEffect(() => {
    const fetchShooters = async () => {
      if (!activeSession?.unit_number) {
        setActiveUnitShooters([]);
        return;
      }
      try {
        const res = await fetch(`${BACKEND_URL}/api/v1/units/${activeSession.unit_number}/shooters`);
        if (res.ok) {
          const data = await res.json();
          setActiveUnitShooters(data);
          if (data.length > 0) {
            setActiveShooterCandidate((prev: any) => prev || data[0]);
          }
        } else {
          const mockShooters = getUnitCandidates(activeSession.unit_number);
          setActiveUnitShooters(mockShooters);
          if (mockShooters.length > 0) {
            setActiveShooterCandidate((prev: any) => prev || mockShooters[0]);
          }
        }
      } catch (err) {
        console.error("Failed to fetch unit shooters, using mock:", err);
        const mockShooters = getUnitCandidates(activeSession.unit_number);
        setActiveUnitShooters(mockShooters);
        if (mockShooters.length > 0) {
          setActiveShooterCandidate((prev: any) => prev || mockShooters[0]);
        }
      }
    };
    fetchShooters();
  }, [activeSession?.unit_number]);

  const handleCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const formData = new FormData();
    formData.append("file", file);

    try {
      addLog(`Uploading shooters CSV "${file.name}"...`);
      const res = await fetch(`${BACKEND_URL}/api/v1/units/upload-csv`, {
        method: "POST",
        body: formData
      });

      if (res.ok) {
        const data = await res.json();
        addLog(`Import success: ${data.message}`);
        alert(data.message);
        
        if (activeSession?.unit_number && data.units.includes(activeSession.unit_number)) {
          const shooterRes = await fetch(`${BACKEND_URL}/api/v1/units/${activeSession.unit_number}/shooters`);
          if (shooterRes.ok) {
            const shooterData = await shooterRes.json();
            setActiveUnitShooters(shooterData);
          }
        }
      } else {
        const errData = await res.json();
        addLog(`CSV Import failed: ${errData.detail || "Unknown error"}`);
        alert(`CSV Import failed: ${errData.detail || "Unknown error"}`);
      }
    } catch (err) {
      console.error("Failed to upload CSV:", err);
      addLog(`CSV Import error: Connection failed`);
      alert("CSV Import error: Connection failed");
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

  // Helper for target number extraction
  const getTargetNumber = (shooter: any | null | undefined): string => {
    if (!shooter) return "All";
    const sId = (shooter.shooter_id || shooter.id || "").toString();
    if (sId.endsWith("-01") || sId.endsWith("-A") || sId.endsWith("01") || sId.endsWith("A")) return "1";
    if (sId.endsWith("-02") || sId.endsWith("-B") || sId.endsWith("02") || sId.endsWith("B")) return "2";
    if (sId.endsWith("-03") || sId.endsWith("-C") || sId.endsWith("03") || sId.endsWith("C")) return "3";
    
    // Dynamic matching of trailing number/letter
    const match = sId.match(/(\d+|[A-Z])$/i);
    if (match) {
      const val = match[1];
      if (val === "1" || val.toUpperCase() === "A") return "1";
      if (val === "2" || val.toUpperCase() === "B") return "2";
      if (val === "3" || val.toUpperCase() === "C") return "3";
      return val;
    }
    return "All";
  };

  // Mobile stats configuration loading from localStorage
  const [pointAllocations, setPointAllocations] = useState<{ [key: number]: number }>({
    10: 10, 9: 9, 8: 8, 7: 7, 6: 6, 5: 5, 4: 4, 3: 3, 2: 2, 1: 1, 0: 0
  });
  const [scoreMultiplier, setScoreMultiplier] = useState<number>(1.0);

  useEffect(() => {
    const savedAllocations = localStorage.getItem("pilss_point_allocations");
    const savedMultiplier = localStorage.getItem("pilss_score_multiplier");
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



  const getUnitCandidates = (unitNumber: string | null) => {
    if (!unitNumber) return [];
    const normalized = unitNumber.trim().toUpperCase();
    if (normalized === "1B") {
      return [
        { id: "P006", name: "Pvt Patil", status: "Active" },
        { id: "P007", name: "Pvt Sharma", status: "Ready" },
        { id: "P008", name: "Pvt Rao", status: "Ready" },
        { id: "P009", name: "Pvt Nair", status: "Pending" },
        { id: "P010", name: "Pvt Joshi", status: "Pending" },
      ];
    }
    if (normalized === "1A") {
      return [
        { id: "P001", name: "Pvt Kumar", status: "Active" },
        { id: "P002", name: "Pvt Singh", status: "Ready" },
        { id: "P003", name: "Pvt Ali", status: "Ready" },
        { id: "P004", name: "Pvt Khan", status: "Pending" },
        { id: "P005", name: "Pvt Das", status: "Pending" },
      ];
    }
    return [
      { id: `${normalized}-01`, name: `Shooter ${normalized}-A`, status: "Active" },
      { id: `${normalized}-02`, name: `Shooter ${normalized}-B`, status: "Ready" },
      { id: `${normalized}-03`, name: `Shooter ${normalized}-C`, status: "Ready" },
      { id: `${normalized}-04`, name: `Shooter ${normalized}-D`, status: "Pending" },
      { id: `${normalized}-05`, name: `Shooter ${normalized}-E`, status: "Pending" },
    ];
  };

  const fetchReviewShots = async () => {
    try {
      const res = await fetch(`${BACKEND_URL}/api/v1/shots/review`);
      if (res.ok) {
        const data = await res.json();
        setReviewShots(data);
      }
    } catch (err) {
      console.error("Failed to fetch review shots:", err);
    }
  };

  const handleApproveReviewShot = async (shot: Shot) => {
    try {
      const res = await fetch(`${BACKEND_URL}/api/v1/shots/${shot.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ boundary_status: "certain" })
      });
      if (res.ok) {
        addLog(`Approved shot #${shot.shot_number} from session "${shot.session_id.slice(0, 8)}..."`);
        fetchReviewShots();
        if (activeSession && shot.session_id === activeSession.id) {
          setShots(shots.map(s => s.id === shot.id ? { ...s, boundary_status: "certain" } : s));
        }
      }
    } catch (err) {
      console.error("Failed to approve shot:", err);
    }
  };

  const handleExcludeReviewShot = async (shot: Shot) => {
    try {
      const res = await fetch(`${BACKEND_URL}/api/v1/shots/${shot.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_valid: false, boundary_status: "certain" })
      });
      if (res.ok) {
        addLog(`Excluded shot #${shot.shot_number} from session "${shot.session_id.slice(0, 8)}..."`);
        fetchReviewShots();
        if (activeSession && shot.session_id === activeSession.id) {
          setShots(shots.map(s => s.id === shot.id ? { ...s, is_valid: false, boundary_status: "certain" } : s));
        }
      }
    } catch (err) {
      console.error("Failed to exclude shot:", err);
    }
  };

  const handleViewReviewShot = async (shot: Shot) => {
    try {
      if (activeSession && shot.session_id === activeSession.id) {
        const unitCand = getUnitCandidates(activeSession.unit_number);
        setActiveShooterCandidate(unitCand[0] || { id: "T-01", name: "Shooter Alpha" });
        setInstructorTab("session");
      } else {
        addLog(`Warning: Shot #${shot.shot_number} belongs to session ${shot.session_id.slice(0, 8)} which is not currently active.`);
        setActiveShooterCandidate({ id: "T-Review", name: `Shooter Review (${shot.session_id.slice(0, 8)})` });
      }
    } catch (err) {
      console.error("Failed to view review shot:", err);
    }
  };

  useEffect(() => {
    if (userRole === "instructor") {
      fetchReviewShots();
    }
  }, [userRole, instructorTab, shots.length]);

  const [newSessionName, setNewSessionName] = useState("");
  const [newSessionTargetType, setNewSessionTargetType] = useState("figure_eleven");
  const [newSessionBulletCaliber, setNewSessionBulletCaliber] = useState(5.56);
  const [newSessionRange, setNewSessionRange] = useState("100m");
  const [newSessionDrillType, setNewSessionDrillType] = useState("stationary");
  const [newSessionBulletsPerDrill, setNewSessionBulletsPerDrill] = useState<number>(5);
  const [newSessionUnitNumber, setNewSessionUnitNumber] = useState("");
  const [newSessionDate, setNewSessionDate] = useState("");
  const [targetDefinitions, setTargetDefinitions] = useState<any[]>([]);
  const [showCreateModal, setShowCreateModal] = useState(false);

  // New Session Creation Wizard states
  const [setupStep, setSetupStep] = useState<1 | 2 | 3>(1);
  const [createdSessionId, setCreatedSessionId] = useState<string | null>(null);
  const [createdUnitNumber, setCreatedUnitNumber] = useState<string | null>(null);
  const [unitPersonnel, setUnitPersonnel] = useState<{ id: string; name: string }[]>([]);
  const [laneAssignments, setLaneAssignments] = useState<{ [lane: number]: { id: string; name: string } }>({});
  const [availableShootersSearch, setAvailableShootersSearch] = useState("");
  const [assigningLane, setAssigningLane] = useState<number | null>(null);
  const [isSavingAssignments, setIsSavingAssignments] = useState(false);
  const [aiVerifierEnabled, setAiVerifierEnabled] = useState(false);
  const [sessionDetailsTab, setSessionDetailsTab] = useState<"shots" | "candidates" | "stats">("stats");
  const [showCameraControls, setShowCameraControls] = useState(false);
  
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

  const checkCameraStatus = async () => {
    try {
      const res = await fetch(`${BACKEND_URL}/api/v1/camera/ping`);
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

  // Fetch target config details
  const fetchTargetDefinition = async (targetType: string) => {
    try {
      const res = await fetch(`${BACKEND_URL}/api/v1/targets/${targetType}`);
      if (res.ok) {
        const data = await res.json();
        setTargetDefinition(data);
      }
    } catch (e) {
      console.error("Failed to load target definition", e);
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

    async function loadTargets() {
      try {
        const res = await fetch(`${BACKEND_URL}/api/v1/targets`);
        if (res.ok) {
          const data = await res.json();
          setTargetDefinitions(data);
        }
      } catch (err) {
        console.error("Failed to load target definitions:", err);
      }
    }

    async function loadAiVerifierStatus() {
      try {
        const res = await fetch(`${BACKEND_URL}/api/v1/config/ai-verifier`);
        if (res.ok) {
          const data = await res.json();
          setAiVerifierEnabled(data.enabled);
        }
      } catch (err) {
        console.error("Failed to load AI verifier status:", err);
      }
    }

    async function initSession() {
      addLog("Initializing Shooting Target Analysis Platform...");
      try {
        const res = await fetch(`${BACKEND_URL}/api/v1/sessions/active`);
        if (res.ok) {
          const session: Session = await res.json();
          if (session) {
            addLog(`Found active session: "${session.name}"`);
            setActiveSession(session);
            await fetchSessionDetails(session.id);
            await fetchTargetDefinition(session.target_type);
          } else {
            addLog("No active session detected. Awaiting configuration...");
          }
        }
      } catch (error) {
        addLog("Error connecting to backend API. Ensure Uvicorn server is running on port 8000.");
        console.error("Session init failed:", error);
      }
    }
    // The backend can take 30-60s on a cold start (torch + YOLO model load). Poll its
    // health endpoint until it responds instead of firing every initial fetch once into
    // a dead server and leaving the dashboard empty until a manual refresh.
    let cancelled = false;
    async function bootstrap() {
      for (let attempt = 0; attempt < 60 && !cancelled; attempt++) {
        try {
          const res = await fetch(`${BACKEND_URL}/api/v1/health`);
          if (res.ok) break;
        } catch {
          if (attempt === 0) addLog("Backend not reachable yet — waiting for it to come online...");
        }
        await new Promise((r) => setTimeout(r, 2000));
      }
      if (cancelled) return;
      loadTargets();
      loadAiVerifierStatus();
      checkCameraStatus();
      initSession();
    }
    bootstrap();

    return () => {
      cancelled = true;
      if (wsRef.current) wsRef.current.close();
      if (reconnectTimeoutRef.current) clearTimeout(reconnectTimeoutRef.current);
    };
  }, []);

  // 2. Fetch shots and image baseline info
  const fetchSessionDetails = async (sessionId: string) => {
    try {
      // Fetch shots
      const shotsRes = await fetch(`${BACKEND_URL}/api/v1/sessions/${sessionId}/shots`);
      if (shotsRes.ok) {
        const shotsData: Shot[] = await shotsRes.json();
        setShots(shotsData);
        addLog(`Loaded ${shotsData.length} existing shots for this session.`);
      }

      // Fetch statistics
      const statsRes = await fetch(`${BACKEND_URL}/api/v1/sessions/${sessionId}/statistics`);
      if (statsRes.ok) {
        const statsData = await statsRes.json();
        setStatistics(statsData);
      }

      // Check if baseline exists on backend
      const baselineRes = await fetch(`${BACKEND_URL}/api/v1/sessions/${sessionId}/baseline`);
      if (baselineRes.ok) {
        const baselineData = await baselineRes.json();
        if (baselineData && baselineData.file_path) {
          setBaselineUrl(withCacheBuster(baselineData.file_path));
          addLog("Loaded existing target baseline calibration.");
        } else {
          setBaselineUrl(null);
          addLog("No baseline calibration found. Connect camera and calibrate target.");
        }
      } else {
        setBaselineUrl(null);
      }
    } catch (e) {
      console.error("Failed to load session details", e);
    }
  };

  useEffect(() => {
    if (userRole === "shooter" || activeShooterCandidate !== null) {
      if (sessionDetailsTab === "candidates") {
        setSessionDetailsTab("stats");
      }
    }
  }, [userRole, activeShooterCandidate, sessionDetailsTab]);

  // 3. Connect to WebSockets
  useEffect(() => {
    if (!activeSession) {
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      return;
    }

    const connectWebSocket = () => {
      setWsStatus("connecting");
      addLog(`Connecting WebSocket subscription for session ${activeSession.id.slice(0, 8)}...`);

      const ws = new WebSocket(`${WS_URL}/ws/session/${activeSession.id}`);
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
            if (typeof payload.data.method === "string" && payload.data.method.startsWith("fallback")) {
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

      ws.onerror = (error) => {
        console.error("WebSocket error:", error);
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
  }, [activeSession]);

  // 4. API Event: Create Session
  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSessionName.trim()) return;

    try {
      addLog(`Creating session "${newSessionName}"...`);
      const res = await fetch(`${BACKEND_URL}/api/v1/sessions`, {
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

  const handleCreateSessionWizardStep1 = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSessionUnitNumber.trim()) return;

    try {
      addLog(`Creating draft session for Unit "${newSessionUnitNumber}"...`);
      
      const targetNameMap: { [key: string]: string } = {
        "figure_eleven": "Figure Eleven",
        "issf_10m_air_rifle": "ISSF 10m Air Rifle",
        "real_figure_11": "Real Figure 11"
      };
      const displayTargetName = targetNameMap[newSessionTargetType] || newSessionTargetType;

      const res = await fetch(`${BACKEND_URL}/api/sessions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ 
          unitNumber: newSessionUnitNumber,
          targetType: displayTargetName,
          range: newSessionRange,
          drillType: newSessionDrillType,
          roundsPerShooter: newSessionBulletsPerDrill,
          caliber: newSessionBulletCaliber.toString(),
          sessionDate: newSessionDate ? newSessionDate.replace("T", " ") : undefined
        })
      });

      if (res.ok) {
        const data = await res.json();
        setCreatedSessionId(data.sessionId);
        setCreatedUnitNumber(data.unitNumber);
        addLog(`Session created: ${data.sessionId} for Unit ${data.unitNumber}.`);
        
        // Fetch unit personnel
        addLog(`Loading personnel for Unit ${data.unitNumber}...`);
        const personnelRes = await fetch(`${BACKEND_URL}/api/units/${data.unitNumber}/personnel`);
        if (personnelRes.ok) {
          const personnelData = await personnelRes.json();
          setUnitPersonnel(personnelData);
          addLog(`Loaded ${personnelData.length} personnel.`);
        } else {
          setUnitPersonnel([]);
        }
        
        // Clear old lane assignments
        setLaneAssignments({});
        setAvailableShootersSearch("");
        
        // Go to page 2
        setSetupStep(2);
      } else {
        const err = await res.json();
        alert(`Failed to create session: ${err.detail || "Unknown error"}`);
      }
    } catch (error) {
      addLog("Failed to connect to backend for session creation.");
      console.error(error);
      alert("Failed to connect to backend for session creation.");
    }
  };

  const handleStartSessionWizard = async () => {
    if (!createdSessionId) return;
    
    const assignedShooters = Object.entries(laneAssignments);
    if (assignedShooters.length < 1) {
      alert("Cannot start session. Minimum 1 assigned shooter is required.");
      return;
    }
    
    setIsSavingAssignments(true);
    try {
      addLog(`Saving lane assignments for session ${createdSessionId}...`);
      
      const payload = assignedShooters.map(([lane, shooter]) => ({
        lane: parseInt(lane),
        targetId: `T${parseInt(lane).toString().padStart(2, '0')}`,
        shooterId: shooter.id
      }));
      
      const saveRes = await fetch(`${BACKEND_URL}/api/sessions/${createdSessionId}/lane-assignments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      
      if (!saveRes.ok) {
        const err = await saveRes.json();
        alert(`Failed to save lane assignments: ${err.detail || "Unknown error"}`);
        setIsSavingAssignments(false);
        return;
      }
      
      addLog("Lane assignments saved successfully. Starting session...");
      
      const startRes = await fetch(`${BACKEND_URL}/api/sessions/${createdSessionId}/start`, {
        method: "POST"
      });
      
      if (startRes.ok) {
        addLog("Session started successfully!");
        
        const sessRes = await fetch(`${BACKEND_URL}/api/v1/sessions/active`);
        if (sessRes.ok) {
          const session = await sessRes.json();
          setActiveSession(session);
          setShots([]);
          setCandidates([]);
          setBaselineUrl(null);
          setCurrentFrameUrl(null);
          await fetchTargetDefinition(session.target_type);
          
          const shooterRes = await fetch(`${BACKEND_URL}/api/v1/units/${session.unit_number}/shooters`);
          if (shooterRes.ok) {
            const shooterData = await shooterRes.json();
            setActiveUnitShooters(shooterData);
          }
          
          setShowCreateModal(false);
          setSetupStep(1);
          setCreatedSessionId(null);
          setCreatedUnitNumber(null);
          setLaneAssignments({});
          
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
      } else {
        const err = await startRes.json();
        alert(`Failed to start session: ${err.detail || "Unknown error"}`);
      }
    } catch (err) {
      console.error("Error starting session:", err);
      alert("Connection error occurred while starting the session.");
    } finally {
      setIsSavingAssignments(false);
    }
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
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(targetPayload)
      });

      if (res.ok) {
        addLog(`Custom target "${customTargetName}" successfully added.`);
        const targetsRes = await fetch(`${BACKEND_URL}/api/v1/targets`);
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
    if (!window.confirm(`Are you sure you want to delete target definition '${targetId}'?`)) {
      return;
    }
    try {
      addLog(`Deleting custom target "${targetId}"...`);
      const res = await fetch(`${BACKEND_URL}/api/v1/targets/${targetId}`, {
        method: "DELETE"
      });
      if (res.ok) {
        addLog(`Custom target "${targetId}" successfully deleted.`);
        const targetsRes = await fetch(`${BACKEND_URL}/api/v1/targets`);
        if (targetsRes.ok) {
          const data = await targetsRes.json();
          setTargetDefinitions(data);
          if (newSessionTargetType === targetId) {
            setNewSessionTargetType("figure_eleven");
          }
        }
      } else {
        const errData = await res.json();
        alert(`Failed to delete target: ${errData.detail || 'Unknown error'}`);
      }
    } catch (err) {
      console.error("Error deleting target:", err);
      alert("Error connecting to server to delete target");
    }
  };


  // 5. API Event: Upload Baseline Image
  const handleBaselineUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0 || !activeSession) return;

    const file = files[0];
    const formData = new FormData();
    formData.append("file", file);

    setIsUploadingBaseline(true);
    addLog(`Uploading baseline target frame: "${file.name}"...`);

    try {
      const res = await fetch(`${BACKEND_URL}/api/v1/sessions/${activeSession.id}/baseline`, {
        method: "POST",
        body: formData
      });

      if (res.ok) {
        const data = await res.json();
        // Extract static path
        setBaselineUrl(withCacheBuster(data.file_path));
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
      alert("Please upload a baseline target image before analyzing shooting frames.");
      return;
    }

    const file = files[0];
    const formData = new FormData();
    formData.append("file", file);

    setIsDetecting(true);
    addLog(`Ingesting capture frame: "${file.name}"...`);

    try {
      const res = await fetch(`${BACKEND_URL}/api/v1/sessions/${activeSession.id}/detect`, {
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
          setCurrentFrameUrl(data.current_frame_url);
        }
      } else {
        const errorData = await res.json();
        addLog(`Error during CV detection: ${errorData.detail || "Server error"}`);
      }
    } catch (err) {
      addLog("Error running target detection pipeline.");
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
        const res = await fetch(`${BACKEND_URL}/api/v1/camera/stop`, { method: "POST" });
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
        const res = await fetch(url, { method: "POST" });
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
    try {
      const res = await fetch(`${BACKEND_URL}/api/v1/camera/calibrate?session_id=${activeSession.id}&bypass_apriltag=${bypassAprilTag}`, { method: "POST" });
      if (res.ok) {
        const data = await res.json();
        setBaselineUrl(withCacheBuster(data.file_path));
        setCurrentFrameUrl(null);
        if (typeof data.method === "string" && data.method.startsWith("fallback")) {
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
      const res = await fetch(`${BACKEND_URL}/api/v1/camera/before_fire?session_id=${activeSession.id}`, { method: "POST" });
      if (res.ok) {
        const data = await res.json();
        setBaselineUrl(withCacheBuster(data.file_path));
        setCurrentFrameUrl(null);
        if (typeof data.method === "string" && data.method.startsWith("fallback")) {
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
      await fetch(`${BACKEND_URL}/api/v1/camera/zoom?factor=${val}`, { method: "POST" });
    } catch (err) {
      console.error("Failed to update camera zoom:", err);
    }
  };

  // Fetch with a hard timeout so a stalled backend can never leave a button stuck
  // in its "working..." state forever (the "Trigger Fired stops responding" bug).
  const fetchWithTimeout = async (url: string, options: RequestInit = {}, timeoutMs = 60000) => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, { ...options, signal: controller.signal });
    } finally {
      window.clearTimeout(timer);
    }
  };

  const handleFire = async () => {
    if (!activeSession || !isCameraActive || !baselineUrl) return;
    setIsDetecting(true);
    addLog("FIRED! Capturing camera frame and analyzing bullet hole impacts...");
    try {
      const res = await fetchWithTimeout(`${BACKEND_URL}/api/v1/camera/fire?session_id=${activeSession.id}`, { method: "POST" }, 120000);
      if (res.ok) {
        const data = await res.json();
        addLog(`Analysis complete. Found ${data.new_shots_count} new bullet holes in frame.`);
        if (data.shots_detected && data.shots_detected.length > 0) {
          data.shots_detected.forEach((shot: Shot) => {
            addShot(shot);
          });
        } else {
          notify("info", "No New Holes Detected", "Frame analyzed — no new impacts found. Check lighting/baseline and fire again.");
        }
        if (data.candidates_detected) {
          setCandidates(data.candidates_detected);
        }
        if (data.current_frame_url) {
          setCurrentFrameUrl(data.current_frame_url);
        }
      } else {
        const errorData = await res.json().catch(() => ({}));
        addLog(`Analysis failed: ${errorData.detail || "Server error"}`);
        notify("error", "Analysis Failed", errorData.detail || "Server error during detection.");
      }
    } catch (err) {
      if ((err as Error)?.name === "AbortError") {
        addLog("Analysis timed out after 120s. The server may still be busy — try again shortly.");
        notify("error", "Analysis Timed Out", "No response from server in 120s. Try again shortly.");
      } else {
        addLog("Error executing target detection pipeline.");
        notify("error", "Detection Error", "Could not reach the backend.");
      }
      console.error(err);
    } finally {
      setIsDetecting(false);
    }
  };

  const toggleAiVerifier = async () => {
    try {
      const nextVal = !aiVerifierEnabled;
      const res = await fetch(`${BACKEND_URL}/api/v1/config/ai-verifier?enabled=${nextVal}`, {
        method: "POST"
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


  return (
    <main className="min-h-screen flex flex-col p-4 md:p-6 lg:p-8 space-y-6">
      
      {/* Top Banner Header */}
      <header className="flex flex-col gap-4 border-b border-divider-custom pb-4">
        <div className="flex flex-row justify-between items-center gap-4 w-full">
          <div>
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-neon animate-pulse neon-glow" />
              <h1 className="text-lg md:text-2xl font-bold font-mono tracking-wider uppercase text-text-primary">
                PILSS Platform
              </h1>
              <span className="text-[9px] md:text-[10px] px-1.5 py-0.5 border border-border-custom rounded-full font-mono bg-surface-secondary text-text-disabled">
                v1.0.0
              </span>
            </div>
            <p className="hidden md:block text-xs text-text-disabled font-mono mt-0.5">
              Precision-Impact-Localization-and-Scoring-System
            </p>
          </div>

          <div className="flex items-center gap-3">
            {/* Theme Toggle Button */}
            <button
              onClick={toggleTheme}
              className="flex items-center justify-center p-2 rounded-lg border border-border-custom bg-surface-secondary hover:bg-surface-secondary text-text-secondary hover:text-text-primary transition active:scale-95 shadow-md cursor-pointer"
              aria-label="Toggle Theme Mode"
              title={theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
            >
              {theme === "dark" ? (
                <Sun className="w-5 h-5 text-warning-val" />
              ) : (
                <Moon className="w-5 h-5 text-indigo-600" />
              )}
            </button>

            <ConnectionStatus />
            
            {/* Hamburger Menu Controls */}
            <div className="relative font-mono">
              <button
                onClick={() => setMenuOpen(!menuOpen)}
                className="flex items-center justify-center p-2 rounded-lg border border-border-custom bg-surface-secondary hover:bg-surface-secondary text-text-secondary hover:text-text-primary transition active:scale-95 shadow-md"
                aria-label="Toggle Controls Menu"
              >
                {menuOpen ? <X className="w-5 h-5 text-neon" /> : <Menu className="w-5 h-5" />}
              </button>

              {menuOpen && (
                <div className="glass-panel z-50 p-4 w-72 absolute right-0 top-11 flex flex-col gap-4 border border-border-custom shadow-2xl bg-surface/95 backdrop-blur-md rounded-xl animate-fade-in font-mono">
                  
                  {/* Section 1: User Role Selection */}
                  <div className="flex flex-col gap-2">
                    <span className="text-[9px] uppercase text-text-disabled tracking-wider font-bold">Select User Role</span>
                    <div className="flex flex-col bg-surface-secondary border border-divider-custom rounded-lg p-1 gap-1">
                      <button
                        onClick={() => {
                          setUserRole("technician");
                          setMenuOpen(false);
                        }}
                        className={`px-3 py-2 rounded-md text-xs font-bold transition-all text-left flex justify-between items-center ${
                          userRole === "technician"
                            ? "bg-error-val text-white shadow-md"
                            : "text-text-disabled hover:text-text-primary hover:bg-surface-secondary"
                        }`}
                      >
                        <span>TECHNICIAN</span>
                        {userRole === "technician" && <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />}
                      </button>
                      <button
                        onClick={() => {
                          setUserRole("instructor");
                          setMenuOpen(false);
                        }}
                        className={`px-3 py-2 rounded-md text-xs font-bold transition-all text-left flex justify-between items-center ${
                          userRole === "instructor"
                            ? "bg-primary text-white shadow-md"
                            : "text-text-disabled hover:text-text-primary hover:bg-surface-secondary"
                        }`}
                      >
                        <span>INSTRUCTOR</span>
                        {userRole === "instructor" && <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />}
                      </button>
                      <button
                        onClick={() => {
                          setUserRole("shooter");
                          setMenuOpen(false);
                        }}
                        className={`px-3 py-2 rounded-md text-xs font-bold transition-all text-left flex justify-between items-center ${
                          userRole === "shooter"
                            ? "bg-success-val text-white shadow-md"
                            : "text-text-disabled hover:text-text-primary hover:bg-surface-secondary"
                        }`}
                      >
                        <span>SHOOTER</span>
                        {userRole === "shooter" && <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />}
                      </button>
                    </div>
                  </div>

                  {/* Section 2: Shooter / Target Profile Selector */}
                  {(userRole === "shooter" || userRole === "instructor") && (
                    <div className="flex flex-col gap-2 pt-3 border-t border-divider-custom">
                      <span className="text-[9px] uppercase text-text-disabled tracking-wider font-bold">Shooter / Target Profile</span>
                      <div className="flex flex-col gap-2 bg-surface-secondary border border-divider-custom rounded-lg p-2.5">
                        <span className="text-[10px] text-text-disabled truncate">
                          Active: <span className="text-text-primary font-bold">{activeShooterCandidate?.shooter_name || activeShooterCandidate?.name || "All Target Shots"}</span>
                        </span>
                        
                        <select
                          value={activeShooterCandidate?.id || ""}
                          onChange={(e) => {
                            const selected = activeUnitShooters.find(t => t.id === e.target.value);
                            setActiveShooterCandidate(selected || null);
                            setMenuOpen(false);
                          }}
                          className="w-full bg-surface border border-border-custom rounded-md px-2 py-1.5 text-xs text-text-primary focus:outline-none focus:border-neon transition cursor-pointer"
                        >
                          <option value="">All Target Shots</option>
                          {activeUnitShooters.map((shooter) => (
                            <option key={shooter.id} value={shooter.id}>
                              {shooter.shooter_name || shooter.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}

                  {/* Section 3: AI Verifier (Technician Config) */}
                  {userRole === "technician" && (
                    <div className="flex flex-col gap-2 pt-3 border-t border-divider-custom">
                      <span className="text-[9px] uppercase text-text-disabled tracking-wider font-bold">Technician Tools</span>
                      <button
                        onClick={() => {
                          toggleAiVerifier();
                          setMenuOpen(false);
                        }}
                        className={`flex items-center justify-between w-full px-3 py-2 border rounded-lg text-xs font-mono font-bold transition-all duration-150 active:scale-95 shadow-md ${
                          aiVerifierEnabled
                            ? "bg-success-val/15 border-emerald-500/30 text-success-val hover:bg-emerald-900/20"
                            : "bg-warning-val/15 border-amber-500/30 text-warning-val hover:bg-amber-900/40"
                        }`}
                        title="Toggle whether YOLO/SAHI verifies candidate bullet holes"
                      >
                        <div className="flex items-center gap-2">
                          <span className={`w-1.5 h-1.5 rounded-full ${aiVerifierEnabled ? "bg-emerald-400 animate-pulse neon-glow" : "bg-emerald-400"}`} />
                          <span>AI VERIFIER: {aiVerifierEnabled ? "ACTIVE" : "BYPASSED"}</span>
                        </div>
                      </button>
                    </div>
                  )}

                  {/* Section 4: Workspace Actions */}
                  {(userRole === "technician" || userRole === "instructor") && (
                    <div className="flex flex-col gap-2 pt-3 border-t border-divider-custom">
                      <span className="text-[9px] uppercase text-text-disabled tracking-wider font-bold">Workspace Actions</span>
                      <div className="flex flex-col gap-2">
                        {userRole === "technician" && (
                          <button
                            onClick={() => {
                              setShowCreateTargetModal(true);
                              setMenuOpen(false);
                            }}
                            className="flex items-center justify-center gap-2 px-3 py-2 bg-primary hover:bg-primary-hover text-white text-xs font-bold rounded-lg border border-border-custom shadow-md active:scale-95 transition w-full"
                          >
                            <PlusCircle className="w-3.5 h-3.5" />
                            <span>CREATE TARGET</span>
                          </button>
                        )}

                        {userRole === "technician" && (
                          <button
                            onClick={() => {
                              setShowManageTargetsModal(true);
                              setMenuOpen(false);
                            }}
                            className="flex items-center justify-center gap-2 px-3 py-2 bg-surface-secondary hover:bg-hover-val text-text-primary text-xs font-bold rounded-lg border border-border-custom shadow-md active:scale-95 transition w-full"
                          >
                            <Trash className="w-3.5 h-3.5 text-error-val" />
                            <span>MANAGE TARGETS</span>
                          </button>
                        )}
                        
                        {userRole === "technician" && (
                          <label className="flex items-center justify-center gap-2 px-3 py-2 bg-primary hover:bg-primary-hover text-white text-xs font-bold rounded-lg border border-border-custom shadow-md active:scale-95 transition cursor-pointer w-full text-center">
                            <Upload className="w-3.5 h-3.5" />
                            <span>IMPORT UNIT CSV</span>
                            <input
                              type="file"
                              accept=".csv"
                              onChange={(e) => {
                                handleCsvUpload(e);
                                setMenuOpen(false);
                              }}
                              className="hidden"
                            />
                          </label>
                        )}
                        
                        {(userRole === "technician" || userRole === "instructor") && (
                          <button
                            onClick={() => {
                              setShowCreateModal(true);
                              setMenuOpen(false);
                            }}
                            className="flex items-center justify-center gap-2 px-3 py-2 bg-success-val hover:bg-success-val/85 text-white text-xs font-bold rounded-lg border border-border-custom shadow-md active:scale-95 transition w-full"
                          >
                            <PlusCircle className="w-3.5 h-3.5" />
                            <span>NEW SESSION</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>        
      </header>

      {/* Instructor Sub-navigation Bar */}
      {userRole === "instructor" && (
        <div className="flex flex-wrap items-center justify-between border border-divider-custom bg-surface/85 backdrop-blur-md rounded-lg p-2.5 md:p-3.5 mb-4 md:mb-6 font-mono gap-2 md:gap-4 animate-fade-in text-[10px] md:text-xs">
          <div className="flex items-center gap-2 md:gap-4">
            <span className="text-[10px] md:text-xs text-indigo-600 font-bold uppercase tracking-wider">Instructor Workspace:</span>
            <div className="flex bg-surface-secondary border border-border-custom rounded p-0.5 gap-1">
              <button
                onClick={() => {
                  setInstructorTab("session");
                  setActiveShooterCandidate(null);
                }}
                className={`px-3 py-1 md:px-4 md:py-1.5 rounded text-[10px] md:text-xs font-bold transition-all duration-150 ${
                  instructorTab === "session"
                    ? "bg-indigo-600 text-text-primary shadow"
                    : "text-text-disabled hover:text-text-primary hover:bg-surface-secondary"
                }`}
              >
                SHOOTER DETAILS
              </button>
              <button
                onClick={() => setInstructorTab("review")}
                className={`px-3 py-1 md:px-4 md:py-1.5 rounded text-[10px] md:text-xs font-bold transition-all duration-150 relative ${
                  instructorTab === "review"
                    ? "bg-indigo-600 text-text-primary shadow"
                    : "text-text-disabled hover:text-text-primary hover:bg-surface-secondary"
                }`}
              >
                REVIEW QUEUE
                {reviewShots.length > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 bg-rose-600 text-text-primary font-sans font-extrabold text-[8px] md:text-[9px] w-4 h-4 md:w-4.5 md:h-4.5 flex items-center justify-center rounded-full animate-bounce shadow">
                    {reviewShots.length}
                  </span>
                )}
              </button>
            </div>
          </div>
          <div className="text-[9px] md:text-[10px] text-text-disabled">
            {activeSession ? (
              <span>ACTIVE SESSION: <span className="text-text-primary font-bold">{activeSession.name}</span></span>
            ) : (
              <span>NO SESSION ACTIVE</span>
            )}
          </div>
        </div>
      )}

      {/* Main Grid dashboard layout */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        
        {(userRole === "shooter" || (userRole === "instructor" && activeShooterCandidate !== null)) ? (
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
            getUnitCandidates={getUnitCandidates}
            activeShooterCandidate={activeShooterCandidate}
            setActiveShooterCandidate={setActiveShooterCandidate}
            activeUnitShooters={activeUnitShooters}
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
          />
        )}
      </div>

      {/* New Session Modal Overlay */}
       {showCreateModal && (
        <div className="fixed inset-0 flex items-center justify-center bg-black/70 backdrop-blur-md z-50 p-4 animate-fade-in">
          <div className={`glass-panel w-full max-h-[90vh] overflow-y-auto p-6 border-border-custom relative scrollbar-thin transition-all duration-300 ${
            setupStep === 3 ? "max-w-4xl" : "max-w-md"
          }`}>
            
            {/* Header */}
            <div className="flex justify-between items-center mb-4 pb-3 border-b border-divider-custom">
              <h3 className="text-base font-bold font-mono tracking-wider uppercase text-text-primary">
                {setupStep === 1 && "Step 1: Session Details"}
                {setupStep === 2 && "Step 2: Unit Personnel Loaded"}
                {setupStep === 3 && "Step 3: Lane Assignments"}
              </h3>
              
              {/* Step indicator */}
              <div className="flex items-center gap-1.5 font-mono text-[10px]">
                <span className={`px-2 py-0.5 rounded ${setupStep === 1 ? "bg-indigo-600 text-text-primary font-bold" : "bg-surface-secondary text-text-disabled"}`}>1</span>
                <span className="text-text-secondary">/</span>
                <span className={`px-2 py-0.5 rounded ${setupStep === 2 ? "bg-indigo-600 text-text-primary font-bold" : "bg-surface-secondary text-text-disabled"}`}>2</span>
                <span className="text-text-secondary">/</span>
                <span className={`px-2 py-0.5 rounded ${setupStep === 3 ? "bg-indigo-600 text-text-primary font-bold" : "bg-surface-secondary text-text-disabled"}`}>3</span>
              </div>
            </div>

            {/* STEP 1: SESSION DETAILS */}
            {setupStep === 1 && (
              <form onSubmit={handleCreateSessionWizardStep1} className="space-y-4">
                {/* Row 1: Unit Number & Date/Time */}
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-[10px] font-mono uppercase text-text-disabled">Unit Number</label>
                    <select
                      required
                      value={newSessionUnitNumber}
                      onChange={(e) => setNewSessionUnitNumber(e.target.value)}
                      className="w-full bg-surface-secondary border border-border-custom rounded px-3 py-2 text-xs font-mono text-text-primary focus:outline-none focus:border-neon transition cursor-pointer"
                    >
                      <option value="">Select Unit</option>
                      <option value="1A">Unit 1A (Pvt Kumar, Singh, Ali...)</option>
                      <option value="1B">Unit 1B (Pvt Patil, Sharma, Rao...)</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-mono uppercase text-text-disabled">Date & Time</label>
                    <input
                      type="datetime-local"
                      required
                      value={newSessionDate}
                      onChange={(e) => setNewSessionDate(e.target.value)}
                      className="w-full bg-surface-secondary border border-border-custom rounded px-3 py-2 text-xs font-mono text-text-primary focus:outline-none focus:border-neon transition"
                    />
                  </div>
                </div>

                {/* Row 2: Target Type */}
                <div className="space-y-1">
                  <label className="text-[10px] font-mono uppercase text-text-disabled">Target Type</label>
                  <select
                    value={newSessionTargetType}
                    onChange={(e) => setNewSessionTargetType(e.target.value)}
                    className="w-full bg-surface-secondary border border-border-custom rounded px-3 py-2 text-xs font-mono text-text-primary focus:outline-none focus:border-neon transition"
                  >
                    {targetDefinitions.map((target) => (
                      <option key={target.id} value={target.id}>
                        {target.name} ({target.width_mm}x{target.height_mm} mm)
                      </option>
                    ))}
                    {targetDefinitions.length === 0 && (
                      <>
                        <option value="figure_eleven">Figure Eleven (580x885 mm)</option>
                        <option value="issf_10m_air_rifle">ISSF 10m Air Rifle (80x80 mm)</option>
                        <option value="real_figure_11">Real Figure 11 (580x885 mm)</option>
                      </>
                    )}
                  </select>
                </div>

                {/* Target Preview */}
                <div className="space-y-1">
                  <label className="text-[10px] font-mono uppercase text-text-disabled">Target Preview</label>
                  <TargetPreview 
                    target={
                      targetDefinitions.find(t => t.id === newSessionTargetType) || 
                      (newSessionTargetType === "figure_eleven" ? {
                        name: "Figure Eleven",
                        width_mm: 580.0,
                        height_mm: 885.0,
                        bullseyes: [],
                        scoring_regions: [
                          { id: 1, name: "Outer Torso", value: 4, x_min_mm: 40.0, y_min_mm: 42.5, x_max_mm: 540.0, y_max_mm: 842.5 },
                          { id: 2, name: "Inner Center", value: 5, x_min_mm: 190.0, y_min_mm: 292.5, x_max_mm: 390.0, y_max_mm: 592.5 }
                        ],
                        bullet_compatibility: ["5.56", "7.62", "9.0"],
                        decimal_scoring_supported: false
                      } : newSessionTargetType === "issf_10m_air_rifle" ? {
                        name: "ISSF 10m Air Rifle",
                        width_mm: 80.0,
                        height_mm: 80.0,
                        bullseyes: [{
                          id: 1, center_x_mm: 40, center_y_mm: 40, scoring_rule: "inward",
                          rings: [
                            { value: 10, outer_radius_mm: 0.25 },
                            { value: 9, outer_radius_mm: 2.75 },
                            { value: 8, outer_radius_mm: 5.25 },
                            { value: 7, outer_radius_mm: 7.75 },
                            { value: 6, outer_radius_mm: 10.25 },
                            { value: 5, outer_radius_mm: 12.75 },
                            { value: 4, outer_radius_mm: 15.25 },
                            { value: 3, outer_radius_mm: 17.75 },
                            { value: 2, outer_radius_mm: 20.25 },
                            { value: 1, outer_radius_mm: 22.75 }
                          ]
                        }],
                        bullet_compatibility: ["5.56", "7.62", "9.0"],
                        decimal_scoring_supported: true
                      } : {
                        name: "Real Figure 11",
                        width_mm: 580.0,
                        height_mm: 885.0,
                        bullseyes: [],
                        scoring_regions: [
                          { id: 1, name: "Outer Torso", value: 4, x_min_mm: 40.0, y_min_mm: 42.5, x_max_mm: 540.0, y_max_mm: 842.5 },
                          { id: 2, name: "Inner Center", value: 5, x_min_mm: 190.0, y_min_mm: 292.5, x_max_mm: 390.0, y_max_mm: 592.5 }
                        ],
                        bullet_compatibility: ["5.56", "7.62", "9.0"],
                        decimal_scoring_supported: false
                      })
                    }
                    className="h-32 w-full"
                  />
                </div>

                {/* Range & Drill Type */}
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-[10px] font-mono uppercase text-text-disabled">Range</label>
                    <select
                      value={newSessionRange}
                      onChange={(e) => setNewSessionRange(e.target.value)}
                      className="w-full bg-surface-secondary border border-border-custom rounded px-3 py-2 text-xs font-mono text-text-primary focus:outline-none focus:border-neon transition"
                    >
                      <option value="25m">25m</option>
                      <option value="50m">50m</option>
                      <option value="75m">75m</option>
                      <option value="100m">100m</option>
                      <option value="200m">200m</option>
                      <option value="300m">300m</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-mono uppercase text-text-disabled">Drill Type</label>
                    <select
                      value={newSessionDrillType}
                      onChange={(e) => setNewSessionDrillType(e.target.value)}
                      className="w-full bg-surface-secondary border border-border-custom rounded px-3 py-2 text-xs font-mono text-text-primary focus:outline-none focus:border-neon transition"
                    >
                      <option value="Stationary">Stationary</option>
                      <option value="Moving">Moving</option>
                      <option value="Dynamic">Dynamic</option>
                    </select>
                  </div>
                </div>

                {/* Rounds Per Shooter & Caliber */}
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-[10px] font-mono uppercase text-text-disabled">Rounds Per Shooter</label>
                    <input
                      type="number"
                      required
                      min="1"
                      max="100"
                      value={newSessionBulletsPerDrill}
                      onChange={(e) => setNewSessionBulletsPerDrill(parseInt(e.target.value) || 5)}
                      className="w-full bg-surface-secondary border border-border-custom rounded px-3 py-2 text-xs font-mono text-text-primary focus:outline-none focus:border-neon transition"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-mono uppercase text-text-disabled">Caliber</label>
                    <select
                      value={newSessionBulletCaliber}
                      onChange={(e) => setNewSessionBulletCaliber(parseFloat(e.target.value))}
                      className="w-full bg-surface-secondary border border-border-custom rounded px-3 py-2 text-xs font-mono text-text-primary focus:outline-none focus:border-neon transition"
                    >
                      <option value="5.56">5.56 mm</option>
                      <option value="7.62">7.62 mm</option>
                      <option value="9.0">9.0 mm</option>
                    </select>
                  </div>
                </div>

                <div className="flex justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowCreateModal(false);
                      setSetupStep(1);
                    }}
                    className="px-4 py-2 border border-border-custom hover:bg-surface-secondary rounded text-xs font-mono text-text-disabled hover:text-text-primary transition"
                  >
                    CANCEL
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-text-primary font-mono text-xs font-bold rounded shadow-lg active:scale-95 transition"
                  >
                    CONTINUE
                  </button>
                </div>
              </form>
            )}

            {/* STEP 2: UNIT PERSONNEL */}
            {setupStep === 2 && (
              <div className="space-y-5">
                <div className="p-4 bg-alternate border border-divider-custom rounded-xl space-y-2 font-mono">
                  <div className="flex justify-between items-center text-xs border-b border-divider-custom pb-2">
                    <span className="text-text-disabled uppercase">Unit:</span>
                    <span className="text-text-primary font-bold">{createdUnitNumber}</span>
                  </div>
                  <div className="flex justify-between items-center text-xs pt-1">
                    <span className="text-text-disabled uppercase">Personnel Count:</span>
                    <span className="text-neon font-bold">{unitPersonnel.length}</span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <h4 className="text-[10px] font-mono uppercase text-text-disabled tracking-wider">Personnel Roster:</h4>
                  <div className="bg-surface-secondary border border-border-custom rounded-lg p-3 max-h-[250px] overflow-y-auto font-mono text-xs text-text-secondary divide-y divide-divider-custom scrollbar-thin">
                    {unitPersonnel.map((person) => (
                      <div key={person.id} className="py-2 flex justify-between items-center">
                        <span className="text-text-primary font-semibold">{person.name}</span>
                        <span className="text-text-disabled text-[10px]">ID: {person.id}</span>
                      </div>
                    ))}
                    {unitPersonnel.length === 0 && (
                      <p className="text-center py-6 text-text-disabled">No personnel registered for this unit.</p>
                    )}
                  </div>
                </div>

                <div className="flex justify-between gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setSetupStep(1)}
                    className="px-4 py-2 border border-border-custom hover:bg-surface-secondary rounded text-xs font-mono text-text-disabled hover:text-text-primary transition"
                  >
                    BACK
                  </button>
                  <button
                    type="button"
                    onClick={() => setSetupStep(3)}
                    className="px-5 py-2 bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-text-primary font-mono text-xs font-bold rounded shadow-lg active:scale-95 transition"
                  >
                    CONTINUE TO LANE ASSIGNMENT
                  </button>
                </div>
              </div>
            )}

            {/* STEP 3: LANE ASSIGNMENTS */}
            {setupStep === 3 && (
              <div className="space-y-6">
                
                {/* Summary Bar */}
                <div className="grid grid-cols-3 gap-4 text-center font-mono text-[10.5px]">
                  <div className="bg-emerald-950/20 border border-emerald-500/20 rounded-xl py-2 px-3">
                    <span className="block text-[8px] text-success-val uppercase tracking-wider mb-0.5">Assigned Shooters</span>
                    <span className="text-text-primary font-extrabold text-sm">{Object.keys(laneAssignments).length}</span>
                  </div>
                  <div className="bg-alternate border border-divider-custom rounded-xl py-2 px-3">
                    <span className="block text-[8px] text-text-disabled uppercase tracking-wider mb-0.5">Empty Lanes</span>
                    <span className="text-text-primary font-extrabold text-sm">{20 - Object.keys(laneAssignments).length}</span>
                  </div>
                  <div className="bg-indigo-950/20 border border-indigo-500/20 rounded-xl py-2 px-3">
                    <span className="block text-[8px] text-indigo-600 uppercase tracking-wider mb-0.5">Unassigned</span>
                    <span className="text-text-primary font-extrabold text-sm">{unitPersonnel.length - Object.keys(laneAssignments).length}</span>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-stretch min-h-[400px]">
                  
                  {/* Left Column: Available Shooters */}
                  <div className="md:col-span-4 flex flex-col gap-3 p-4 bg-surface-secondary/50 border border-divider-custom rounded-xl">
                    <div className="leading-tight">
                      <h4 className="text-xs font-bold font-mono text-text-primary uppercase tracking-wider">AVAILABLE SHOOTERS</h4>
                      <p className="text-[9px] text-text-disabled font-mono mt-0.5">Roster of shooters who can be assigned</p>
                    </div>

                    {/* Search input */}
                    <input
                      type="text"
                      placeholder="🔍 Search name..."
                      value={availableShootersSearch}
                      onChange={(e) => setAvailableShootersSearch(e.target.value)}
                      className="w-full bg-surface-secondary border border-border-custom rounded px-2.5 py-1.5 text-xs font-mono text-text-primary focus:outline-none focus:border-neon transition"
                    />

                    {/* Scrollable list */}
                    <div className="flex-1 max-h-[300px] overflow-y-auto space-y-1.5 scrollbar-thin pr-1">
                      {unitPersonnel
                        .filter(p => !Object.values(laneAssignments).some(a => a.id === p.id))
                        .filter(p => p.name.toLowerCase().includes(availableShootersSearch.toLowerCase()))
                        .map(p => (
                          <div key={p.id} className="p-2 bg-alternate hover:bg-surface-secondary border border-divider-custom rounded-lg flex justify-between items-center text-xs font-mono group transition">
                            <div className="flex flex-col min-w-0">
                              <span className="text-text-primary font-semibold truncate">{p.name}</span>
                              <span className="text-text-disabled text-[9px]">ID: {p.id}</span>
                            </div>
                            {assigningLane !== null && (
                              <button
                                onClick={() => {
                                  setLaneAssignments({ ...laneAssignments, [assigningLane]: p });
                                  setAssigningLane(null);
                                }}
                                className="px-2 py-1 bg-indigo-600 hover:bg-indigo-500 text-white rounded text-[10px] font-bold active:scale-95 transition"
                              >
                                ASSIGN
                              </button>
                            )}
                          </div>
                        ))}
                      {unitPersonnel.filter(p => !Object.values(laneAssignments).some(a => a.id === p.id)).length === 0 && (
                        <p className="text-center py-10 text-xs text-text-disabled font-mono">No available shooters.</p>
                      )}
                    </div>
                  </div>

                  {/* Right Column: Lane Table */}
                  <div className="md:col-span-8 flex flex-col p-4 bg-surface-secondary/30 border border-divider-custom rounded-xl">
                    <div className="leading-tight mb-3">
                      <h4 className="text-xs font-bold font-mono text-text-primary uppercase tracking-wider">LANE ASSIGNMENT TABLE</h4>
                      <p className="text-[9px] text-text-disabled font-mono mt-0.5">Assign personnel to physical lanes (1-20)</p>
                    </div>

                    <div className="flex-1 max-h-[350px] overflow-y-auto border border-divider-custom rounded-lg scrollbar-thin">
                      <table className="w-full border-collapse font-mono text-[11px] text-left">
                        <thead>
                          <tr className="bg-alternate text-text-disabled font-bold border-b border-divider-custom">
                            <th className="py-2.5 px-4 text-center w-16">Lane</th>
                            <th className="py-2.5 px-3 w-20">Target</th>
                            <th className="py-2.5 px-4">Assigned Shooter</th>
                            <th className="py-2.5 px-4 text-right w-24">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-divider-custom">
                          {Array.from({ length: 20 }, (_, i) => {
                            const laneNum = i + 1;
                            const targetId = `T${laneNum.toString().padStart(2, '0')}`;
                            const assigned = laneAssignments[laneNum];
                            
                            return (
                              <tr key={laneNum} className={`hover:bg-alternate transition ${assigningLane === laneNum ? "bg-indigo-600/10" : ""}`}>
                                <td className="py-2 px-4 text-center font-bold text-text-secondary">
                                  {laneNum.toString().padStart(2, '0')}
                                </td>
                                <td className="py-2 px-3 text-indigo-600 font-bold">
                                  {targetId}
                                </td>
                                <td className="py-2 px-4">
                                  {assigned ? (
                                    <span className="text-text-primary font-bold">{assigned.name}</span>
                                  ) : (
                                    <span className="text-text-disabled italic">Empty</span>
                                  )}
                                </td>
                                <td className="py-2 px-4 text-right">
                                  {assigned ? (
                                    <button
                                      onClick={() => {
                                        const nextAssignments = { ...laneAssignments };
                                        delete nextAssignments[laneNum];
                                        setLaneAssignments(nextAssignments);
                                      }}
                                      className="px-2 py-0.5 bg-rose-950/40 border border-rose-500/30 text-rose-400 hover:bg-rose-900/40 rounded text-[9px] font-bold active:scale-95 transition"
                                    >
                                      REMOVE
                                    </button>
                                  ) : (
                                    <button
                                      onClick={() => setAssigningLane(laneNum)}
                                      className={`px-2 py-0.5 rounded text-[9px] font-bold active:scale-95 transition ${
                                        assigningLane === laneNum
                                          ? "bg-warning-val text-text-primary animate-pulse"
                                          : "bg-surface-secondary border border-border-custom text-text-disabled hover:text-text-primary hover:bg-surface-secondary"
                                      }`}
                                    >
                                      {assigningLane === laneNum ? "SELECTING..." : "ASSIGN"}
                                    </button>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>

                </div>

                <div className="flex justify-between items-center pt-2 border-t border-divider-custom">
                  <button
                    type="button"
                    onClick={() => {
                      setSetupStep(2);
                      setAssigningLane(null);
                    }}
                    className="px-4 py-2 border border-border-custom hover:bg-surface-secondary rounded text-xs font-mono text-text-disabled hover:text-text-primary transition"
                  >
                    BACK
                  </button>
                  
                  <div className="flex gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setShowCreateModal(false);
                        setSetupStep(1);
                        setAssigningLane(null);
                      }}
                      className="px-4 py-2 border border-border-custom hover:bg-surface-secondary rounded text-xs font-mono text-text-disabled hover:text-text-primary transition"
                    >
                      CANCEL
                    </button>
                    <button
                      type="button"
                      disabled={Object.keys(laneAssignments).length < 1 || isSavingAssignments}
                      onClick={handleStartSessionWizard}
                      className="px-5 py-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-40 disabled:cursor-not-allowed text-text-primary font-mono text-xs font-bold rounded shadow-lg active:scale-95 transition"
                    >
                      {isSavingAssignments ? "STARTING..." : "START SESSION"}
                    </button>
                  </div>
                </div>

              </div>
            )}

            {/* ASSIGNMENT MODAL OVERLAY (Mini overlay when user clicks ASSIGN from lane row) */}
            {assigningLane !== null && (
              <div className="fixed inset-0 flex items-center justify-center bg-black/60 backdrop-blur-sm z-50 p-4">
                <div className="glass-panel max-w-sm w-full p-5 border-border-custom space-y-4">
                  <div className="flex justify-between items-center border-b border-divider-custom pb-2">
                    <h4 className="text-sm font-bold font-mono text-text-primary uppercase">
                      Assign Shooter (Lane {assigningLane.toString().padStart(2, '0')})
                    </h4>
                    <button 
                      onClick={() => setAssigningLane(null)} 
                      className="text-text-disabled hover:text-text-primary font-bold"
                    >
                      ✕
                    </button>
                  </div>

                  <div className="space-y-3">
                    <input
                      type="text"
                      placeholder="🔍 Filter available..."
                      value={availableShootersSearch}
                      onChange={(e) => setAvailableShootersSearch(e.target.value)}
                      className="w-full bg-surface-secondary border border-border-custom rounded px-2.5 py-1.5 text-xs font-mono text-text-primary focus:outline-none focus:border-neon transition"
                    />

                    <div className="max-h-[220px] overflow-y-auto space-y-1.5 scrollbar-thin">
                      {unitPersonnel
                        .filter(p => !Object.values(laneAssignments).some(a => a.id === p.id))
                        .filter(p => p.name.toLowerCase().includes(availableShootersSearch.toLowerCase()))
                        .map(p => (
                          <div
                            key={p.id}
                            onClick={() => {
                              setLaneAssignments({ ...laneAssignments, [assigningLane]: p });
                              setAssigningLane(null);
                            }}
                            className="p-2.5 bg-alternate hover:bg-indigo-600/25 border border-divider-custom rounded-lg flex justify-between items-center text-xs font-mono cursor-pointer transition"
                          >
                            <span className="text-text-primary font-bold">{p.name}</span>
                            <span className="text-text-disabled text-[10px]">ID: {p.id}</span>
                          </div>
                        ))}
                      {unitPersonnel.filter(p => !Object.values(laneAssignments).some(a => a.id === p.id)).length === 0 && (
                        <p className="text-center py-6 text-xs text-text-disabled font-mono">No available shooters matching.</p>
                      )}
                    </div>
                  </div>

                  <div className="flex justify-end pt-2">
                    <button
                      onClick={() => setAssigningLane(null)}
                      className="px-4 py-1.5 border border-border-custom hover:bg-surface-secondary rounded text-xs font-mono text-text-disabled hover:text-text-primary transition"
                    >
                      CANCEL
                    </button>
                  </div>
                </div>
              </div>
            )}

          </div>
        </div>
       )}

      {/* Manage Targets Modal Overlay */}
      {showManageTargetsModal && (
        <div className="fixed inset-0 flex items-center justify-center bg-black/75 backdrop-blur-md z-50 p-4">
          <div className="glass-panel max-w-2xl w-full max-h-[80vh] overflow-y-auto p-6 border-border-custom relative scrollbar-thin flex flex-col">
            <div className="flex justify-between items-center mb-6 pb-2 border-b border-divider-custom">
              <h3 className="text-base font-bold font-mono tracking-wider uppercase text-text-primary flex items-center gap-2">
                <Trash className="w-4.5 h-4.5 text-red-500" />
                Target Management Portal
              </h3>
              <button 
                onClick={() => setShowManageTargetsModal(false)}
                className="text-text-disabled hover:text-text-primary transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-3 pr-2 scrollbar-thin">
              {targetDefinitions.map((target) => {
                const isBuiltin = [
                  "figure_eleven",
                  "figure_11",
                  "fig11_47mm_tag",
                  "figure_11_47mm_tag",
                  "real_figure_11",
                  "real_figure_11_with_47_mm_tags",
                  "cutt_out_figure_11_47mm_tags",
                  "issf_10m_air_rifle"
                ].includes(target.id);

                return (
                  <div 
                    key={target.id} 
                    className="flex justify-between items-center p-3 bg-black/35 rounded-lg border border-divider-custom hover:border-border-custom transition"
                  >
                    <div className="flex items-center gap-3">
                      {target.preview_url ? (
                        <img 
                          src={`${BACKEND_URL}${target.preview_url}`} 
                          alt={target.name} 
                          className="w-10 h-10 object-cover rounded border border-border-custom"
                        />
                      ) : (
                        <div className="w-10 h-10 bg-surface-secondary border border-border-custom rounded flex items-center justify-center">
                          <span className="text-[8px] font-mono text-text-disabled">NO IMG</span>
                        </div>
                      )}
                      <div>
                        <div className="text-xs font-bold font-mono text-text-primary flex items-center gap-1.5">
                          {target.name}
                          {isBuiltin && (
                            <span className="text-[8px] px-1 py-0.5 bg-info-val/15 text-info-val border border-blue-500/20 rounded font-mono uppercase">
                              Built-in
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] font-mono text-text-disabled">
                          ID: {target.id} • {target.width_mm}x{target.height_mm} mm
                        </div>
                      </div>
                    </div>

                    {!isBuiltin ? (
                      <button
                        onClick={() => handleDeleteTarget(target.id)}
                        className="p-2 bg-red-950/20 hover:bg-red-900/40 border border-red-500/30 hover:border-red-500/50 rounded-lg text-error-val transition hover:scale-105 active:scale-95 flex items-center justify-center"
                        title="Delete this custom target definition"
                      >
                        <Trash className="w-3.5 h-3.5" />
                      </button>
                    ) : (
                      <span className="text-[10px] font-mono text-text-disabled italic pr-2 select-none">
                        Locked
                      </span>
                    )}
                  </div>
                );
              })}

              {targetDefinitions.length === 0 && (
                <div className="text-center py-8 text-xs text-text-disabled font-mono">
                  No targets found on server.
                </div>
              )}
            </div>

            <div className="flex justify-end gap-3 pt-4 mt-6 border-t border-divider-custom">
              <button
                type="button"
                onClick={() => setShowManageTargetsModal(false)}
                className="px-4 py-2 bg-surface-secondary border border-border-custom hover:bg-surface-secondary rounded text-xs font-mono text-text-secondary transition uppercase font-bold"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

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
              <h3 className="text-base font-bold font-mono tracking-wider uppercase mb-4 text-text-primary">
                Target Designer Studio
              </h3>
              
              <form onSubmit={handleCreateTarget} className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
                  {/* Left Column: Configuration Settings */}
                  <div className="md:col-span-7 space-y-4">
                    <div className="space-y-1">
                      <label className="text-[10px] font-mono uppercase text-text-disabled">Target Name</label>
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
                        <label className="text-[10px] font-mono uppercase text-text-disabled">Width (mm)</label>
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
                        <label className="text-[10px] font-mono uppercase text-text-disabled">Height (mm)</label>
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
                      <label className="text-[10px] font-mono uppercase text-text-disabled">AprilTag Real Size (mm)</label>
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
                      <label className="text-[10px] font-mono uppercase text-text-disabled block">Upload Soft Copy Image (Target Preview)</label>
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
                        <label className="text-[10px] font-mono uppercase text-text-disabled block">Circular Rings list (Sorted by radius)</label>
                        <div className="max-h-[180px] overflow-y-auto space-y-2 pr-1 scrollbar-thin">
                          {customTargetRings.map((ring, idx) => (
                            <div key={idx} className="flex items-center gap-2 bg-alternate p-2 rounded border border-white/2">
                              <span className="text-[10px] font-mono text-text-disabled min-w-[50px] font-bold">Ring {idx + 1}</span>
                              <div className="flex items-center gap-1.5 flex-1">
                                <label className="text-[8px] font-mono text-text-disabled uppercase">Val:</label>
                                <input
                                  type="number"
                                  min="0"
                                  value={ring.value}
                                  onChange={(e) => handleRingChange(idx, "value", parseInt(e.target.value) || 0)}
                                  className="w-12 bg-surface-secondary border border-border-custom rounded px-1.5 py-0.5 text-center text-xs font-mono text-text-primary focus:outline-none"
                                />
                              </div>
                              <div className="flex items-center gap-1.5 flex-1">
                                <label className="text-[8px] font-mono text-text-disabled uppercase">Rad (mm):</label>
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
                            <p className="text-[10px] font-mono text-text-disabled text-center py-2">No rings added yet. Draw them on the canvas.</p>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-2 border-t border-divider-custom pt-3">
                        <label className="text-[10px] font-mono uppercase text-text-disabled block">Rectangular Zones list</label>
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
                                <label className="text-[8px] font-mono text-text-disabled uppercase">Val:</label>
                                <input
                                  type="number"
                                  value={region.value}
                                  onChange={(e) => handleRegionChange(region.id, "value", parseInt(e.target.value) || 0)}
                                  className="w-10 bg-surface-secondary border border-border-custom rounded px-1 py-0.5 text-center text-xs font-mono text-text-primary focus:outline-none"
                                />
                              </div>
                              <span className="text-[8px] font-mono text-text-disabled">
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
                            <p className="text-[10px] font-mono text-text-disabled text-center py-2">No zones added yet. Click and drag on the canvas to draw.</p>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Right Column: Interactive Canvas Editor */}
                  <div className="md:col-span-5 flex flex-col items-center justify-start bg-alternate border border-divider-custom rounded-lg p-4 space-y-4 min-h-[480px]">
                    <div className="text-center w-full">
                      <h4 className="text-xs font-bold font-mono text-neon uppercase tracking-wider">Canvas Zone Designer</h4>
                      
                      {/* Zone Drawing Mode Selector */}
                      <div className="flex gap-2 justify-center mt-2 mb-1">
                        <button
                          type="button"
                          onClick={() => setCustomTargetType("rectangular")}
                          className={`px-3 py-1 text-[9px] font-mono font-bold rounded transition-all ${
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
                          className={`px-3 py-1 text-[9px] font-mono font-bold rounded transition-all ${
                            customTargetType === "circular"
                              ? "bg-indigo-600 text-text-primary"
                              : "bg-surface-secondary text-text-disabled hover:text-text-primary border border-border-custom"
                          }`}
                        >
                          Circular Rings
                        </button>
                      </div>

                      <p className="text-[9px] text-text-disabled mt-1">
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
                          <span className="text-[10px] font-mono text-text-disabled">SOFT COPY PREVIEW SHEET</span>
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
                    <div className="w-full flex justify-between items-center text-[10px] text-text-disabled font-mono">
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
                        className="flex-1 py-1 rounded bg-red-950/20 border border-red-500/20 hover:bg-red-900/20 text-error-val hover:text-error-val text-xs font-mono transition"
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
                        className="flex-1 py-1 rounded bg-surface-secondary border border-border-custom hover:bg-surface-secondary text-text-secondary text-xs font-mono transition"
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
                    className="px-4 py-2 border border-border-custom hover:bg-surface-secondary rounded text-xs font-mono text-text-disabled hover:text-text-primary transition"
                  >
                    CANCEL
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 rounded text-xs font-mono text-text-primary font-bold transition"
                  >
                    SAVE TARGET
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      <ToastHost toasts={toasts} onDone={dismissToast} />
    </main>
  );
}