"use client";

import React, { useEffect, useState, useCallback, useRef } from "react";
import { BACKEND_URL } from "@/config";
import {
  Activity,
  Server,
  Database,
  Layers,
  Cpu,
  Camera,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Clock,
  ShieldAlert,
  Terminal,
  ExternalLink
} from "lucide-react";

export interface SubsystemStatus {
  name?: string;
  status: "healthy" | "ready" | "starting" | "degraded" | "unhealthy" | "warning";
  message?: string;
  type?: string;
  latency_ms?: number;
  count?: number;
  yolo_loaded?: boolean;
}

export interface HealthResponse {
  ready: boolean;
  status: "ready" | "starting" | "degraded" | "offline";
  service: string;
  message?: string;
  subsystems: Record<string, SubsystemStatus>;
}

interface SystemStartupGateProps {
  children: React.ReactNode;
  /**
   * If true, always renders the diagnostics UI rather than gating children.
   * Used for the dedicated `/startup` and `/system-status` pages.
   */
  standaloneMode?: boolean;
}

export default function SystemStartupGate({
  children,
  standaloneMode = false,
}: SystemStartupGateProps) {
  // In test environments, pass through children unless gate testing is active
  const isTest = typeof process !== "undefined" && process.env.NODE_ENV === "test";
  const forceGateInTest = typeof window !== "undefined" && Boolean((window as any).__TEST_SYSTEM_STARTUP_GATE__);

  const [isReady, setIsReady] = useState(isTest && !forceGateInTest);
  const [healthData, setHealthData] = useState<HealthResponse | null>(null);
  const [isChecking, setIsChecking] = useState(true);
  const [countdown, setCountdown] = useState(5);
  const [checkCount, setCheckCount] = useState(0);
  const [showJson, setShowJson] = useState(false);
  const [copied, setCopied] = useState(false);

  const countdownTimerRef = useRef<NodeJS.Timeout | null>(null);

  const checkHealth = useCallback(async () => {
    setIsChecking(true);
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 4000);

      const res = await fetch(`${BACKEND_URL}/api/v1/health`, {
        method: "GET",
        signal: controller.signal,
        headers: { "Accept": "application/json" },
        cache: "no-store",
      });
      clearTimeout(timeoutId);

      let data: HealthResponse;
      try {
        data = await res.json();
      } catch {
        data = {
          ready: false,
          status: "starting",
          service: "TARIS Platform",
          message: "System services initializing HTTP response payload...",
          subsystems: {
            api: { name: "Core API Gateway", status: "starting", message: `HTTP ${res.status} returned` },
          },
        };
      }

      setHealthData(data);
      setCheckCount((c) => c + 1);

      if (data.ready) {
        setIsReady(true);
        if (typeof window !== "undefined") {
          window.sessionStorage?.setItem("taris_system_ready", "true");
        }
      } else {
        setIsReady(false);
        if (typeof window !== "undefined") {
          window.sessionStorage?.removeItem("taris_system_ready");
        }
      }
    } catch (err: any) {
      // Backend is starting up, unreachable, or refused connection
      const isAbort = err?.name === "AbortError";
      setHealthData({
        ready: false,
        status: "starting",
        service: "TARIS Platform",
        message: isAbort
          ? "System is starting up and responding slowly. Probing again shortly..."
          : "System is starting up. Background services and database are initializing...",
        subsystems: {
          api: {
            name: "Core API Gateway",
            status: "starting",
            message: isAbort ? "Connection timed out" : "Waiting for server to listen on port 8000...",
          },
          database: {
            name: "Database Service",
            status: "starting",
            message: "Awaiting connection pool...",
          },
          blueprints: {
            name: "Target Blueprints Subsystem",
            status: "starting",
            message: "Awaiting blueprint registry...",
          },
          cv_engine: {
            name: "Vision & Neural Detection Engine",
            status: "starting",
            message: "Loading neural network weights...",
          },
          camera: {
            name: "Optical Ingestion Subsystem",
            status: "starting",
            message: "Waiting for camera service...",
          },
        },
      });
      setIsReady(false);
      if (typeof window !== "undefined") {
        window.sessionStorage?.removeItem("taris_system_ready");
      }
      setCheckCount((c) => c + 1);
    } finally {
      setIsChecking(false);
      setCountdown(5);
    }
  }, []);

  // Initial check on mount
  useEffect(() => {
    if (isTest && !forceGateInTest) return;
    if (
      typeof window !== "undefined" &&
      !forceGateInTest &&
      window.sessionStorage?.getItem("taris_system_ready") === "true"
    ) {
      setIsReady(true);
    }
    void checkHealth();
  }, [checkHealth, isTest, forceGateInTest]);

  // Periodic polling countdown when system is starting up
  useEffect(() => {
    if (isReady && !standaloneMode) {
      if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
      return;
    }

    countdownTimerRef.current = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          void checkHealth();
          return 5;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
    };
  }, [isReady, standaloneMode, checkHealth]);

  const handleCopyDiagnostics = () => {
    if (!healthData) return;
    try {
      navigator.clipboard.writeText(JSON.stringify(healthData, null, 2));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard write failed
    }
  };

  // If system is healthy and ready (and not in standalone review mode), unblock and render the app
  if (isReady && !standaloneMode) {
    return <>{children}</>;
  }

  // During the initial check before the first health probe response arrives,
  // show a clean tactical loading splash to avoid flashing the full startup screen
  // if the system is already healthy.
  if (isChecking && checkCount === 0 && !healthData && !standaloneMode) {
    return (
      <div className="min-h-screen bg-[#070b13] flex flex-col items-center justify-center text-text-primary font-mono select-none">
        <div className="flex flex-col items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
            <Activity className="w-6 h-6 animate-pulse" />
          </div>
          <div className="text-center">
            <h1 className="text-lg font-serif font-bold tracking-widest text-white">TARIS</h1>
            <p className="text-xs text-text-disabled mt-1 tracking-wider uppercase animate-pulse">
              Verifying system readiness...
            </p>
          </div>
        </div>
      </div>
    );
  }

  // Otherwise, display the Startup & Subsystems Health Screen
  return (
    <div className="min-h-screen bg-[#070b13] text-text-primary flex flex-col justify-between selection:bg-emerald-500/20 selection:text-emerald-400 font-sans relative overflow-x-hidden">
      {/* Background Ambience & Grid Pattern */}
      <div className="absolute inset-0 bg-[linear-gradient(to_right,#1f293710_1px,transparent_1px),linear-gradient(to_bottom,#1f293710_1px,transparent_1px)] bg-[size:32px_32px] pointer-events-none" />
      <div className="absolute top-1/4 left-1/2 -translate-x-1/2 w-[600px] h-[350px] bg-emerald-500/5 blur-[120px] rounded-full pointer-events-none" />

      {/* Top Header */}
      <header className="relative z-10 border-b border-border-custom/50 bg-[#070b13]/80 backdrop-blur-md px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
            <Activity className="w-4 h-4 animate-pulse" />
          </div>
          <div>
            <h1 className="font-serif tracking-widest text-lg font-bold text-white leading-none">
              TARIS
            </h1>
            <p className="font-mono text-[9px] tracking-widest uppercase text-text-disabled mt-0.5">
              Target Alignment, Registration & Impact Scoring
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 px-3 py-1 rounded-full text-[11px] font-mono border border-amber-500/30 bg-amber-500/10 text-amber-400">
            <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping" />
            <span>STARTUP IN PROGRESS</span>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="relative z-10 flex-1 flex flex-col items-center justify-center p-4 md:p-8 max-w-4xl mx-auto w-full">
        {/* Radar / Sonar Centerpiece Pulse Animation */}
        <div className="relative mb-6 flex items-center justify-center">
          <div className="w-28 h-28 rounded-full border border-amber-500/20 flex items-center justify-center relative">
            <div className="absolute inset-0 rounded-full border border-amber-500/40 animate-ping opacity-40 duration-1000" />
            <div className="w-20 h-20 rounded-full border border-amber-500/30 bg-amber-500/5 flex items-center justify-center shadow-[0_0_25px_rgba(245,158,11,0.15)]">
              <Cpu className="w-8 h-8 text-amber-400 animate-pulse" />
            </div>
          </div>
        </div>

        {/* Primary Message */}
        <div className="text-center space-y-2 mb-6">
          <h2 className="text-2xl md:text-3xl font-serif font-bold text-white tracking-wide">
            TARIS System is Starting Up
          </h2>
          <p className="text-text-secondary text-sm md:text-base max-w-xl mx-auto leading-relaxed">
            The platform is performing diagnostic checks and initializing core subsystems.
            <span className="block font-medium text-amber-400/90 mt-1">
              Please wait a moment and try again shortly.
            </span>
          </p>
        </div>

        {/* Protective Gate Notice */}
        <div className="w-full mb-6 p-3.5 px-4 rounded-xl border border-amber-500/25 bg-amber-500/10 backdrop-blur-sm flex items-start gap-3 text-xs font-mono text-amber-200/90">
          <ShieldAlert className="w-4 h-4 text-amber-400 flex-shrink-0 mt-0.5" />
          <div className="flex-1 leading-relaxed">
            <span className="font-bold text-amber-400 uppercase tracking-wider block mb-0.5">
              Client Request Protection Active:
            </span>
            Application requests are paused until all subsystems confirm operational readiness.
            This prevents connection errors while neural weights and database connections initialize.
          </div>
        </div>

        {/* Subsystems Checklist Grid */}
        <div className="w-full grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 mb-6">
          {/* 1. Core API */}
          <SubsystemCard
            icon={<Server className="w-4 h-4" />}
            title="Core API Gateway"
            status={healthData?.subsystems?.api?.status ?? "starting"}
            message={healthData?.subsystems?.api?.message ?? "Awaiting runtime listening..."}
            type="FastAPI"
          />

          {/* 2. Database Service */}
          <SubsystemCard
            icon={<Database className="w-4 h-4" />}
            title="Database Service"
            status={healthData?.subsystems?.database?.status ?? "starting"}
            message={healthData?.subsystems?.database?.message ?? "Waiting for DB pool..."}
            type={healthData?.subsystems?.database?.type ?? "PostgreSQL"}
            latency={healthData?.subsystems?.database?.latency_ms}
          />

          {/* 3. Target Blueprints */}
          <SubsystemCard
            icon={<Layers className="w-4 h-4" />}
            title="Target Blueprints"
            status={healthData?.subsystems?.blueprints?.status ?? "starting"}
            message={healthData?.subsystems?.blueprints?.message ?? "Scanning blueprints..."}
            detail={healthData?.subsystems?.blueprints?.count !== undefined ? `${healthData.subsystems.blueprints.count} loaded` : undefined}
          />

          {/* 4. Vision Engine & YOLO */}
          <SubsystemCard
            icon={<Cpu className="w-4 h-4" />}
            title="Vision & YOLO Engine"
            status={healthData?.subsystems?.cv_engine?.status ?? "starting"}
            message={healthData?.subsystems?.cv_engine?.message ?? "Loading neural models..."}
            detail={healthData?.subsystems?.cv_engine?.yolo_loaded ? "YOLO Ready" : "Initializing"}
          />

          {/* 5. Optical Ingestion */}
          <SubsystemCard
            icon={<Camera className="w-4 h-4" />}
            title="Optical Ingestion"
            status={healthData?.subsystems?.camera?.status ?? "starting"}
            message={healthData?.subsystems?.camera?.message ?? "Calibrating camera bus..."}
          />

          {/* 6. Diagnostics Controller */}
          <div className="p-3.5 rounded-xl border border-border-custom/60 bg-surface-primary/60 backdrop-blur-sm flex flex-col justify-between">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2 text-xs font-mono font-bold text-text-secondary">
                <Clock className="w-3.5 h-3.5 text-text-disabled" />
                <span>Health Probes</span>
              </div>
              <span className="text-[10px] font-mono text-text-disabled">#{checkCount} checks</span>
            </div>
            <div className="text-[11px] font-mono text-text-disabled leading-relaxed">
              Auto-checking in <span className="font-bold text-emerald-400">{countdown}s</span>
            </div>
            <div className="w-full bg-surface-secondary h-1 rounded-full mt-2 overflow-hidden">
              <div
                className="bg-emerald-500 h-full transition-all duration-1000 ease-linear rounded-full"
                style={{ width: `${((5 - countdown) / 5) * 100}%` }}
              />
            </div>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex flex-wrap items-center justify-center gap-3 w-full">
          <button
            type="button"
            onClick={() => void checkHealth()}
            disabled={isChecking}
            className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-mono font-bold text-xs uppercase tracking-wider transition duration-150 flex items-center gap-2 shadow-[0_0_20px_rgba(16,185,129,0.3)] disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isChecking ? "animate-spin" : ""}`} />
            <span>{isChecking ? "Checking Subsystems..." : "Check System Health Now"}</span>
          </button>

          <button
            type="button"
            onClick={handleCopyDiagnostics}
            disabled={!healthData}
            className="px-4 py-2.5 rounded-xl bg-surface-secondary hover:bg-surface-primary text-text-secondary hover:text-white border border-border-custom font-mono text-xs tracking-wider transition duration-150 flex items-center gap-2"
          >
            <Terminal className="w-3.5 h-3.5" />
            <span>{copied ? "Copied to Clipboard!" : "Copy Diagnostics"}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowJson((v) => !v)}
            className="px-4 py-2.5 rounded-xl bg-surface-secondary hover:bg-surface-primary text-text-disabled hover:text-text-secondary border border-border-custom font-mono text-xs transition duration-150"
          >
            {showJson ? "Hide Raw Payload" : "View Raw JSON"}
          </button>
        </div>

        {/* Optional Raw JSON Inspector */}
        {showJson && (
          <div className="w-full mt-6 p-4 rounded-xl border border-border-custom bg-black/60 font-mono text-[11px] text-emerald-400/90 overflow-x-auto max-h-60">
            <pre>{JSON.stringify(healthData, null, 2)}</pre>
          </div>
        )}
      </main>

      {/* Footer */}
      <footer className="relative z-10 border-t border-border-custom/50 bg-[#070b13]/80 backdrop-blur-md px-6 py-3 text-center">
        <p className="font-mono text-[10px] text-text-disabled tracking-widest uppercase">
          TARIS Range Operations Telemetry Console • High-Precision Ballistics Subsystem
        </p>
      </footer>
    </div>
  );
}

function SubsystemCard({
  icon,
  title,
  status,
  message,
  type,
  latency,
  detail
}: {
  icon: React.ReactNode;
  title: string;
  status: SubsystemStatus["status"];
  message?: string;
  type?: string;
  latency?: number;
  detail?: string;
}) {
  const isHealthy = status === "healthy" || status === "ready";
  const isStarting = status === "starting";

  return (
    <div className={`p-3.5 rounded-xl border backdrop-blur-sm transition-all duration-200 ${
      isHealthy
        ? "border-emerald-500/25 bg-emerald-500/5 shadow-[0_0_15px_rgba(16,185,129,0.05)]"
        : isStarting
        ? "border-amber-500/30 bg-amber-500/5 shadow-[0_0_15px_rgba(245,158,11,0.05)]"
        : "border-red-500/30 bg-red-500/5"
    }`}>
      <div className="flex items-start justify-between gap-2 mb-2">
        <div className="flex items-center gap-2">
          <div className={`p-1.5 rounded-lg ${
            isHealthy
              ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
              : isStarting
              ? "bg-amber-500/10 text-amber-400 border border-amber-500/20"
              : "bg-red-500/10 text-red-400 border border-red-500/20"
          }`}>
            {icon}
          </div>
          <span className="font-mono text-xs font-bold text-white tracking-wide">
            {title}
          </span>
        </div>

        <div>
          {isHealthy ? (
            <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 rounded-full">
              <CheckCircle2 className="w-2.5 h-2.5" />
              READY
            </span>
          ) : isStarting ? (
            <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold text-amber-400 bg-amber-500/10 border border-amber-500/30 px-2 py-0.5 rounded-full">
              <RefreshCw className="w-2.5 h-2.5 animate-spin" />
              STARTING
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold text-red-400 bg-red-500/10 border border-red-500/30 px-2 py-0.5 rounded-full">
              <AlertTriangle className="w-2.5 h-2.5" />
              OFFLINE
            </span>
          )}
        </div>
      </div>

      <p className="text-[11px] font-mono text-text-secondary line-clamp-1 mb-1">
        {message || "Checking status..."}
      </p>

      <div className="flex items-center gap-2 text-[10px] font-mono text-text-disabled mt-2 pt-2 border-t border-border-custom/40">
        {type && <span className="bg-surface-secondary px-1.5 py-0.5 rounded text-text-secondary">{type}</span>}
        {latency !== undefined && latency > 0 && <span className="text-emerald-400">{latency}ms</span>}
        {detail && <span className="text-text-secondary">{detail}</span>}
      </div>
    </div>
  );
}
