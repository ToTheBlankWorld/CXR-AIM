"use client";

import React, { useEffect, useState, useRef } from "react";
import { useStore, Shot, Session } from "@/store/useStore";
import OverviewCards from "@/components/dashboard/OverviewCards";
import LiveTargetView from "@/components/dashboard/LiveTargetView";
import ShotTable from "@/components/dashboard/ShotTable";
import StatsPanel from "@/components/dashboard/StatsPanel";
import ConnectionStatus from "@/components/dashboard/ConnectionStatus";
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
    setCurrentFrameUrl
  } = useStore();

  const [newSessionName, setNewSessionName] = useState("");
  const [newSessionDesc, setNewSessionDesc] = useState("");
  const [showCreateModal, setShowCreateModal] = useState(false);
  
  const [isUploadingBaseline, setIsUploadingBaseline] = useState(false);
  const [isDetecting, setIsDetecting] = useState(false);
  const [logs, setLogs] = useState<string[]>([]);
  
  // Camera Integration states
  const [cameraSource, setCameraSource] = useState("0");
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [isMonitoringActive, setIsMonitoringActive] = useState(false);
  const [isCalibrating, setIsCalibrating] = useState(false);
  const [zoomFactor, setZoomFactor] = useState(1.0);
  const [isCapturingBeforeFire, setIsCapturingBeforeFire] = useState(false);


  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimeoutRef = useRef<number | null>(null);

  // Helper to append log lines
  const addLog = (message: string) => {
    const time = new Date().toLocaleTimeString();
    setLogs((prev) => [`[${time}] ${message}`, ...prev.slice(0, 20)]);
  };

  // 1. Fetch active session on mount
  useEffect(() => {
    async function initSession() {
      addLog("Initializing Shooting Target Analysis Platform...");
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
            if (payload.data.method === "fallback") {
              addLog("⚠️ LIVE TELEMETRY: Baseline updated via fallback center-crop (corners not detected).");
            } else {
              addLog("LIVE TELEMETRY: Baseline target calibration completed successfully.");
            }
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
      const res = await fetch(`http://localhost:8000/api/v1/sessions/${activeSession.id}/baseline`, {
        method: "POST",
        body: formData
      });

      if (res.ok) {
        const data = await res.json();
        // Extract static path
        setBaselineUrl(data.file_path);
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
      const res = await fetch(`http://localhost:8000/api/v1/sessions/${activeSession.id}/detect`, {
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
        const res = await fetch("http://localhost:8000/api/v1/camera/stop", { method: "POST" });
        if (res.ok) {
          setIsCameraActive(false);
          setIsMonitoringActive(false);
          addLog("Camera disconnected.");
        }
      } catch (err) {
        addLog("Failed to disconnect camera.");
      }
    } else {
      try {
        addLog(`Connecting camera source: "${cameraSource}"...`);
        const res = await fetch(`http://localhost:8000/api/v1/camera/start?source=${encodeURIComponent(cameraSource)}`, { method: "POST" });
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

  const handleCalibrate = async () => {
    if (!activeSession || !isCameraActive) return;
    setIsCalibrating(true);
    addLog("Analyzing frame for rectangular paper target. Calibrating homography...");
    try {
      const res = await fetch(`http://localhost:8000/api/v1/camera/calibrate?session_id=${activeSession.id}`, { method: "POST" });
      if (res.ok) {
        const data = await res.json();
        setBaselineUrl(data.file_path);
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
      const res = await fetch(`http://localhost:8000/api/v1/camera/before_fire?session_id=${activeSession.id}`, { method: "POST" });
      if (res.ok) {
        const data = await res.json();
        setBaselineUrl(data.file_path);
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

  const toggleMonitoring = async () => {
    if (!activeSession || !isCameraActive || !baselineUrl) return;
    if (isMonitoringActive) {
      try {
        addLog("Deactivating live target monitoring...");
        const res = await fetch("http://localhost:8000/api/v1/camera/monitoring/stop", { method: "POST" });
        if (res.ok) {
          setIsMonitoringActive(false);
          addLog("Target auto-scan paused.");
        }
      } catch (err) {
        addLog("Failed to stop monitoring.");
      }
    } else {
      try {
        addLog("Activating live bullet impact auto-scan (1.0s poll)...");
        const res = await fetch(`http://localhost:8000/api/v1/camera/monitoring/start?session_id=${activeSession.id}`, { method: "POST" });
        if (res.ok) {
          setIsMonitoringActive(true);
          addLog("Auto-monitoring active. Fire shots at target to log detections.");
        } else {
          const errData = await res.json();
          addLog(`Monitoring active failed: ${errData.detail}`);
        }
      } catch (err) {
        addLog("Error starting monitoring.");
      }
    }
  };

  const handleZoomChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    setZoomFactor(val);
    try {
      await fetch(`http://localhost:8000/api/v1/camera/zoom?factor=${val}`, { method: "POST" });
    } catch (err) {
      console.error("Failed to update camera zoom:", err);
    }
  };

  const handleFire = async () => {
    if (!activeSession || !isCameraActive || !baselineUrl) return;
    setIsDetecting(true);
    addLog("FIRED! Capturing camera frame and analyzing bullet hole impacts...");
    try {
      const res = await fetch(`http://localhost:8000/api/v1/camera/fire?session_id=${activeSession.id}`, { method: "POST" });
      if (res.ok) {
        const data = await res.json();
        addLog(`Analysis complete. Found ${data.new_shots_count} new bullet holes in frame.`);
        if (data.shots_detected && data.shots_detected.length > 0) {
          data.shots_detected.forEach((shot: Shot) => {
            addShot(shot);
          });
        }
        if (data.current_frame_url) {
          setCurrentFrameUrl(data.current_frame_url);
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


  return (
    <main className="min-h-screen flex flex-col p-4 md:p-6 lg:p-8 space-y-6">
      
      {/* Top Banner Header */}
      <header className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 border-b border-white/5 pb-5">
        <div>
          <div className="flex items-center gap-2.5">
            <span className="w-2.5 h-2.5 rounded-full bg-neon animate-pulse neon-glow" />
            <h1 className="text-xl md:text-2xl font-bold font-mono tracking-wider uppercase text-white">
              CXR-AIM Platform
            </h1>
            <span className="text-[10px] px-2 py-0.5 border border-white/10 rounded-full font-mono bg-white/5 text-gray-400">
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

          {/* Session Controller Panel (Camera Streaming & Calibration) */}
          <div className="glass-panel p-6">
            <div className="flex items-center gap-2 mb-4">
              <Play className="w-5 h-5 text-neon" />
              <h3 className="text-sm font-bold font-mono tracking-wider uppercase">Live Camera Integration</h3>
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
                    <label className="text-[9px] font-mono uppercase text-gray-500">Camera Source (Index or IP URL)</label>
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
                    {isCameraActive ? "DISCONNECT" : "CONNECT"}
                  </button>
                </div>

                {/* Video Preview Feed & Zoom Slider */}
                {isCameraActive && (
                  <div className="space-y-3">
                    <div className="relative border border-white/10 rounded-lg overflow-hidden bg-black flex items-center justify-center aspect-video">
                      <img
                        src="http://localhost:8000/api/v1/camera/stream"
                        alt="Camera Video Stream Feed"
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute top-2 right-2 px-2 py-0.5 bg-black/60 rounded text-[9px] font-mono text-neon border border-neon/20 animate-pulse">
                        LIVE FEED
                      </div>
                    </div>

                    {/* Digital Zoom Slider */}
                    <div className="space-y-1.5 p-3 bg-white/2 border border-white/5 rounded-lg">
                      <div className="flex justify-between text-[10px] font-mono text-gray-400">
                        <span>DIGITAL FEED ZOOM:</span>
                        <span className="text-neon font-bold">{zoomFactor.toFixed(1)}x</span>
                      </div>
                      <input
                        type="range"
                        min="1.0"
                        max="3.0"
                        step="0.1"
                        value={zoomFactor}
                        onChange={handleZoomChange}
                        className="w-full h-1.5 bg-white/10 rounded-lg appearance-none cursor-pointer accent-neon focus:outline-none"
                        style={{
                          accentColor: "#10b981"
                        }}
                      />
                    </div>
                  </div>
                )}

                {/* Calibration & Monitoring Actions */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
                  
                  {/* Calibrate target on wall */}
                  <button
                    onClick={handleCalibrate}
                    disabled={!isCameraActive || isCalibrating}
                    className={`flex flex-col justify-between items-start text-left p-4 rounded-lg border transition h-32 ${
                      !isCameraActive
                        ? "opacity-45 border-white/5 bg-white/2 cursor-not-allowed"
                        : "border-white/10 bg-white/2 hover:bg-white/3 text-white"
                    }`}
                  >
                    <div className="mb-2">
                      <h4 className="text-xs font-bold font-mono uppercase tracking-wider mb-1">
                        1. Calibrate Target
                      </h4>
                      <p className="text-[9px] text-gray-500 leading-tight">
                        Place target sheet on the wall, then auto-detect corners and lock perspective homography mapping.
                      </p>
                    </div>
                    <span className="text-[10px] font-mono font-bold px-2 py-0.5 bg-white/5 border border-white/10 rounded">
                      {isCalibrating ? "ANALYZING..." : "CALIBRATE"}
                    </span>
                  </button>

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
                        2. Before Fire
                      </h4>
                      <p className="text-[9px] text-gray-500 leading-tight">
                        Click before firing shots. Takes a pristine snapshot to serve as the reference for differencing.
                      </p>
                    </div>
                    <span className="text-[10px] font-mono font-bold px-3 py-1 bg-blue-600 hover:bg-blue-500 text-white rounded">
                      {isCapturingBeforeFire ? "CAPTURING..." : "📷 BEFORE FIRE"}
                    </span>
                  </button>
 
                  {/* Fired snapshot trigger */}
                  <button
                    onClick={handleFire}
                    disabled={!isCameraActive || !baselineUrl || isDetecting}
                    className={`flex flex-col justify-between items-start text-left p-4 rounded-lg border transition h-32 ${
                      !isCameraActive || !baselineUrl
                        ? "opacity-45 border-white/5 bg-white/2 cursor-not-allowed"
                        : "border-red-500/20 bg-red-500/5 hover:bg-red-500/10 text-white"
                    }`}
                  >
                    <div className="mb-2">
                      <h4 className="text-xs font-bold font-mono uppercase tracking-wider mb-1 text-red-400">
                        3. Trigger Fired
                      </h4>
                      <p className="text-[9px] text-gray-500 leading-tight">
                        Click after firing a shot. Snaps the live camera feed and compares it against the "Before Fire" baseline.
                      </p>
                    </div>
                    <span className="text-[10px] font-mono font-bold px-3 py-1 bg-red-600 hover:bg-red-500 text-white rounded">
                      {isDetecting ? "ANALYZING IMPACT..." : "🔥 TRIGGER FIRED"}
                    </span>
                  </button>
 
                </div>

                {/* Manual file upload fallback */}
                <div className="border-t border-white/5 pt-3 mt-3 flex justify-between items-center text-[10px] font-mono text-gray-500">
                  <span>MANUAL FILE UPLOADS:</span>
                  <label className="text-neon hover:underline cursor-pointer">
                    UPLOAD BASE
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleBaselineUpload}
                      className="hidden"
                    />
                  </label>
                  <span>|</span>
                  <label className={`text-neon hover:underline cursor-pointer ${!baselineUrl ? "pointer-events-none opacity-40" : ""}`}>
                    ANALYZE FILE
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleDetectUpload}
                      className="hidden"
                      disabled={!baselineUrl}
                    />
                  </label>
                </div>

              </div>
            )}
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
              <span className="text-[9px] font-mono text-gray-500 uppercase">SYS_LOGS // STDOUT</span>
            </div>
            
            <div className="h-24 overflow-y-auto font-mono text-[10px] text-emerald-500/80 space-y-1.5 scrollbar-thin">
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
                <label className="text-[10px] font-mono uppercase text-gray-400">Session Name</label>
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
                <label className="text-[10px] font-mono uppercase text-gray-400">Description (Optional)</label>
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
