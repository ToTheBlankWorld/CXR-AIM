"use client";

import React, { useEffect, useState, useRef } from "react";
import { useStore, Shot, Session } from "@/store/useStore";
import OverviewCards from "@/components/dashboard/OverviewCards";
import LiveTargetView from "@/components/dashboard/LiveTargetView";
import ShotTable from "@/components/dashboard/ShotTable";
import StatsPanel from "@/components/dashboard/StatsPanel";
import TargetSettings from "@/components/dashboard/TargetSettings";
import ConnectionStatus from "@/components/dashboard/ConnectionStatus";
import ToastHost, { ToastItem, ToastVariant } from "@/components/dashboard/ToastHost";
import { playCaptureSound, playSuccessSound, playNeutralSound, playErrorSound } from "@/lib/sound";
import { PlusCircle, Upload, Play, Terminal, CircleCheck, AlertTriangle } from "lucide-react";

export default function DashboardPage() {
  const {
    activeSession,
    setActiveSession,
    setWsStatus,
    setShots,
    addShot,
    setStatistics,
    setBaselineUrl,
    baselineUrl,
    setCurrentFrameUrl,
    differenceUrl,
    setDifferenceUrl,
    activeModel,
    setActiveModel
  } = useStore();

  const [newSessionName, setNewSessionName] = useState("");
  const [newSessionDesc, setNewSessionDesc] = useState("");
  const [showCreateModal, setShowCreateModal] = useState(false);
  

  const [isDetecting, setIsDetecting] = useState(false);
  const [logs, setLogs] = useState<string[]>([]);
  
  // Camera Integration states
  const [cameraSource, setCameraSource] = useState("0");
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [isMonitoringActive, setIsMonitoringActive] = useState(false);
  const [isCalibrating, setIsCalibrating] = useState(false);
  const [zoomFactor, setZoomFactor] = useState(1.0);
  const [isCapturingBeforeFire, setIsCapturingBeforeFire] = useState(false);

  // AI Model & Training states
  const [trainingRuns, setTrainingRuns] = useState<any[]>([]);
  const [trainEpochs, setTrainEpochs] = useState(5);
  const [trainBatch, setTrainBatch] = useState(8);
  const [trainImgSize, setTrainImgSize] = useState(640);
  const [isSubmittingTrain, setIsSubmittingTrain] = useState(false);
  const [datasetStats, setDatasetStats] = useState<any>(null);
  const [trainDevice, setTrainDevice] = useState<"auto" | "gpu" | "cpu">("auto");
  const [deviceInfo, setDeviceInfo] = useState<{ cuda_available: boolean; gpu_name: string | null }>({ cuda_available: false, gpu_name: null });


  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimeoutRef = useRef<number | null>(null);

  // Helper to append log lines
  const addLog = (message: string) => {
    const time = new Date().toLocaleTimeString();
    setLogs((prev) => [`[${time}] ${message}`, ...prev.slice(0, 20)]);
  };

  // Toast + sound notification system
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

  // 1. Fetch active session on mount
  useEffect(() => {
    // Wait for the backend to be reachable before initializing. The backend can take a
    // few extra seconds to come up (CUDA/torch init), so we retry instead of throwing.
    async function waitForBackend(maxAttempts = 20): Promise<boolean> {
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
          const ping = await fetch("http://localhost:8000/api/v1/health");
          if (ping.ok) return true;
        } catch {
          if (attempt === 1) addLog("Waiting for backend to come online…");
        }
        await new Promise((r) => setTimeout(r, 1500));
      }
      return false;
    }

    async function initSession() {
      addLog("Initializing Shooting Target Analysis Platform...");
      const online = await waitForBackend();
      if (!online) {
        addLog("Error connecting to backend API. Ensure the server is running on port 8000.");
        return;
      }
      try {
        const res = await fetch("http://localhost:8000/api/v1/sessions/active");
        if (res.ok) {
          const session: Session = await res.json();
          if (session) {
            addLog(`Found active session: "${session.name}"`);
            setActiveSession(session);
            await fetchSessionDetails(session.id);
          } else {
            addLog("No active session detected. Automatically creating a default session...");
            const createRes = await fetch("http://localhost:8000/api/v1/sessions", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ name: "Default Live Session", description: "Automatically initialized live shooting session." })
            });
            if (createRes.ok) {
              const newSession: Session = await createRes.json();
              setActiveSession(newSession);
              await fetchSessionDetails(newSession.id);
              addLog(`Default session initialized: "${newSession.name}"`);
            }
          }
        }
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
  const fetchSessionDetails = async (sessionId: string) => {
    try {
      // Fetch shots
      const shotsRes = await fetch(`http://localhost:8000/api/v1/sessions/${sessionId}/shots`);
      if (shotsRes.ok) {
        const shotsData: Shot[] = await shotsRes.json();
        setShots(shotsData);
        addLog(`Loaded ${shotsData.length} existing shots for this session.`);
      }

      // Fetch statistics
      const statsRes = await fetch(`http://localhost:8000/api/v1/sessions/${sessionId}/statistics`);
      if (statsRes.ok) {
        const statsData = await statsRes.json();
        setStatistics(statsData);
      }

      // Check if baseline exists on backend
      const baselineRes = await fetch(`http://localhost:8000/api/v1/sessions/${sessionId}/baseline`);
      if (baselineRes.ok) {
        const baselineData = await baselineRes.json();
        if (baselineData && baselineData.file_path) {
          setBaselineUrl(baselineData.file_path);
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

      const ws = new WebSocket(`ws://localhost:8000/ws/session/${activeSession.id}`);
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
            addLog(`LIVE TELEMETRY: Shot #${newShot.shot_number} detected at (${newShot.x_raw.toFixed(1)}, ${newShot.y_raw.toFixed(1)}) with confidence ${(newShot.confidence * 100).toFixed(0)}%`);
          } else if (payload.event === "BASELINE_UPLOADED") {
            setBaselineUrl(payload.data.file_path);
            setCurrentFrameUrl(null);
            setDifferenceUrl(null);
            if (payload.data.method === "fallback") {
              addLog("⚠️ LIVE TELEMETRY: Baseline updated via fallback center-crop (corners not detected).");
            } else {
              addLog("LIVE TELEMETRY: Baseline target calibration completed successfully.");
            }
          } else if (payload.event === "CURRENT_IMAGE_UPDATED") {
            setBaselineUrl(payload.data.baseline_url);
            setCurrentFrameUrl(payload.data.current_url);
            setDifferenceUrl(payload.data.difference_url);
            addLog("LIVE TELEMETRY: Updated baseline, current, and difference images.");
          } else if (payload.event === "SHOTS_CLEARED") {
            setShots([]);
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
      const res = await fetch("http://localhost:8000/api/v1/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newSessionName, description: newSessionDesc })
      });

      if (res.ok) {
        const session: Session = await res.json();
        setActiveSession(session);
        setShots([]);
        setBaselineUrl(null);
        setCurrentFrameUrl(null);
        setNewSessionName("");
        setNewSessionDesc("");
        setShowCreateModal(false);
        addLog(`New session active: ${session.name}`);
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



  // 7. API Event: Camera Controls
  const toggleCamera = async () => {
    if (!activeSession) return;
    if (isCameraActive) {
      try {
        addLog("Disconnecting camera source...");
        const res = await fetch("http://localhost:8000/api/v1/camera/disconnect", { method: "POST" });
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
        const res = await fetch(`http://localhost:8000/api/v1/camera/connect?source=${encodeURIComponent(cameraSource)}&session_id=${activeSession.id}`, { method: "POST" });
        if (res.ok) {
          setIsCameraActive(true);
          addLog("Camera connected. Live feed active on preview panel.");
        } else {
          addLog("Failed to connect to camera. Check source index or URL.");
        }
      } catch (err) {
        addLog("Error starting camera service.");
      }
    }
  };

  const handleBeforeFire = async () => {
    if (!activeSession || !isCameraActive) return;
    setIsCapturingBeforeFire(true);
    addLog("Capturing baseline target frame (Before Fire)...");
    try {
      const res = await fetch(`http://localhost:8000/api/v1/capture/before-fire?session_id=${activeSession.id}`, { method: "POST" });
      if (res.ok) {
        const data = await res.json();
        setBaselineUrl(data.file_path);
        setCurrentFrameUrl(null);
        setDifferenceUrl(null);
        if (data.method === "fallback") {
          addLog("⚠️ Baseline target frame captured via fallback center-crop.");
          notify("info", "Before Fire Captured", "Baseline saved via fallback center-crop.");
        } else {
          addLog("📷 Baseline target frame captured and registered (perspective rectified).");
          notify("capture", "Before Fire Captured", "Baseline target locked & calibrated.");
        }
      } else {
        const errorData = await res.json();
        addLog(`Capture failed: ${errorData.detail || "Server error"}`);
        notify("error", "Before Fire Failed", errorData.detail || "Server error");
      }
    } catch (err) {
      addLog("Error executing target baseline capture.");
      notify("error", "Before Fire Failed", "Could not reach the detection server.");
    } finally {
      setIsCapturingBeforeFire(false);
    }
  };

  const handleAfterFire = async () => {
    if (!activeSession || !isCameraActive || !baselineUrl) return;
    setIsDetecting(true);
    addLog("FIRED! Capturing camera frame and analyzing bullet hole impacts (After Fire)...");
    notify("capture", "After Fire Captured", "Frame acquired — running detection...");
    try {
      const res = await fetch(`http://localhost:8000/api/v1/capture/after-fire?session_id=${activeSession.id}`, { method: "POST" });
      if (res.ok) {
        const data = await res.json();
        addLog(`Analysis complete. Found ${data.new_shots_count} new bullet holes.`);
        if (data.shots_detected && data.shots_detected.length > 0) {
          data.shots_detected.forEach((shot: Shot) => {
            addShot(shot);
          });
        }
        if (data.baseline_url) setBaselineUrl(data.baseline_url);
        if (data.current_url) setCurrentFrameUrl(data.current_url);
        if (data.difference_url) setDifferenceUrl(data.difference_url);

        const count = data.new_shots_count ?? 0;
        if (count > 0) {
          notify("success", "Detection Complete", `${count} new bullet hole${count === 1 ? "" : "s"} registered.`);
        } else {
          notify("info", "Detection Complete", "No new bullet holes detected.");
        }
      } else {
        const errorData = await res.json();
        addLog(`Analysis failed: ${errorData.detail || "Server error"}`);
        notify("error", "Detection Failed", errorData.detail || "Server error");
      }
    } catch (err) {
      addLog("Error executing target detection pipeline.");
      console.error(err);
      notify("error", "Detection Failed", "Could not reach the detection server.");
    } finally {
      setIsDetecting(false);
    }
  };

  // Fetch model and training telemetry data
  const fetchModelData = async () => {
    try {
      const activeRes = await fetch("http://localhost:8000/api/v1/models/active");
      if (activeRes.ok) {
        const data = await activeRes.json();
        setActiveModel(data);
      }
      const runsRes = await fetch("http://localhost:8000/api/v1/training/runs");
      if (runsRes.ok) {
        const data = await runsRes.json();
        setTrainingRuns(data);
      }
      const statsRes = await fetch("http://localhost:8000/api/v1/training/dataset-stats");
      if (statsRes.ok) {
        const data = await statsRes.json();
        setDatasetStats(data);
      }
      const devRes = await fetch("http://localhost:8000/api/v1/training/devices");
      if (devRes.ok) {
        const data = await devRes.json();
        setDeviceInfo({ cuda_available: data.cuda_available, gpu_name: data.gpu_name });
        // If no GPU exists, never leave the selector on GPU.
        if (!data.cuda_available) {
          setTrainDevice((prev) => (prev === "gpu" ? "cpu" : prev));
        }
      }
    } catch {
      // Network error usually means the backend is still starting up (CUDA/model load).
      // This polls every few seconds, so silently ignore transient failures.
    }
  };

  useEffect(() => {
    fetchModelData();
    const interval = setInterval(fetchModelData, 4000);
    return () => clearInterval(interval);
  }, []);

  const handleLaunchTraining = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmittingTrain(true);
    const deviceLabel = trainDevice === "gpu" ? "GPU" : trainDevice === "cpu" ? "CPU" : "Auto";
    addLog(`Initiating YOLOv8s background training run (epochs=${trainEpochs}, batch=${trainBatch}, imgsz=${trainImgSize}, device=${deviceLabel})...`);
    try {
      const res = await fetch("http://localhost:8000/api/v1/train", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          epochs: trainEpochs,
          batch_size: trainBatch,
          img_size: trainImgSize,
          device: trainDevice
        })
      });
      if (res.ok) {
        const data = await res.json();
        addLog(`Training run spawned successfully on ${deviceLabel}! Job ID: ${data.id.slice(0, 8)}`);
        notify("success", "Training Started", `Running on ${deviceLabel} · ${trainEpochs} epochs`);
        fetchModelData();
      } else {
        const err = await res.json().catch(() => ({}));
        addLog(`Failed to spawn training run: ${err.detail || "backend error"}`);
        notify("error", "Training Failed to Start", err.detail || "Ensure backend is running and healthy.");
      }
    } catch (err) {
      addLog("Error starting training run.");
      notify("error", "Training Failed to Start", "Could not reach the backend.");
      console.error(err);
    } finally {
      setIsSubmittingTrain(false);
    }
  };


  return (
    <main className="min-h-screen flex flex-col p-4 md:p-6 lg:p-8 space-y-6">

      {/* Sound + alert notification host */}
      <ToastHost toasts={toasts} onDone={dismissToast} />

      {/* Top Banner Header */}
      <header className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 border-b border-white/5 pb-5">
        <div>
          <div className="flex items-center gap-2.5">
            <span className="w-2.5 h-2.5 rounded-full bg-neon animate-pulse neon-glow" />
            <h1 className="text-xl md:text-2xl font-bold font-mono tracking-wider uppercase text-white">
              CXR-AIM Platform
            </h1>
            <span className="text-[12px] px-2 py-0.5 border border-white/10 rounded-full font-mono bg-white/5 text-gray-400">
              v1.0.0
            </span>
          </div>
          <p className="text-xs text-gray-500 font-mono mt-1">
            Tactical Live-Fire Target Acquisition & Scoring Analytics
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <ConnectionStatus />
          
          <button
            onClick={() => setShowCreateModal(true)}
            className="flex items-center gap-2 px-4 py-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-mono font-bold rounded-lg border border-emerald-500/20 shadow-lg hover:shadow-emerald-500/10 active:scale-95 transition-all duration-150"
          >
            <PlusCircle className="w-4 h-4" />
            <span>NEW SESSION</span>
          </button>
        </div>
      </header>

      {/* Main Grid dashboard layout */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        
        {/* Left Column: Visualizer & Calibration Control */}
        <div className="xl:col-span-5 flex flex-col gap-6">
          <LiveTargetView />

          {/* Target template & scoring configuration */}
          <TargetSettings />

          {/* Live Camera Section */}
          <div className="glass-panel p-6">
            <div className="flex items-center gap-2 mb-4">
              <Play className="w-5 h-5 text-neon" />
              <h3 className="text-sm font-bold font-mono tracking-wider uppercase">Live Camera Section</h3>
            </div>

            {!activeSession ? (
              <div className="flex items-center gap-3 p-4 border border-white/5 bg-white/2 rounded-lg text-xs font-mono text-amber-500">
                <AlertTriangle className="w-5 h-5 flex-shrink-0" />
                <span>No active shooting session. Click "NEW SESSION" above to begin.</span>
              </div>
            ) : (
              <div className="space-y-4">
                
                {/* Camera Source Selector */}
                <div className="flex gap-2 items-end">
                  <div className="flex-1 space-y-1">
                    <label className="text-[11px] font-mono uppercase text-gray-500">Camera Source (Index or IP URL)</label>
                    <input
                      type="text"
                      placeholder="e.g. 0 (webcam) or http://192.168.1.100:8080/video"
                      value={cameraSource}
                      onChange={(e) => setCameraSource(e.target.value)}
                      disabled={isCameraActive}
                      className="w-full bg-[#030712] border border-white/10 rounded px-2.5 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-neon transition"
                    />
                  </div>
                  <button
                    onClick={toggleCamera}
                    className={`px-4 py-1.5 rounded text-xs font-mono font-bold transition-all duration-150 ${
                      isCameraActive
                        ? "bg-red-600 hover:bg-red-500 text-white"
                        : "bg-white/5 border border-white/10 hover:bg-white/10 text-gray-300 hover:text-white"
                    }`}
                  >
                    {isCameraActive ? "DISCONNECT" : "CONNECT CAMERA"}
                  </button>
                </div>

                {/* Video Preview Feed */}
                {isCameraActive && (
                  <div className="relative border border-white/10 rounded-lg overflow-hidden bg-black flex items-center justify-center aspect-video">
                    <img
                      src="http://localhost:8000/api/v1/camera/stream"
                      alt="Camera Video Stream Feed"
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute top-2 right-2 px-2 py-0.5 bg-black/60 rounded text-[11px] font-mono text-neon border border-neon/20 animate-pulse">
                      LIVE FEED
                    </div>
                  </div>
                )}

                {/* Calibration & Monitoring Actions */}
                <div className="grid grid-cols-2 gap-4 pt-2">
                  
                  {/* Capture Before Fire (Reference image) */}
                  <button
                    onClick={handleBeforeFire}
                    disabled={!isCameraActive || isCapturingBeforeFire}
                    className={`flex flex-col justify-between items-start text-left p-4 rounded-lg border transition h-32 ${
                      !isCameraActive
                        ? "opacity-45 border-white/5 bg-white/2 cursor-not-allowed"
                        : "border-blue-500/20 bg-blue-500/5 hover:bg-blue-500/10 text-white"
                    }`}
                  >
                    <div className="mb-2">
                      <h4 className="text-xs font-bold font-mono uppercase tracking-wider mb-1 text-blue-400">
                        Before Fire
                      </h4>
                      <p className="text-[11px] text-gray-500 leading-tight">
                        Capture pristine reference target baseline image before shooting.
                      </p>
                    </div>
                    <span className="text-[12px] font-mono font-bold px-3 py-1 bg-blue-600 hover:bg-blue-500 text-white rounded">
                      {isCapturingBeforeFire ? "CAPTURING..." : "📷 BEFORE FIRE"}
                    </span>
                  </button>
 
                  {/* Capture After Fire */}
                  <button
                    onClick={handleAfterFire}
                    disabled={!isCameraActive || !baselineUrl || isDetecting}
                    className={`flex flex-col justify-between items-start text-left p-4 rounded-lg border transition h-32 ${
                      !isCameraActive || !baselineUrl
                        ? "opacity-45 border-white/5 bg-white/2 cursor-not-allowed"
                        : "border-red-500/20 bg-red-500/5 hover:bg-red-500/10 text-white"
                    }`}
                  >
                    <div className="mb-2">
                      <h4 className="text-xs font-bold font-mono uppercase tracking-wider mb-1 text-red-400">
                        After Fire
                      </h4>
                      <p className="text-[11px] text-gray-500 leading-tight">
                        Capture post-fire target, compute differences, and extract bullet holes.
                      </p>
                    </div>
                    <span className="text-[12px] font-mono font-bold px-3 py-1 bg-red-600 hover:bg-red-500 text-white rounded">
                      {isDetecting ? "ANALYZING..." : "🔥 AFTER FIRE"}
                    </span>
                  </button>
 
                </div>

              </div>
            )}
          </div>

          {/* YOLOv8 AI Model Control & Training Panel */}
          <div className="glass-panel p-6">
            <div className="flex items-center gap-2 mb-4">
              <Terminal className="w-5 h-5 text-neon" />
              <h3 className="text-sm font-bold font-mono tracking-wider uppercase">YOLOv8 AI Verification Layer</h3>
            </div>

            {/* Dataset Statistics */}
            <div className="bg-white/2 border border-white/5 rounded-lg p-4 mb-4 space-y-3">
              <div className="text-[12px] font-mono font-bold text-gray-400 uppercase tracking-wider pb-1.5 border-b border-white/5 flex justify-between items-center">
                <span>Dataset Statistics</span>
                <span className="text-[10px] text-neon font-bold tracking-normal bg-neon/15 px-1.5 py-0.5 rounded leading-none">AUTO_SYNC</span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-[12px] font-mono">
                <div>
                  <span className="text-gray-500">RAW IMAGES:</span>
                  <span className="text-white font-bold ml-1.5">{datasetStats?.total_raw_images ?? 0}</span>
                </div>
                <div>
                  <span className="text-gray-500">VALIDATED:</span>
                  <span className="text-white font-bold ml-1.5">{datasetStats?.total_valid_images ?? 0}</span>
                </div>
              </div>
              <div className="text-[11px] font-mono bg-[#030712] p-2 border border-white/5 rounded space-y-1.5">
                <div className="flex justify-between text-gray-400">
                  <span>PARTITION SPLIT:</span>
                  <span className="text-white font-bold">
                    train: {datasetStats?.split_counts?.train ?? 0} | val: {datasetStats?.split_counts?.val ?? 0} | test: {datasetStats?.split_counts?.test ?? 0}
                  </span>
                </div>
                <div className="flex justify-between text-gray-400">
                  <span>HOLE ANNOTATIONS:</span>
                  <span className="text-emerald-400 font-bold">{datasetStats?.class_counts?.hole ?? datasetStats?.class_counts?.bullet_hole ?? 0}</span>
                </div>
              </div>
            </div>

            {/* Active Model Status Sub-card */}
            <div className="bg-white/2 border border-white/5 rounded-lg p-4 mb-4 space-y-2">
              <div className="flex justify-between items-center text-xs font-mono">
                <span className="text-gray-400">ACTIVE MODEL:</span>
                {activeModel ? (
                  <span className="text-emerald-400 font-bold px-2 py-0.5 bg-emerald-500/10 border border-emerald-500/20 rounded text-[12px]">
                    {activeModel.version_str}
                  </span>
                ) : (
                  <span className="text-amber-500 font-bold px-2 py-0.5 bg-amber-500/10 border border-amber-500/20 rounded text-[12px]">
                    yolov8s.pt (Default)
                  </span>
                )}
              </div>

              {activeModel ? (
                <div className="grid grid-cols-4 gap-2 pt-2 border-t border-white/5 text-center">
                  <div className="space-y-0.5">
                    <div className="text-[11px] font-mono text-gray-500">PRECISION</div>
                    <div className="text-xs font-bold font-mono text-white">{(activeModel.precision * 100).toFixed(1)}%</div>
                  </div>
                  <div className="space-y-0.5">
                    <div className="text-[11px] font-mono text-gray-500">RECALL</div>
                    <div className="text-xs font-bold font-mono text-white">{(activeModel.recall * 100).toFixed(1)}%</div>
                  </div>
                  <div className="space-y-0.5">
                    <div className="text-[11px] font-mono text-gray-500">mAP50</div>
                    <div className="text-xs font-bold font-mono text-white">{(activeModel.map50 * 100).toFixed(1)}%</div>
                  </div>
                  <div className="space-y-0.5">
                    <div className="text-[11px] font-mono text-gray-500">mAP50-95</div>
                    <div className="text-xs font-bold font-mono text-white">{(activeModel.map50_95 * 100).toFixed(1)}%</div>
                  </div>
                </div>
              ) : (
                <div className="text-[12px] text-gray-500 font-mono italic pt-1 text-center">
                  Calibration/verification is currently using pre-trained weights.
                </div>
              )}
            </div>

            {/* Launch Training Form */}
            <form onSubmit={handleLaunchTraining} className="space-y-4">
              <div className="grid grid-cols-3 gap-2">
                <div className="space-y-1">
                  <label className="text-[11px] font-mono uppercase text-gray-500">Epochs</label>
                  <input
                    type="number"
                    min="1"
                    max="300"
                    value={trainEpochs}
                    onChange={(e) => setTrainEpochs(parseInt(e.target.value) || 5)}
                    className="w-full bg-[#030712] border border-white/10 rounded px-2.5 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-neon"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-mono uppercase text-gray-500">Batch Size</label>
                  <input
                    type="number"
                    min="1"
                    max="64"
                    value={trainBatch}
                    onChange={(e) => setTrainBatch(parseInt(e.target.value) || 8)}
                    className="w-full bg-[#030712] border border-white/10 rounded px-2.5 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-neon"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-mono uppercase text-gray-500">Img Size</label>
                  <input
                    type="number"
                    min="128"
                    max="1280"
                    step="32"
                    value={trainImgSize}
                    onChange={(e) => setTrainImgSize(parseInt(e.target.value) || 640)}
                    className="w-full bg-[#030712] border border-white/10 rounded px-2.5 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-neon"
                  />
                </div>
              </div>

              {/* Compute device selector */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-mono uppercase text-gray-500">Compute Device</label>
                <div className="grid grid-cols-3 gap-2">
                  {([
                    { key: "auto", label: "AUTO", disabled: false },
                    { key: "gpu", label: "GPU", disabled: !deviceInfo.cuda_available },
                    { key: "cpu", label: "CPU", disabled: false },
                  ] as const).map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      disabled={opt.disabled}
                      onClick={() => setTrainDevice(opt.key)}
                      className={`py-1.5 text-[11px] font-mono font-bold rounded border transition-all ${
                        trainDevice === opt.key
                          ? "bg-neon/15 border-neon text-neon"
                          : "bg-[#030712] border-white/10 text-gray-400 hover:border-white/30"
                      } ${opt.disabled ? "opacity-40 cursor-not-allowed" : "active:scale-[0.97]"}`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] font-mono text-gray-600 leading-tight">
                  {deviceInfo.cuda_available
                    ? <>GPU detected: <span className="text-neon">{deviceInfo.gpu_name}</span></>
                    : "No CUDA GPU detected — training will run on CPU."}
                </p>
              </div>

              <button
                type="submit"
                disabled={isSubmittingTrain}
                className="w-full py-2 bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white text-xs font-mono font-bold rounded border border-cyan-500/20 active:scale-[0.98] transition-all disabled:opacity-50"
              >
                {isSubmittingTrain
                  ? "LAUNCHING..."
                  : `LAUNCH YOLOv8s TRAINING (${trainDevice === "gpu" ? "GPU" : trainDevice === "cpu" ? "CPU" : "AUTO"})`}
              </button>
            </form>

            {/* Historical Training Runs */}
            <div className="mt-5 pt-4 border-t border-white/5 space-y-2">
              <h4 className="text-[12px] font-mono font-bold text-gray-400 uppercase tracking-wider">
                Recent Training Runs
              </h4>
              <div className="max-h-[140px] overflow-y-auto space-y-2 scrollbar-thin">
                {trainingRuns.length === 0 ? (
                  <p className="text-[12px] font-mono text-gray-600">No training runs launched yet.</p>
                ) : (
                  trainingRuns.map((run: any) => (
                    <div
                      key={run.id}
                      className="flex justify-between items-center bg-white/2 border border-white/5 rounded p-2 text-[12px] font-mono"
                    >
                      <div className="space-y-0.5">
                        <div className="text-gray-300 font-bold">RUN: {run.id.slice(0, 8).toUpperCase()}</div>
                        <div className="text-gray-500">
                          {run.epochs} Ep / {run.batch_size} Bt / {run.img_size}px
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          run.status === "completed"
                            ? "bg-emerald-500/10 border border-emerald-500/20 text-emerald-400"
                            : run.status === "failed"
                              ? "bg-red-500/10 border border-red-500/20 text-red-400"
                              : "bg-amber-500/10 border border-amber-500/20 text-amber-400 animate-pulse font-bold"
                        }`}>
                          {run.status.toUpperCase()}
                        </span>
                        {run.error_message && (
                          <span className="text-[10px] text-red-400 max-w-[120px] truncate" title={run.error_message}>
                            {run.error_message}
                          </span>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: Key Overview & Tables */}
        <div className="xl:col-span-7 flex flex-col gap-6">
          <OverviewCards />

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 flex-1 items-stretch">
            <ShotTable />
            <StatsPanel />
          </div>

          {/* Telemetry Log Console */}
          <div className="glass-panel p-5">
            <div className="flex items-center justify-between mb-3 border-b border-white/5 pb-2">
              <div className="flex items-center gap-2 text-gray-400">
                <Terminal className="w-4 h-4 text-neon" />
                <span className="text-xs font-mono tracking-wider uppercase font-bold text-white">System Console Log</span>
              </div>
              <span className="text-[11px] font-mono text-gray-500 uppercase">SYS_LOGS // STDOUT</span>
            </div>
            
            <div className="h-24 overflow-y-auto font-mono text-[12px] text-emerald-500/80 space-y-1.5 scrollbar-thin">
              {logs.length === 0 ? (
                <p className="text-gray-600">Console idle. Awaiting user interaction...</p>
              ) : (
                logs.map((log, index) => (
                  <p key={index} className="leading-relaxed whitespace-pre-wrap">
                    {log}
                  </p>
                ))
              )}
            </div>
          </div>

        </div>

      </div>

      {/* New Session Modal Overlay */}
      {showCreateModal && (
        <div className="fixed inset-0 flex items-center justify-center bg-black/70 backdrop-blur-md z-50 p-4">
          <div className="glass-panel max-w-md w-full p-6 border-white/10 relative">
            <h3 className="text-base font-bold font-mono tracking-wider uppercase mb-4 text-white">
              Initialize New Shooting Session
            </h3>
            
            <form onSubmit={handleCreateSession} className="space-y-4">
              <div className="space-y-1">
                <label className="text-[12px] font-mono uppercase text-gray-400">Session Name</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Morning Rifle Cal.22"
                  value={newSessionName}
                  onChange={(e) => setNewSessionName(e.target.value)}
                  className="w-full bg-[#030712] border border-white/10 rounded px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-neon transition"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[12px] font-mono uppercase text-gray-400">Description (Optional)</label>
                <textarea
                  placeholder="Practice details, distance, windage etc."
                  value={newSessionDesc}
                  onChange={(e) => setNewSessionDesc(e.target.value)}
                  rows={3}
                  className="w-full bg-[#030712] border border-white/10 rounded px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-neon transition resize-none"
                />
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 border border-white/10 hover:bg-white/5 rounded text-xs font-mono text-gray-400 hover:text-white transition"
                >
                  CANCEL
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 rounded text-xs font-mono text-white font-bold transition"
                >
                  CREATE SESSION
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </main>
  );
}
