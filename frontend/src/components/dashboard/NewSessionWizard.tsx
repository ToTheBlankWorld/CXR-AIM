"use client";

import { BACKEND_URL } from "@/config";
import React, { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";

import TargetPreview from "@/components/dashboard/TargetPreview";
import type { TargetDefinition } from "@/components/dashboard/targetTypes";
import { alertDialog } from "@/components/ui/confirm-dialog";
import { fetchActiveSessions } from "@/lib/activeSession";
import type { Session } from "@/store/useStore";

/**
 * Three-step New Session wizard. Extracted from page.tsx during the Stage
 * 3B dashboard modularization; the JSX, handlers and workflow state below
 * are the original inline blocks, moved without changes apart from the
 * page-boundary callbacks that replace direct page-state access:
 *
 *   - open / onClose        the page still gates visibility
 *   - onLog                 the page log helper
 *   - onSyncTargets         the page target-definition sync (select focus)
 *   - onShooterStatusChange keeps the page activeUnitShooters list in sync
 *   - onSessionActivated    page applies the post-start side effects
 *   - draft fields + setters stay page-owned (shared with the legacy
 *     create handler and the mount-time date default)
 *
 * The component is always mounted and gates its own overlay with
 * `{open && ...}`, exactly like the inline block it replaces, so wizard
 * state persists across open/close the same way it did in page.tsx.
 */

interface UnitPersonnel {
  id: string;
  name: string;
  status?: string;
  shooter_id?: string;
  shooter_name?: string;
  badge_number?: string | number;
  rank?: string;
}

interface RawUnitPersonnel {
  id?: string | number;
  shooter_id?: string | number;
  name?: string;
  shooter_name?: string;
  rank?: string;
  badge_number?: string | number;
  status?: string;
}

interface UnitSummary {
  unit_number: string;
}

interface LaneAssignmentPayload {
  lane: number;
  targetId: string;
  shooterId: string;
}

interface NewSessionWizardProps {
  open: boolean;
  onClose: () => void;
  onLog: (message: string) => void;
  onSyncTargets: () => void;
  onShooterStatusChange: (personId: string, nextStatus: string) => void;
  onSessionActivated: (session: Session) => Promise<void>;
  targetDefinitions: TargetDefinition[];
  newSessionUnitNumber: string;
  setNewSessionUnitNumber: React.Dispatch<React.SetStateAction<string>>;
  newSessionDate: string;
  setNewSessionDate: React.Dispatch<React.SetStateAction<string>>;
  newSessionTargetType: string;
  setNewSessionTargetType: React.Dispatch<React.SetStateAction<string>>;
  newSessionRange: string;
  setNewSessionRange: React.Dispatch<React.SetStateAction<string>>;
  newSessionDrillType: string;
  setNewSessionDrillType: React.Dispatch<React.SetStateAction<string>>;
  newSessionBulletsPerDrill: number;
  setNewSessionBulletsPerDrill: React.Dispatch<React.SetStateAction<number>>;
  newSessionBulletCaliber: number;
  setNewSessionBulletCaliber: React.Dispatch<React.SetStateAction<number>>;
}

const WIZARD_TITLE_ID = "new-session-wizard-title";
const ASSIGNMENT_TITLE_ID = "new-session-wizard-assignment-title";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (element) => element.getAttribute("aria-hidden") !== "true"
  );
}

export default function NewSessionWizard({
  open,
  onClose,
  onLog,
  onSyncTargets,
  onShooterStatusChange,
  onSessionActivated,
  targetDefinitions,
  newSessionUnitNumber,
  setNewSessionUnitNumber,
  newSessionDate,
  setNewSessionDate,
  newSessionTargetType,
  setNewSessionTargetType,
  newSessionRange,
  setNewSessionRange,
  newSessionDrillType,
  setNewSessionDrillType,
  newSessionBulletsPerDrill,
  setNewSessionBulletsPerDrill,
  newSessionBulletCaliber,
  setNewSessionBulletCaliber,
}: NewSessionWizardProps) {
  // New Session Creation Wizard states
  const [setupStep, setSetupStep] = useState<1 | 2 | 3>(1);
  const [createdSessionId, setCreatedSessionId] = useState<string | null>(null);
  const [createdUnitNumber, setCreatedUnitNumber] = useState<string | null>(null);
  const [unitPersonnel, setUnitPersonnel] = useState<UnitPersonnel[]>([]);
  const [newSessionTargetCount, setNewSessionTargetCount] = useState<number>(20);
  const [laneAssignments, setLaneAssignments] = useState<{ [lane: number]: { id: string; name: string }[] }>({});
  const [availableShootersSearch, setAvailableShootersSearch] = useState("");
  const [assigningLane, setAssigningLane] = useState<number | null>(null);
  const [isSavingAssignments, setIsSavingAssignments] = useState(false);

  // Dialog semantics: the wizard is a modal, so it owns initial focus,
  // restores focus to the opener on close and keeps Tab inside itself.
  // Escape mirrors CANCEL (cancel the assignment sub-dialog first).
  const dialogRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const resetWizardPosition = () => {
    setSetupStep(1);
    setAssigningLane(null);
    setAvailableShootersSearch("");
  };

  const handleWizardCancel = () => {
    resetWizardPosition();
    onClose();
  };

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current = (document.activeElement as HTMLElement | null) ?? null;
    dialogRef.current?.focus();
    return () => {
      const previous = previousFocusRef.current;
      previousFocusRef.current = null;
      if (previous && document.contains(previous)) previous.focus();
    };
  }, [open]);

  const handleDialogKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (assigningLane !== null) {
        setAssigningLane(null);
        setAvailableShootersSearch("");
        return;
      }
      handleWizardCancel();
      return;
    }
    if (event.key !== "Tab") return;
    const panel = dialogRef.current;
    if (!panel) return;
    const focusable = getFocusableElements(panel);
    if (focusable.length === 0) {
      event.preventDefault();
      panel.focus();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement as HTMLElement | null;
    if (event.shiftKey && (active === first || active === panel)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  };
  
  // Dynamic Units for Session Wizard
  const [dynamicUnits, setDynamicUnits] = useState<string[]>(["Delta-3", "1A", "1B", "Demo Unit"]);
  const [createSessionUnitSearch, setCreateSessionUnitSearch] = useState("");
  const [isCreateUnitDropdownOpen, setIsCreateUnitDropdownOpen] = useState(false);
  const createUnitDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      const fetchCreateSessionUnits = async () => {
        try {
          const res = await fetch(`${BACKEND_URL}/api/v1/units`, { credentials: "include" });
          if (res.ok) {
            const data = await res.json();
            const unitNums = data.map((u: UnitSummary) => u.unit_number);
            setDynamicUnits(prev => Array.from(new Set([...prev, ...unitNums])));
          }
        } catch (err) {
          console.error("Failed to fetch units for session wizard:", err);
        }
      };
      fetchCreateSessionUnits();
    }
  }, [open]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (createUnitDropdownRef.current && !createUnitDropdownRef.current.contains(event.target as Node)) {
        setIsCreateUnitDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleCreateSessionWizardStep1 = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSessionUnitNumber.trim()) return;

    try {
      onLog(`Creating draft session for Unit "${newSessionUnitNumber}"...`);
      
      const res = await fetch(`${BACKEND_URL}/api/v1/sessions/setup`, {
        credentials: "include",
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ 
          unitNumber: newSessionUnitNumber,
          targetType: newSessionTargetType,
          range: newSessionRange,
          drillType: newSessionDrillType,
          roundsPerShooter: newSessionBulletsPerDrill,
          caliber: newSessionBulletCaliber.toString(),
          sessionDate: newSessionDate ? newSessionDate.replace("T", " ") : undefined,
          targetCount: newSessionTargetCount
        })
      });

      if (res.ok) {
        const data = await res.json();
        setCreatedSessionId(data.sessionId);
        setCreatedUnitNumber(data.unitNumber);
        onLog(`Session created: ${data.sessionId} for Unit ${data.unitNumber}.`);
        
        // Fetch unit personnel
        onLog(`Loading personnel for Unit ${data.unitNumber}...`);
        let personnelRes = await fetch(`${BACKEND_URL}/api/v1/units/personnel?unit_number=${encodeURIComponent(data.unitNumber)}`, { credentials: "include" });
        if (!personnelRes.ok) {
          personnelRes = await fetch(`${BACKEND_URL}/api/v1/units/shooters?unit_number=${encodeURIComponent(data.unitNumber)}`, { credentials: "include" });
        }
        if (personnelRes.ok) {
          const personnelData = await personnelRes.json();
          const normalized = personnelData.map((p: RawUnitPersonnel) => ({
            id: String(p.shooter_id || p.id),
            shooter_id: String(p.shooter_id || p.id),
            name: p.shooter_name || p.name || `Shooter #${p.badge_number || p.shooter_id || p.id}`,
            rank: p.rank || "Pvt",
            badge_number: p.badge_number || p.shooter_id || p.id,
            status: p.status || "Ready"
          }));
          setUnitPersonnel(normalized);
          onLog(`Loaded ${normalized.length} personnel.`);
        } else {
          setUnitPersonnel([]);
        }
        
        // Clear old lane assignments
        setLaneAssignments({});
        setAvailableShootersSearch("");
        
        // Go to page 2
        setSetupStep(2);
      } else {
        let errorMessage = "Unknown error";
        try {
          const err = await res.json();
          if (Array.isArray(err.detail)) {
            errorMessage =
              err.detail
                .map((d: { loc?: unknown[]; msg?: string }) =>
                  `${(d.loc ?? []).slice(1).join(".") || "body"}: ${d.msg ?? "invalid"}`)
                .join("; ") || JSON.stringify(err.detail);
          } else {
            errorMessage = err.detail || err.message || JSON.stringify(err);
          }
        } catch {
          try {
            const textErr = await res.text();
            errorMessage = textErr || `Server returned status ${res.status}`;
          } catch {
            errorMessage = `Server returned status ${res.status}`;
          }
        }
        onLog(`Session creation failed: ${errorMessage}`);
        void alertDialog({
          title: "Session not created",
          description: `Failed to create session: ${errorMessage}`,
          tone: "danger",
        });
      }
    } catch (error) {
      const err = error as { name?: string; message?: string };
      console.error("Session creation error:", error);
      if (error instanceof TypeError || err.name === "TypeError" || err.message?.includes("fetch") || err.message?.includes("Network")) {
        onLog("Unable to reach the backend.");
        void alertDialog({
          title: "Connection failed",
          description: "Unable to reach the backend.",
          tone: "danger",
        });
      } else {
        onLog(`Session creation error: ${err.message || "Unknown error"}`);
        void alertDialog({
          title: "Session not created",
          description: `Session creation error: ${err.message || "Unknown error"}`,
          tone: "danger",
        });
      }
    }
  };

  const toggleAttendance = async (person: UnitPersonnel) => {
    const isCurrentlyAbsent = person.status === "Absent";
    const nextStatus = isCurrentlyAbsent ? "Ready" : "Absent";
    
    // Optimistic state updates
    setUnitPersonnel(prev => prev.map(p => p.id === person.id ? { ...p, status: nextStatus } : p));
    
    try {
      let res = await fetch(`${BACKEND_URL}/api/v1/units/shooters/status?unit_number=${encodeURIComponent(createdUnitNumber || "")}&shooter_id=${encodeURIComponent(person.id)}`, {
        credentials: "include",
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus })
      });
      if (!res.ok) {
        res = await fetch(`${BACKEND_URL}/api/v1/units/${encodeURIComponent(createdUnitNumber || "")}/shooters/${encodeURIComponent(person.id)}/status`, {
          credentials: "include",
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: nextStatus })
        });
      }
      if (!res.ok) {
        throw new Error("Failed to update attendance on server");
      }
      
      // Keep activeUnitShooters updated
      onShooterStatusChange(person.id, nextStatus);
    } catch (err) {
      console.error(err);
      // Revert optimistic update
      setUnitPersonnel(prev => prev.map(p => p.id === person.id ? { ...p, status: person.status } : p));
      void alertDialog({
        title: "Attendance not saved",
        description: "Failed to update shooter attendance. Please try again.",
        tone: "danger",
      });
    }
  };

  const handleStartSessionWizard = async () => {
    if (!createdSessionId) return;
    
    const assignedShooters = Object.entries(laneAssignments);
    if (assignedShooters.length < 1) {
      void alertDialog({
        title: "Assigned shooter required",
        description: "Cannot start session. Minimum 1 assigned shooter is required.",
        tone: "warning",
      });
      return;
    }
    
    setIsSavingAssignments(true);
    try {
      onLog(`Saving lane assignments for session ${createdSessionId}...`);
      
      const payload: LaneAssignmentPayload[] = [];
      assignedShooters.forEach(([lane, shooters]) => {
        if (Array.isArray(shooters)) {
          shooters.forEach((shooter) => {
            payload.push({
              lane: parseInt(lane),
              targetId: `T${parseInt(lane).toString().padStart(2, '0')}`,
              shooterId: shooter.id
            });
          });
        }
      });
      
      const saveRes = await fetch(`${BACKEND_URL}/api/v1/sessions/${createdSessionId}/lane-assignments`, {
        credentials: "include",
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      
      if (!saveRes.ok) {
        const err = await saveRes.json();
        void alertDialog({
          title: "Lane assignments not saved",
          description: `Failed to save lane assignments: ${err.detail || "Unknown error"}`,
          tone: "danger",
        });
        setIsSavingAssignments(false);
        return;
      }
      
      onLog("Lane assignments saved successfully. Starting session...");
      
      const startRes = await fetch(`${BACKEND_URL}/api/v1/sessions/${createdSessionId}/start`, {
        credentials: "include",
        method: "POST"
      });
      
      if (startRes.ok) {
        onLog("Session started successfully!");
        
        // Post-start confirmation via the reachable /sessions/active/all
        // endpoint (see src/lib/activeSession.ts): prefer the session that
        // was just started, fall back to the first active one. A failed
        // request is logged with its reason and never presented as "no
        // active session"; the wizard stays open in both cases.
        const { ok: activeOk, sessions: activeSessions, error: activeError } = await fetchActiveSessions();
        const session = activeOk
          ? (activeSessions.find((s) => s.id === createdSessionId) ?? activeSessions[0] ?? null)
          : null;
        if (session) {
          await onSessionActivated(session);
          onClose();
          setSetupStep(1);
          setCreatedSessionId(null);
          setCreatedUnitNumber(null);
          setLaneAssignments({});
        } else if (activeOk) {
          onLog("Session started, but no active session could be confirmed yet.");
        } else {
          // Stage 4-K: surface the real reason (network / HTTP / malformed
          // payload) instead of leaving the operator without feedback.
          onLog(`Session started, but the active-session confirmation failed: ${activeError}`);
        }
      } else {
        const err = await startRes.json();
        void alertDialog({
          title: "Session not started",
          description: `Failed to start session: ${err.detail || "Unknown error"}`,
          tone: "danger",
        });
      }
    } catch (err) {
      const e = err as { message?: string } | undefined;
      console.error("Error starting session:", err);
      void alertDialog({
        title: "Session not started",
        description: `Error starting session: ${e?.message || "Connection error occurred"}`,
        tone: "danger",
      });
    } finally {
      setIsSavingAssignments(false);
    }
  };


  return (
    <>
      {/* New Session Modal Overlay */}
       {open && (
        <div className="fixed inset-0 flex items-center justify-center bg-black/70 backdrop-blur-md z-50 p-4 animate-fade-in">
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={WIZARD_TITLE_ID}
            tabIndex={-1}
            onKeyDown={handleDialogKeyDown}
            className={`glass-panel w-full max-h-[90vh] overflow-y-auto p-6 border-border-custom relative scrollbar-thin transition-all duration-300 focus:outline-none ${
              setupStep === 3 ? "max-w-4xl" : "max-w-md"
            }`}
          >
            
            {/* Header */}
            <div className="flex justify-between items-center mb-4 pb-3 border-b border-divider-custom">
              <h3 id={WIZARD_TITLE_ID} className="text-base font-bold tracking-wider uppercase text-text-primary">
                {setupStep === 1 && "Step 1: Session Details"}
                {setupStep === 2 && "Step 2: Unit Personnel Loaded"}
                {setupStep === 3 && "Step 3: Lane Assignments"}
              </h3>
              
              {/* Step indicator */}
              <div className="flex items-center gap-1.5 text-[11px]">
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
                  <div className="space-y-1 relative" ref={createUnitDropdownRef}>
                    <label className="text-[11px] uppercase text-text-disabled">Unit Number</label>
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setIsCreateUnitDropdownOpen(!isCreateUnitDropdownOpen)}
                        className="w-full bg-surface-secondary border border-border-custom rounded px-3 py-2 text-xs text-text-primary focus:outline-none focus:border-neon transition cursor-pointer flex items-center justify-between gap-2"
                      >
                        <span className="truncate">
                          {newSessionUnitNumber ? `Unit ${newSessionUnitNumber}` : "Select or Search Unit..."}
                        </span>
                        <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${isCreateUnitDropdownOpen ? "rotate-180" : ""}`} />
                      </button>

                      {isCreateUnitDropdownOpen && (
                        <div className="absolute left-0 right-0 mt-1 rounded-md shadow-2xl z-50 p-2 border bg-surface-secondary border-border-custom font-sans">
                          {/* Search Input */}
                          <div className="relative mb-2">
                            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-text-disabled" />
                            <input
                              type="text"
                              value={createSessionUnitSearch}
                              onChange={(e) => setCreateSessionUnitSearch(e.target.value)}
                              placeholder="Search unit name..."
                              autoFocus
                              className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded outline-none border bg-alternate border-border-custom text-text-primary focus:border-neon"
                            />
                          </div>

                          {/* Filtered Unit Options */}
                          <div className="max-h-48 overflow-y-auto flex flex-col gap-1">
                            {dynamicUnits
                              .filter(u => u.toLowerCase().includes(createSessionUnitSearch.toLowerCase()))
                              .map(uNum => {
                                const isSelected = newSessionUnitNumber === uNum;
                                return (
                                  <button
                                    key={uNum}
                                    type="button"
                                    onClick={() => {
                                      setNewSessionUnitNumber(uNum);
                                      setIsCreateUnitDropdownOpen(false);
                                      setCreateSessionUnitSearch("");
                                    }}
                                    className={`flex items-center justify-between px-2.5 py-1.5 rounded text-xs text-left transition cursor-pointer ${
                                      isSelected ? "bg-indigo-600 text-text-primary font-bold" : "hover:bg-alternate text-text-secondary hover:text-text-primary"
                                    }`}
                                  >
                                    <span>Unit {uNum}</span>
                                    {isSelected && <Check className="w-3.5 h-3.5 text-white" />}
                                  </button>
                                );
                              })
                            }
                            
                            {/* Allow Custom Unit Name Entry */}
                            {createSessionUnitSearch.trim() && !dynamicUnits.some(u => u.toLowerCase() === createSessionUnitSearch.trim().toLowerCase()) && (
                              <button
                                type="button"
                                onClick={() => {
                                  const customVal = createSessionUnitSearch.trim();
                                  setNewSessionUnitNumber(customVal);
                                  setDynamicUnits(prev => Array.from(new Set([...prev, customVal])));
                                  setIsCreateUnitDropdownOpen(false);
                                  setCreateSessionUnitSearch("");
                                }}
                                className="flex items-center justify-between px-2.5 py-1.5 rounded text-xs text-left transition cursor-pointer bg-neon/10 border border-neon/30 text-neon hover:bg-neon/20"
                              >
                                <span>+ Add New Unit &quot;{createSessionUnitSearch.trim()}&quot;</span>
                              </button>
                            )}

                            {dynamicUnits.filter(u => u.toLowerCase().includes(createSessionUnitSearch.toLowerCase())).length === 0 && !createSessionUnitSearch.trim() && (
                              <div className="py-2 text-center text-xs text-text-disabled">
                                No units registered
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] uppercase text-text-disabled">Date & Time</label>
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
                  <label className="text-[11px] uppercase text-text-disabled">Target Type</label>
                  <select
                    value={newSessionTargetType}
                    onChange={(e) => setNewSessionTargetType(e.target.value)}
                    onFocus={() => onSyncTargets()}
                    className="w-full bg-surface-secondary border border-border-custom rounded px-3 py-2 text-xs font-mono text-text-primary focus:outline-none focus:border-neon transition"
                  >
                    {targetDefinitions.map((target) => (
                      <option key={target.id} value={target.id}>
                        {target.name} ({target.width_mm}x{target.height_mm} mm)
                      </option>
                    ))}
                    {targetDefinitions.length === 0 && (
                      <>
                        <option value="bp_target_lab">Authored Target Blueprint (415x1138 mm)</option>
                        <option value="blueprint_outdoor_target">Outdoor Target Reference (435x1150 mm)</option>
                      </>
                    )}
                  </select>
                </div>

                {/* Target Preview */}
                <div className="space-y-1">
                  <label className="text-[11px] uppercase text-text-disabled">Target Preview</label>
                  <TargetPreview 
                    target={
                      targetDefinitions.find(t => t.id === newSessionTargetType) || 
                      (newSessionTargetType === "blueprint_outdoor_target" ? {
                        name: "Outdoor Target Reference",
                        width_mm: 435.0,
                        height_mm: 1149.6,
                        bullseyes: [],
                        scoring_regions: [
                          { id: 1, name: "Outer Silhouette", value: 3, x_min_mm: 40.0, y_min_mm: 42.5, x_max_mm: 395.0, y_max_mm: 1100.0 },
                          { id: 2, name: "Center Mass", value: 5, x_min_mm: 140.0, y_min_mm: 300.0, x_max_mm: 295.0, y_max_mm: 700.0 }
                        ],
                        bullet_compatibility: ["4.5", "5.56", "7.62", "9.0"],
                        decimal_scoring_supported: true
                      } : {
                        name: "Authored Target Blueprint",
                        width_mm: 414.6,
                        height_mm: 1138.3,
                        bullseyes: [],
                        scoring_regions: [
                          { id: 1, name: "Outer Torso", value: 3, x_min_mm: 40.0, y_min_mm: 42.5, x_max_mm: 374.0, y_max_mm: 1090.0 },
                          { id: 2, name: "Center Zone", value: 5, x_min_mm: 130.0, y_min_mm: 280.0, x_max_mm: 284.0, y_max_mm: 680.0 }
                        ],
                        bullet_compatibility: ["4.5", "5.56", "7.62", "9.0"],
                        decimal_scoring_supported: true
                      })
                    }
                    className="h-32 w-full"
                  />
                </div>

                {/* Range & Drill Type */}
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-[11px] uppercase text-text-disabled">Range</label>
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
                    <label className="text-[11px] uppercase text-text-disabled">Drill Type</label>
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
                    <label className="text-[11px] uppercase text-text-disabled">Rounds Per Shooter</label>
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
                    <label className="text-[11px] uppercase text-text-disabled">Caliber</label>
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
                      onClose();
                      setSetupStep(1);
                      setNewSessionTargetCount(20);
                    }}
                    className="px-4 py-2 border border-border-custom hover:bg-surface-secondary rounded text-xs text-text-disabled hover:text-text-primary transition"
                  >
                    CANCEL
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-text-primary text-xs font-bold rounded shadow-lg active:scale-95 transition"
                  >
                    CONTINUE
                  </button>
                </div>
              </form>
            )}

            {/* STEP 2: UNIT PERSONNEL */}
            {setupStep === 2 && (
              <div className="space-y-5">
                <div className="p-4 bg-alternate border border-divider-custom rounded-xl space-y-2">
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
                  <h4 className="text-[11px] uppercase text-text-disabled tracking-wider">Personnel Roster:</h4>
                  <div className="bg-surface-secondary border border-border-custom rounded-lg p-3 max-h-[250px] overflow-y-auto text-xs text-text-secondary divide-y divide-divider-custom scrollbar-thin">
                    {unitPersonnel.map((person) => {
                      const isAbsent = (person.status || "").toLowerCase() === "absent";
                      const name = person.name || person.shooter_name || `Shooter #${person.badge_number || person.shooter_id || person.id}`;
                      const badge = person.badge_number || person.shooter_id || person.id;
                      const rank = person.rank || "Pvt";
                      return (
                        <div key={person.id || person.shooter_id} className="py-2 flex items-center justify-between hover:bg-white/2 rounded px-2 transition-all">
                          <label className="flex items-center gap-3 cursor-pointer select-none py-1 flex-1">
                            <input
                              type="checkbox"
                              checked={!isAbsent}
                              onChange={() => toggleAttendance(person)}
                              className="w-4 h-4 rounded border-border-custom bg-surface-secondary text-neon focus:ring-neon/30 focus:ring-offset-0 transition cursor-pointer"
                            />
                            <div className="flex flex-col">
                              <span className={`font-semibold transition-all ${isAbsent ? "text-text-disabled line-through" : "text-text-primary"}`}>
                                {name}
                              </span>
                              <span className="text-text-disabled text-[11px]">{rank} • #{badge}</span>
                            </div>
                          </label>
                          <span className={`text-[11px] font-bold px-1.5 py-0.5 rounded border transition-all ${
                            isAbsent
                              ? "bg-red-950/20 border-red-500/20 text-red-400"
                              : "bg-emerald-950/20 border-emerald-500/20 text-emerald-400"
                          }`}>
                            {isAbsent ? "ABSENT" : "PRESENT"}
                          </span>
                        </div>
                      );
                    })}
                    {unitPersonnel.length === 0 && (
                      <p className="text-center py-6 text-text-disabled">No personnel registered for this unit.</p>
                    )}
                  </div>
                </div>

                <div className="flex justify-between gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setSetupStep(1)}
                    className="px-4 py-2 border border-border-custom hover:bg-surface-secondary rounded text-xs text-text-disabled hover:text-text-primary transition"
                  >
                    BACK
                  </button>
                  <button
                    type="button"
                    onClick={() => setSetupStep(3)}
                    className="px-5 py-2 bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-text-primary text-xs font-bold rounded shadow-lg active:scale-95 transition"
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
                {(() => {
                  const assignedCount = Object.values(laneAssignments).reduce((sum, arr) => sum + (arr ? arr.length : 0), 0);
                  const emptyLanes = newSessionTargetCount - Object.keys(laneAssignments).length;
                  const activePersonnelCount = unitPersonnel.filter(p => p.status !== "Absent").length;
                  const unassignedCount = activePersonnelCount - assignedCount;

                  return (
                    <div className="grid grid-cols-3 gap-4 text-center font-mono text-[11px]">
                      <div className="bg-emerald-950/20 border border-emerald-500/20 rounded-xl py-2 px-3">
                        <span className="block text-[11px] text-success-val uppercase tracking-wider mb-0.5">Assigned Shooters</span>
                        <span className="text-text-primary font-bold text-sm">{assignedCount}</span>
                      </div>
                      <div className="bg-alternate border border-divider-custom rounded-xl py-2 px-3">
                        <span className="block text-[11px] text-text-disabled uppercase tracking-wider mb-0.5">Empty Lanes</span>
                        <span className="text-text-primary font-bold text-sm">{emptyLanes}</span>
                      </div>
                      <div className="bg-indigo-950/20 border border-indigo-500/20 rounded-xl py-2 px-3">
                        <span className="block text-[11px] text-indigo-600 uppercase tracking-wider mb-0.5">Unassigned</span>
                        <span className="text-text-primary font-bold text-sm">{unassignedCount}</span>
                      </div>
                    </div>
                  );
                })()}

                <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-stretch min-h-[400px]">
                  
                  {/* Left Column: Available Shooters */}
                  <div className="md:col-span-4 flex flex-col gap-3 p-4 bg-surface-secondary/50 border border-divider-custom rounded-xl">
                    <div className="leading-tight">
                      <h4 className="text-xs font-bold text-text-primary uppercase tracking-wider">AVAILABLE SHOOTERS</h4>
                      <p className="text-[11px] text-text-disabled mt-0.5">Roster of shooters who can be assigned</p>
                    </div>

                    {/* Search input */}
                    <input
                      type="text"
                      placeholder="🔍 Search name..."
                      value={availableShootersSearch}
                      onChange={(e) => setAvailableShootersSearch(e.target.value)}
                      className="w-full bg-surface-secondary border border-border-custom rounded px-2.5 py-1.5 text-xs text-text-primary focus:outline-none focus:border-neon transition"
                    />

                    {/* Scrollable list */}
                    <div className="flex-1 max-h-[300px] overflow-y-auto space-y-1.5 scrollbar-thin pr-1">
                      {unitPersonnel
                        .filter(p => p.status !== "Absent")
                        .filter(p => !Object.values(laneAssignments).some((arr) => arr && arr.some((s) => s.id === p.id)))
                        .filter(p => p.name.toLowerCase().includes(availableShootersSearch.toLowerCase()))
                        .map(p => (
                          <div key={p.id} className="p-2 bg-alternate hover:bg-surface-secondary border border-divider-custom rounded-lg flex justify-between items-center text-xs group transition">
                            <div className="flex flex-col min-w-0">
                              <span className="text-text-primary font-semibold truncate">{p.name}</span>
                              <span className="text-text-disabled text-[11px]">ID: {p.id}</span>
                            </div>
                            {assigningLane !== null && (
                              <button
                                onClick={() => {
                                  const currentArr = laneAssignments[assigningLane] || [];
                                  if (currentArr.length < 2) {
                                    setLaneAssignments({
                                      ...laneAssignments,
                                      [assigningLane]: [...currentArr, p]
                                    });
                                  }
                                  setAssigningLane(null);
                                }}
                                className="px-2 py-1 bg-indigo-600 hover:bg-indigo-500 text-white rounded text-[11px] font-bold active:scale-95 transition"
                              >
                                ASSIGN
                              </button>
                            )}
                          </div>
                        ))}
                      {unitPersonnel.filter(p => p.status !== "Absent").filter(p => !Object.values(laneAssignments).some((arr) => arr && arr.some((s) => s.id === p.id))).length === 0 && (
                        <p className="text-center py-10 text-xs text-text-disabled">No available shooters.</p>
                      )}
                    </div>
                  </div>

                  {/* Right Column: Lane Table */}
                  <div className="md:col-span-8 flex flex-col p-4 bg-surface-secondary/30 border border-divider-custom rounded-xl">
                    <div className="leading-tight mb-3">
                      <h4 className="text-xs font-bold text-text-primary uppercase tracking-wider">LANE ASSIGNMENT TABLE</h4>
                      <p className="text-[11px] text-text-disabled mt-0.5">Assign personnel to physical lanes (1-{newSessionTargetCount})</p>
                    </div>

                    <div className="flex-1 max-h-[350px] overflow-y-auto border border-divider-custom rounded-lg scrollbar-thin">
                      <table className="w-full border-collapse font-mono text-[11px] text-left">
                        <thead>
                          <tr className="bg-alternate text-text-disabled font-bold border-b border-divider-custom">
                            <th className="py-2.5 px-4 text-center w-16">Lane</th>
                            <th className="py-2.5 px-3 w-20">Target</th>
                            <th className="py-2.5 px-4">Assigned Shooters</th>
                            <th className="py-2.5 px-4 text-right w-24">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-divider-custom">
                          {Array.from({ length: newSessionTargetCount }, (_, i) => {
                            const laneNum = i + 1;
                            const targetId = `T${laneNum.toString().padStart(2, '0')}`;
                            const assigned = laneAssignments[laneNum] || [];
                            
                            return (
                              <tr key={laneNum} className={`hover:bg-alternate transition ${assigningLane === laneNum ? "bg-indigo-600/10" : ""}`}>
                                <td className="py-2 px-4 text-center font-bold text-text-secondary">
                                  {laneNum.toString().padStart(2, '0')}
                                </td>
                                <td className="py-2 px-3 text-indigo-600 font-bold">
                                  {targetId}
                                </td>
                                <td className="py-2 px-4">
                                  {assigned.length > 0 ? (
                                    <div className="flex flex-wrap gap-1.5">
                                      {assigned.map((s) => (
                                        <div key={s.id} className="flex items-center gap-1 bg-indigo-950/40 border border-indigo-500/30 text-text-primary px-2 py-0.5 rounded text-[11px] font-bold">
                                          <span>{s.name}</span>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              const nextAssignments = { ...laneAssignments };
                                              nextAssignments[laneNum] = assigned.filter((item) => item.id !== s.id);
                                              if (nextAssignments[laneNum].length === 0) {
                                                delete nextAssignments[laneNum];
                                              }
                                              setLaneAssignments(nextAssignments);
                                            }}
                                            className="text-rose-400 hover:text-rose-300 font-bold ml-1 cursor-pointer focus:outline-none"
                                          >
                                            &times;
                                          </button>
                                        </div>
                                      ))}
                                    </div>
                                  ) : (
                                    <span className="text-text-disabled italic">Empty</span>
                                  )}
                                </td>
                                <td className="py-2 px-4 text-right">
                                  {assigned.length < 2 ? (
                                    <button
                                      onClick={() => setAssigningLane(laneNum)}
                                      className={`px-2 py-0.5 rounded text-[11px] font-bold active:scale-95 transition ${
                                        assigningLane === laneNum
                                          ? "bg-warning-val text-text-primary animate-pulse"
                                          : "bg-surface-secondary border border-border-custom text-text-disabled hover:text-text-primary hover:bg-surface-secondary"
                                      }`}
                                    >
                                      {assigningLane === laneNum ? "SELECTING..." : assigned.length === 1 ? "ADD SECOND" : "ASSIGN"}
                                    </button>
                                  ) : (
                                    <button
                                      onClick={() => {
                                        const nextAssignments = { ...laneAssignments };
                                        delete nextAssignments[laneNum];
                                        setLaneAssignments(nextAssignments);
                                      }}
                                      className="px-2 py-0.5 bg-rose-950/40 border border-rose-500/30 text-rose-400 hover:bg-rose-900/40 rounded text-[11px] font-bold active:scale-95 transition"
                                    >
                                      CLEAR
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
                    className="px-4 py-2 border border-border-custom hover:bg-surface-secondary rounded text-xs text-text-disabled hover:text-text-primary transition"
                  >
                    BACK
                  </button>
                  
                  <div className="flex gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        setSetupStep(1);
                        setAssigningLane(null);
                      }}
                      className="px-4 py-2 border border-border-custom hover:bg-surface-secondary rounded text-xs text-text-disabled hover:text-text-primary transition"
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
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby={ASSIGNMENT_TITLE_ID}
                  className="glass-panel max-w-sm w-full p-5 border-border-custom space-y-4"
                >
                  <div className="flex justify-between items-center border-b border-divider-custom pb-2">
                    <h4 id={ASSIGNMENT_TITLE_ID} className="text-sm font-bold text-text-primary uppercase">
                      Assign Shooter (Lane {assigningLane.toString().padStart(2, '0')})
                    </h4>
                    <button 
                      type="button"
                      aria-label="Close assignment dialog"
                      onClick={() => {
                        setAssigningLane(null);
                        setAvailableShootersSearch("");
                      }} 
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
                      className="w-full bg-surface-secondary border border-border-custom rounded px-2.5 py-1.5 text-xs text-text-primary focus:outline-none focus:border-neon transition"
                    />

                    <div className="max-h-[220px] overflow-y-auto space-y-1.5 scrollbar-thin">
                      {unitPersonnel
                        .filter(p => p.status !== "Absent")
                        .filter(p => !Object.values(laneAssignments).some((arr) => arr && arr.some((s) => s.id === p.id)))
                        .filter(p => p.name.toLowerCase().includes(availableShootersSearch.toLowerCase()))
                        .map(p => (
                          <div
                            key={p.id}
                            onClick={() => {
                              const currentArr = laneAssignments[assigningLane] || [];
                              if (currentArr.length < 2) {
                                setLaneAssignments({
                                  ...laneAssignments,
                                  [assigningLane]: [...currentArr, p]
                                });
                              }
                              setAssigningLane(null);
                            }}
                            className="p-2.5 bg-alternate hover:bg-indigo-600/25 border border-divider-custom rounded-lg flex justify-between items-center text-xs cursor-pointer transition"
                          >
                            <span className="text-text-primary font-bold">{p.name}</span>
                            <span className="text-text-disabled text-[11px]">ID: {p.id}</span>
                          </div>
                        ))}
                      {unitPersonnel.filter(p => p.status !== "Absent").filter(p => !Object.values(laneAssignments).some((arr) => arr && arr.some((s) => s.id === p.id))).length === 0 && (
                        <p className="text-center py-6 text-xs text-text-disabled">No available shooters matching.</p>
                      )}
                    </div>
                  </div>

                  <div className="flex justify-end pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setAssigningLane(null);
                        setAvailableShootersSearch("");
                      }}
                      className="px-4 py-1.5 border border-border-custom hover:bg-surface-secondary rounded text-xs text-text-disabled hover:text-text-primary transition"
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

    </>
  );
}
