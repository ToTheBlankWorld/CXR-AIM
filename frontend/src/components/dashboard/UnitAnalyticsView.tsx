"use client";

import React, { useEffect, useState, useRef } from "react";
import { BACKEND_URL } from "@/config";
import { alertDialog } from "@/components/ui/confirm-dialog";
import { Plus, ChevronRight, Shield, Award, Users, Target, CalendarCheck, Trophy, Upload, Search, ChevronDown, Check } from "lucide-react";
import { ImportCsvModal } from "./ImportCsvModal";
import { createLatestOnlyGuard, type LatestOnlyGuard } from "@/lib/latestOnlyGuard";

interface ShooterCard {
  id: string;
  shooter_id: string;
  shooter_name?: string;
  name?: string;
  rank?: string;
  badge_number?: string;
  unit_number?: string;
  status?: string;
  current_weapon?: string;
  joined_date?: string;
  avatar_url?: string;
  overall_avg_score: number;
  sessions_conducted: number;
  sessions_present: number;
  sessions_absent: number;
}

interface UnitSummary {
  unit_number: string;
  personnel_count: number;
  active_count: number;
  unit_avg_score: number;
  attendance_rate: string;
  top_shooter_name: string;
  top_shooter_score: number;
  unit_trend_delta?: number;
}

interface UnitAnalyticsViewProps {
  onSelectShooter: (shooterId: string) => void;
  onOpenCreateSession: () => void;
}

/**
 * Stage 4-I — honest analytics helpers.
 *
 * Every displayed metric must trace back to a real API value. Values the
 * server did not report are rendered as "—"; nothing is fabricated.
 */
function toFiniteNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/** Parse a "<number>%" attendance string; unknown formats are not guessed. */
function toPercentValue(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const match = /^\s*(\d+(?:\.\d+)?)\s*%\s*$/.exec(value);
  return match ? Number(match[1]) : null;
}

/** Display name from real roster fields only; null when the row has none. */
function shooterDisplayName(shooter: ShooterCard): string | null {
  const name = shooter.shooter_name || shooter.name;
  if (name && String(name).trim() !== "") return String(name);
  const id = shooter.shooter_id || shooter.id;
  if (id && String(id).trim() !== "") return `Shooter ${id}`;
  return null;
}

/** Sum of reported values; null unless every value is present. */
function aggregateReported(values: (number | null)[]): number | null {
  if (values.length === 0 || values.some((v) => v === null)) return null;
  return (values as number[]).reduce((acc, v) => acc + v, 0);
}

/** Average of reported values; null unless every value is present. */
function averageReported(values: (number | null)[]): number | null {
  const total = aggregateReported(values);
  return total === null ? null : total / values.length;
}

/** Format a score for display; missing values render as an honest "—". */
function formatScore(value: number | null): string {
  return value === null ? "—" : value.toFixed(1);
}

/** Format a count for display; missing values render as an honest "—". */
function formatCount(value: number | null): string {
  return value === null ? "—" : String(value);
}

/** Result of a units request: parsed rows, or a failure that must surface as an error. */
type UnitsRequestResult = { ok: true; units: UnitSummary[] } | { ok: false };

/** Result of a personnel request: parsed rows, or a failure that must surface as an error. */
type PersonnelRequestResult = { ok: true; rows: ShooterCard[] } | { ok: false };

/** Fetch + validate unit summaries. Never fabricates or coerces a malformed payload into data. */
async function requestUnits(): Promise<UnitsRequestResult> {
  try {
    const res = await fetch(`${BACKEND_URL}/api/v1/units`, { credentials: "include" });
    if (!res.ok) return { ok: false };
    const data = await res.json();
    if (!Array.isArray(data)) return { ok: false };
    const validUnits = data.filter(
      (u: unknown): u is UnitSummary =>
        typeof u === "object" &&
        u !== null &&
        typeof (u as UnitSummary).unit_number === "string" &&
        (u as UnitSummary).unit_number.trim() !== ""
    );
    // A non-empty payload that cannot be interpreted is an error, not "no units".
    if (data.length > 0 && validUnits.length === 0) return { ok: false };
    return { ok: true, units: validUnits };
  } catch (err) {
    console.error("Failed to fetch units:", err);
    return { ok: false };
  }
}

/** Fetch + validate personnel rows for a unit (query endpoint first, path param fallback). */
async function requestPersonnel(unit: string): Promise<PersonnelRequestResult> {
  try {
    // Try query param endpoint first, fallback to path param
    let res = await fetch(`${BACKEND_URL}/api/v1/units/personnel?unit_number=${encodeURIComponent(unit)}`, { credentials: "include" });
    if (!res.ok) {
      res = await fetch(`${BACKEND_URL}/api/v1/units/${encodeURIComponent(unit)}/personnel`, { credentials: "include" });
    }
    if (!res.ok) return { ok: false };
    const data = await res.json();
    if (!Array.isArray(data)) return { ok: false };
    const validRows = data.filter(
      (p: unknown): p is ShooterCard => typeof p === "object" && p !== null
    );
    // A non-empty payload that cannot be interpreted is an error, not an empty roster.
    if (data.length > 0 && validRows.length === 0) return { ok: false };
    return { ok: true, rows: validRows };
  } catch (err) {
    console.error(`Failed to fetch personnel for ${unit}:`, err);
    return { ok: false };
  }
}

// NOTE: backend base URL comes from the canonical "@/config" BACKEND_URL
// (browser hostname + configured port), never from a local copy of the
// build-time env value — a stale baked-in LAN IP is exactly what used to
// produce "TypeError: Failed to fetch" after workstation IP changes.
export const UnitAnalyticsView: React.FC<UnitAnalyticsViewProps> = ({
  onSelectShooter,
  onOpenCreateSession
}) => {
  const [units, setUnits] = useState<UnitSummary[]>([]);
  const [selectedUnit, setSelectedUnit] = useState<string | null>(null);
  const [personnel, setPersonnel] = useState<ShooterCard[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [unitsLoading, setUnitsLoading] = useState<boolean>(true);
  const [unitsError, setUnitsError] = useState<boolean>(false);
  const [personnelError, setPersonnelError] = useState<boolean>(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState<boolean>(false);
  const [isDropdownOpen, setIsDropdownOpen] = useState<boolean>(false);
  const [unitSearchQuery, setUnitSearchQuery] = useState<string>("");
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Latest-only guard for the personnel roster: when the user switches
  // units (or retries) while a roster request is in flight, only the most
  // recently started request may apply its result — a slower older
  // response can never overwrite the newer unit's roster (Stage 4-M).
  // A single stable instance per mount; state (not a ref) so the guard
  // object can be used freely from render-scoped handlers and effects.
  const [personnelGuard] = useState<LatestOnlyGuard>(() => createLatestOnlyGuard());

  // Unit identities come only from the server response — no demo names.
  const allUnitNumbers = Array.from(new Set(units.map(u => u.unit_number)));

  const filteredUnits = allUnitNumbers.filter(uNum =>
    uNum.toLowerCase().includes(unitSearchQuery.toLowerCase())
  );

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    // Units load once on mount; the runner keeps its setState calls in the
    // async continuation so the effect itself never renders synchronously.
    const run = async () => {
      const result = await requestUnits();
      if (result.ok) {
        setUnits(result.units);
        setUnitsError(false);
      } else {
        setUnits([]);
        setUnitsError(true);
      }
      setUnitsLoading(false);
    };
    run();
  }, []);

  const retryUnits = async () => {
    setUnitsLoading(true);
    setUnitsError(false);
    const result = await requestUnits();
    if (result.ok) {
      setUnits(result.units);
      setUnitsError(false);
    } else {
      setUnits([]);
      setUnitsError(true);
    }
    setUnitsLoading(false);
  };

  const selectUnit = (unit: string) => {
    if (unit === selectedUnit) return;
    // Invalidate any in-flight roster request for the previous unit before
    // the new one starts (Stage 4-M).
    personnelGuard.begin();
    setLoading(true);
    setPersonnelError(false);
    setPersonnel([]);
    setSelectedUnit(unit);
  };

  const retryPersonnel = async () => {
    if (!selectedUnit) return;
    const guard = personnelGuard;
    const token = guard.begin();
    setLoading(true);
    setPersonnelError(false);
    const result = await requestPersonnel(selectedUnit);
    if (!guard.isCurrent(token)) return; // superseded by a newer request
    if (result.ok) {
      setPersonnel(result.rows);
      setPersonnelError(false);
    } else {
      setPersonnel([]);
      setPersonnelError(true);
    }
    setLoading(false);
  };

  useEffect(() => {
    if (!selectedUnit) return;
    const unit = selectedUnit;
    const guard = personnelGuard;
    const token = guard.begin();
    const run = async () => {
      const result = await requestPersonnel(unit);
      if (!guard.isCurrent(token)) return; // superseded by a newer unit/request
      if (result.ok) {
        setPersonnel(result.rows);
        setPersonnelError(false);
      } else {
        setPersonnel([]);
        setPersonnelError(true);
      }
      setLoading(false);
    };
    run();
  }, [selectedUnit, personnelGuard]);

  const backendUnitSummary = units.find(u => u.unit_number === selectedUnit);
  const personnelLoaded = !loading && !personnelError;

  const sortedPersonnel = [...personnel].sort((a, b) => {
    // Rows without a real score sort last; no fabricated sort key is used.
    const scoreA = toFiniteNumber(a.overall_avg_score) ?? Number.NEGATIVE_INFINITY;
    const scoreB = toFiniteNumber(b.overall_avg_score) ?? Number.NEGATIVE_INFINITY;
    return scoreB - scoreA;
  });

  const topShooter = sortedPersonnel[0];
  const topShooterName = (() => {
    const fromRoster = topShooter ? shooterDisplayName(topShooter) : null;
    if (fromRoster) return fromRoster;
    const fromSummary = backendUnitSummary?.top_shooter_name;
    if (typeof fromSummary === "string" && fromSummary.trim() !== "") return fromSummary.trim();
    return null;
  })();
  const topShooterScore = topShooter
    ? toFiniteNumber(topShooter.overall_avg_score) ?? toFiniteNumber(backendUnitSummary?.top_shooter_score)
    : toFiniteNumber(backendUnitSummary?.top_shooter_score);

  // A trend is shown only when the server reports one for this unit.
  const unitTrendDelta = toFiniteNumber(backendUnitSummary?.unit_trend_delta);

  // Counts come from the loaded roster when available, otherwise from the
  // server's unit summary; null means "not reported" and renders as "—".
  const personnelCount = personnelLoaded
    ? personnel.length
    : toFiniteNumber(backendUnitSummary?.personnel_count);
  const activeCount = personnelLoaded
    ? personnel.filter(p => (typeof p.status === "string" ? p.status : "").toLowerCase() !== "absent").length
    : toFiniteNumber(backendUnitSummary?.active_count);

  // Unit average: server summary first, otherwise computed from real roster
  // scores only (rows without a usable score are excluded from the average).
  const rosterScores = personnel
    .map(p => toFiniteNumber(p.overall_avg_score))
    .filter((n): n is number => n !== null);
  const rosterAvg = rosterScores.length > 0
    ? rosterScores.reduce((acc, n) => acc + n, 0) / rosterScores.length
    : null;
  const unitAvgScore = toFiniteNumber(backendUnitSummary?.unit_avg_score) ?? rosterAvg;

  const attendanceRate =
    typeof backendUnitSummary?.attendance_rate === "string" &&
    backendUnitSummary.attendance_rate.trim() !== ""
      ? backendUnitSummary.attendance_rate
      : null;

  // Range overview aggregates: shown only when every reported unit carries
  // the value, so a partial sum/average can never masquerade as complete.
  const overallPersonnelCount = aggregateReported(units.map(u => toFiniteNumber(u.personnel_count)));
  const overallAvgScore = averageReported(units.map(u => toFiniteNumber(u.unit_avg_score)));
  const overallAttendanceRate = averageReported(units.map(u => toPercentValue(u.attendance_rate)));

  return (
    <div className="uv-scope">
      <style>{`
        .uv-scope {
          --bg: var(--background);
          --surface: var(--surface);
          --surface-2: var(--surface-secondary);
          --border: var(--border);
          --text: var(--text);
          --text-muted: var(--text-secondary);
          --blue: var(--info);
          --blue-bright: var(--info);
          --orange: var(--warning);
          --red: var(--error);
          --green: var(--success);
          width: 100%;
          background: var(--bg);
          color: var(--text);
          font-family: var(--font-sans);
          padding: 24px 16px;
          min-height: 100vh;
        }
        .uv-wrap {
          max-width: 980px;
          width: 100%;
          margin: 0 auto;
        }
        .uv-header-strip {
          display: flex;
          align-items: center;
          justify-content: space-between;
          background: var(--surface);
          border: 1px solid var(--border);
          border-radius: 6px;
          padding: 16px 20px;
          margin-bottom: 14px;
          flex-wrap: wrap;
          gap: 12px;
          box-shadow: 0 1px 3px rgba(0,0,0,0.02);
        }
        .uv-unit-title {
          font-family: var(--font-sans);
          font-size: 22px;
          font-weight: 600;
          text-transform: uppercase;
          letter-spacing: 0.5px;
        }
        .uv-pill-btn {
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          font-size: 11.5px;
          font-weight: 600;
          padding: 6px 12px;
          border-radius: 4px;
          border: 1px solid var(--border);
          background: var(--surface-2);
          color: var(--text-muted);
          cursor: pointer;
          transition: all 0.2s ease;
        }
        .uv-pill-btn.active {
          background: var(--blue-bright);
          color: #FFFFFF;
          border-color: var(--blue-bright);
        }
        .uv-start-btn {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          font-family: var(--font-sans);
          font-size: 11.5px;
          font-weight: 600;
          padding: 7px 16px;
          border-radius: 4px;
          background: var(--green);
          color: #FFFFFF;
          border: none;
          cursor: pointer;
          box-shadow: 0 2px 4px color-mix(in srgb, var(--green) 20%, transparent);
          transition: background 0.2s ease;
        }
        .uv-start-btn:hover {
          filter: brightness(1.12);
        }
        .uv-stat-row {
          display: grid;
          grid-template-columns: repeat(4, 1fr);
          gap: 14px;
          margin-bottom: 16px;
        }
        .uv-stat-tile {
          background: var(--surface);
          border: 1px solid var(--border);
          border-radius: 6px;
          padding: 16px 18px;
          box-shadow: 0 1px 3px rgba(0,0,0,0.02);
        }
        .uv-stat-label {
          font-size: 10.5px;
          text-transform: uppercase;
          letter-spacing: 1px;
          color: var(--text-muted);
          margin-bottom: 8px;
          font-weight: 500;
        }
        .uv-stat-value {
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          font-size: 24px;
          font-weight: 600;
          line-height: 1.1;
        }
        .uv-stat-sub {
          font-size: 11.5px;
          color: var(--text-muted);
          margin-top: 6px;
        }
        .uv-roster-title {
          font-family: var(--font-sans);
          font-size: 14px;
          text-transform: uppercase;
          letter-spacing: 1px;
          color: var(--text-muted);
          margin-bottom: 12px;
        }
        .uv-cards-grid {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 14px;
        }
        .uv-card {
          background: var(--surface);
          border: 1px solid var(--border);
          border-radius: 8px;
          padding: 16px;
          cursor: pointer;
          position: relative;
          overflow: hidden;
          box-shadow: 0 1px 3px rgba(0,0,0,0.02);
          transition: transform 0.2s ease, box-shadow 0.2s ease, border-color 0.2s ease;
          display: flex;
          flex-direction: row;
          align-items: center;
          gap: 16px;
        }
        .uv-card:hover {
          transform: translateY(-2px);
          box-shadow: 0 4px 12px rgba(0,0,0,0.06);
          border-color: var(--blue-bright);
        }
        .uv-avatar-left {
          width: 72px;
          height: 72px;
          border-radius: 8px;
          background: var(--surface-2);
          border: 1px solid var(--border);
          display: flex;
          align-items: center;
          justify-content: center;
          font-family: var(--font-sans);
          font-size: 24px;
          font-weight: 700;
          color: var(--blue-bright);
          flex-shrink: 0;
          overflow: hidden;
          box-shadow: 0 2px 6px rgba(0,0,0,0.04);
        }
        .uv-avatar-left img { width: 100%; height: 100%; object-fit: cover; }
        .uv-card-name {
          font-family: var(--font-sans);
          font-size: 18px;
          font-weight: 600;
          text-transform: uppercase;
          line-height: 1.1;
        }
        .uv-card-badge {
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          font-size: 11.5px;
          color: var(--text-muted);
          margin-top: 2px;
        }
        .uv-status-pill {
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          font-size: 10.5px;
          text-transform: uppercase;
          letter-spacing: 0.5px;
          padding: 2px 7px;
          border-radius: 12px;
          margin-left: auto;
        }
        .uv-status-pill.active { color: var(--green); border: 1px solid var(--green); background: rgba(30,142,82,0.08); }
        .uv-status-pill.ready { color: var(--blue); border: 1px solid var(--blue); background: rgba(46,95,217,0.08); }
        .uv-status-pill.absent { color: var(--red); border: 1px solid var(--red); background: rgba(214,69,63,0.08); }
        .uv-card-meta {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 8px;
          font-size: 11.5px;
          color: var(--text-muted);
          border-top: 1px solid var(--border);
          padding-top: 10px;
        }
        .uv-card-meta b {
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          color: var(--text);
        }
        .uv-card-footer {
          display: flex;
          align-items: center;
          justify-content: space-between;
          margin-top: 12px;
          padding-top: 10px;
          border-top: 1px solid var(--border);
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          font-size: 11.5px;
        }
        @media (max-width: 860px) {
          .uv-stat-row { grid-template-columns: repeat(2, 1fr); }
          .uv-cards-grid { grid-template-columns: repeat(2, 1fr); }
        }
        @media (max-width: 580px) {
          .uv-scope { padding: 12px 10px; }
          .uv-stat-row { grid-template-columns: 1fr; gap: 10px; }
          .uv-cards-grid { grid-template-columns: 1fr; gap: 10px; }
        }
      `}</style>

      <div className="uv-wrap">
        
        {/* Header strip */}
        <div className="uv-header-strip">
          <div className="flex flex-col">
            <span style={{ fontSize: "10.5px", textTransform: "uppercase", letterSpacing: "1px", color: "var(--text-muted)" }}>
              Unit Analytics & Roster
            </span>
            <div className="uv-unit-title">
              {selectedUnit ? `Unit ${selectedUnit} Firing Roster` : "Select a Unit to View Roster"}
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Searchable Unit Dropdown Menu */}
            <div className="relative" ref={dropdownRef}>
              <button
                type="button"
                onClick={() => setIsDropdownOpen(!isDropdownOpen)}
                className={`uv-pill-btn flex items-center justify-between gap-2 border transition cursor-pointer min-w-[170px] ${
                  !selectedUnit ? "border-blue-bright ring-2 ring-blue-bright/20 animate-pulse" : "border-border hover:border-blue-bright"
                }`}
                style={{ background: isDropdownOpen ? "var(--surface)" : "var(--surface-2)" }}
              >
                <div className="flex items-center gap-1.5 truncate">
                  <Shield className="w-3.5 h-3.5 flex-shrink-0" style={{ color: "var(--blue-bright)" }} />
                  <span className="truncate">Unit: <strong>{selectedUnit ? selectedUnit : "Select Unit..."}</strong></span>
                </div>
                <ChevronDown className={`w-3.5 h-3.5 flex-shrink-0 transition-transform duration-200 ${isDropdownOpen ? "rotate-180" : ""}`} />
              </button>

              {isDropdownOpen && (
                <div
                  className="absolute right-0 mt-1 w-64 rounded-md shadow-lg z-50 p-2 border font-sans"
                  style={{ background: "var(--surface)", borderColor: "var(--border)" }}
                >
                  <div className="relative mb-2">
                    <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2" style={{ color: "var(--text-muted)" }} />
                    <input
                      type="text"
                      value={unitSearchQuery}
                      onChange={(e) => setUnitSearchQuery(e.target.value)}
                      placeholder="Search unit..."
                      autoFocus
                      className="w-full pl-8 pr-2.5 py-1.5 text-xs font-mono rounded outline-none border"
                      style={{ background: "var(--surface-2)", borderColor: "var(--border)", color: "var(--text)" }}
                    />
                  </div>

                  <div className="max-h-52 overflow-y-auto flex flex-col gap-1">
                    {filteredUnits.length > 0 ? (
                      filteredUnits.map((uNum) => {
                        const isSelected = selectedUnit === uNum;
                        return (
                          <button
                            key={uNum}
                            type="button"
                            onClick={() => {
                              selectUnit(uNum);
                              setIsDropdownOpen(false);
                              setUnitSearchQuery("");
                            }}
                            className="flex items-center justify-between px-2.5 py-1.5 rounded text-xs font-mono text-left transition cursor-pointer"
                            style={{
                              background: isSelected ? "var(--blue-bright)" : "transparent",
                              color: isSelected ? "#FFFFFF" : "var(--text)"
                            }}
                          >
                            <span>Unit {uNum}</span>
                            {isSelected && <Check className="w-3.5 h-3.5 text-white" />}
                          </button>
                        );
                      })
                    ) : (
                      <div className="py-2 text-center text-xs font-mono" style={{ color: "var(--text-muted)" }}>
                        No unit found
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              onClick={() => setIsImportModalOpen(true)}
              className="uv-pill-btn flex items-center gap-1.5 hover:bg-border/30 transition cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 text-blue" />
              <span>IMPORT CSV</span>
            </button>

            <button onClick={onOpenCreateSession} className="uv-start-btn">
              <Plus className="w-3.5 h-3.5" />
              <span>START SESSION</span>
            </button>
          </div>
        </div>

        {/* Dashboard Main Content Area */}
        {unitsLoading ? (
          <div role="status" style={{ textAlign: "center", padding: "40px", fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace", fontSize: "12px", color: "var(--text-muted)" }}>
            Loading unit summaries...
          </div>
        ) : unitsError ? (
          <div style={{ textAlign: "center", padding: "40px", fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace", fontSize: "12px" }}>
            <p role="status" style={{ color: "var(--text-muted)" }}>Could not load unit summaries from the server.</p>
            <button type="button" onClick={retryUnits} className="uv-pill-btn" style={{ marginTop: "12px" }}>
              RETRY
            </button>
          </div>
        ) : units.length === 0 ? (
          <div role="status" style={{ textAlign: "center", padding: "40px", fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace", fontSize: "12px", color: "var(--text-muted)" }}>
            No units reported by the server yet. Import a unit roster CSV to register one.
          </div>
        ) : !selectedUnit ? (
          /* Range Overview & Selection Command Center when no unit is selected */
          <div className="flex flex-col gap-6 py-2 animate-in fade-in duration-300">

            {/* Range KPI Tiles — real values only; "—" when the server reported none */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-4 border rounded-lg shadow-sm" style={{ background: "var(--surface)", borderColor: "var(--border)" }}>
                <div className="text-[11px] font-mono uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>Registered Units</div>
                <div className="text-2xl font-mono font-bold mt-1" style={{ color: "var(--text)" }}>{units.length}</div>
                <div className="text-[11px] font-mono mt-1" style={{ color: "var(--green)" }}>Ready for Assessment</div>
              </div>
              <div className="p-4 border rounded-lg shadow-sm" style={{ background: "var(--surface)", borderColor: "var(--border)" }}>
                <div className="text-[11px] font-mono uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>Total System Personnel</div>
                <div className="text-2xl font-mono font-bold mt-1" style={{ color: "var(--text)" }}>{formatCount(overallPersonnelCount)}</div>
                <div className="text-[11px] font-mono mt-1" style={{ color: overallPersonnelCount !== null ? "var(--blue-bright)" : "var(--text-muted)" }}>
                  {overallPersonnelCount !== null ? "Enrolled in Roster" : "No personnel data reported"}
                </div>
              </div>
              <div className="p-4 border rounded-lg shadow-sm" style={{ background: "var(--surface)", borderColor: "var(--border)" }}>
                <div className="text-[11px] font-mono uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>Range Qualification Avg</div>
                <div className="text-2xl font-mono font-bold mt-1" style={{ color: "var(--blue-bright)" }}>{overallAvgScore !== null ? formatScore(overallAvgScore) : "—"}</div>
                <div className="text-[11px] font-mono mt-1" style={{ color: overallAvgScore !== null ? "var(--green)" : "var(--text-muted)" }}>
                  {overallAvgScore !== null ? "Class A / B Standard" : "No score data reported"}
                </div>
              </div>
              <div className="p-4 border rounded-lg shadow-sm" style={{ background: "var(--surface)", borderColor: "var(--border)" }}>
                <div className="text-[11px] font-mono uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>Range Attendance Rate</div>
                <div className="text-2xl font-mono font-bold mt-1" style={{ color: "var(--text)" }}>
                  {overallAttendanceRate !== null ? `${overallAttendanceRate.toFixed(1)}%` : "—"}
                </div>
                <div className="text-[11px] font-mono mt-1" style={{ color: overallAttendanceRate !== null ? "var(--green)" : "var(--text-muted)" }}>
                  {overallAttendanceRate !== null ? "High Participation" : "No attendance data reported"}
                </div>
              </div>
            </div>

            {/* Tactical Unit Selection Grid */}
            <div className="flex flex-col gap-3 mt-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
                  SELECT A FIRING UNIT ({allUnitNumbers.length})
                </h3>
                <span className="text-[11px] font-mono" style={{ color: "var(--text-muted)" }}>Click any unit card to inspect</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {allUnitNumbers.map((uNum) => {
                  const unitMeta = units.find(u => u.unit_number === uNum);
                  const pCount = toFiniteNumber(unitMeta?.personnel_count);
                  const avgSc = toFiniteNumber(unitMeta?.unit_avg_score);

                  return (
                    <div
                      key={uNum}
                      onClick={() => selectUnit(uNum)}
                      className="p-5 border hover:border-blue-bright rounded-lg shadow-sm hover:shadow-md transition-all cursor-pointer flex flex-col justify-between gap-4 group"
                      style={{ background: "var(--surface)", borderColor: "var(--border)" }}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded flex items-center justify-center font-mono font-bold text-sm transition group-hover:scale-105" style={{ background: "rgba(46,95,217,0.1)", border: "1px solid rgba(46,95,217,0.2)", color: "var(--blue-bright)" }}>
                            {uNum.slice(0, 2).toUpperCase()}
                          </div>
                          <div className="flex flex-col">
                            <h4 className="font-bold text-sm" style={{ color: "var(--text)" }}>Unit {uNum}</h4>
                            <span className="text-[11px] font-mono" style={{ color: "var(--text-muted)" }}>
                              {pCount !== null ? `${pCount} Personnel Enrolled` : "Personnel count not reported"}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-3 border-t text-xs font-mono" style={{ borderColor: "var(--border)" }}>
                        <span style={{ color: "var(--text-muted)" }}>Avg Score: <b style={{ color: "var(--blue-bright)" }}>{avgSc !== null ? formatScore(avgSc) : "—"}</b></span>
                        <span className="font-bold group-hover:translate-x-1 transition-transform" style={{ color: "var(--blue-bright)" }}>
                          Select Unit →
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

          </div>
        ) : (
          /* Render Selected Unit Stat Tiles and Personnel Roster */
          <>
            {/* 4 Aggregate Stat Tiles — values from the API or an honest "—" */}
            <div className="uv-stat-row">
              <div className="uv-stat-tile">
                <div className="uv-stat-label">Total Personnel</div>
                <div className="uv-stat-value">{formatCount(personnelCount)}</div>
                <div className="uv-stat-sub" style={{ color: activeCount !== null ? "var(--green)" : "var(--text-muted)" }}>
                  {activeCount !== null ? `${activeCount} Active / Ready` : "Active count not reported"}
                </div>
              </div>

              <div className="uv-stat-tile">
                <div className="uv-stat-label">Unit Avg Score</div>
                <div className="uv-stat-value">
                  {unitAvgScore !== null ? (
                    <>{formatScore(unitAvgScore)} <span style={{ fontSize: "13px", color: "var(--text-muted)" }}>/100</span></>
                  ) : (
                    "—"
                  )}
                </div>
                {unitTrendDelta !== null ? (
                  <div className="uv-stat-sub" style={{ color: unitTrendDelta < 0 ? "var(--red)" : "var(--green)" }}>
                    {unitTrendDelta < 0 ? "↓" : "↑"} {Math.abs(unitTrendDelta).toFixed(1)} vs last month
                  </div>
                ) : (
                  <div className="uv-stat-sub">No trend data reported</div>
                )}
              </div>

              <div className="uv-stat-tile">
                <div className="uv-stat-label">Attendance Rate</div>
                <div className="uv-stat-value">{attendanceRate ?? "—"}</div>
                <div className="uv-stat-sub">{attendanceRate !== null ? "Across recorded drills" : "No attendance data reported"}</div>
              </div>

              <div className="uv-stat-tile">
                <div className="uv-stat-label">Top Marksman</div>
                <div className="uv-stat-value" style={{ fontSize: "18px" }}>{topShooterName ?? "—"}</div>
                <div className="uv-stat-sub" style={topShooterScore !== null ? { color: "var(--green)" } : { color: "var(--text-muted)" }}>
                  {topShooterScore !== null ? `${formatScore(topShooterScore)} avg score` : "No score data reported"}
                </div>
              </div>
            </div>

            {/* Personnel Roster Cards */}
            <div className="uv-roster-title">
              Unit {selectedUnit} Personnel Roster{personnelLoaded ? ` (${personnel.length} Members)` : ""}
            </div>

            {loading ? (
              <div role="status" style={{ textAlign: "center", padding: "40px", fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace", fontSize: "12px", color: "var(--text-muted)" }}>
                Loading personnel cards for Unit {selectedUnit}...
              </div>
            ) : personnelError ? (
              <div style={{ textAlign: "center", padding: "40px", fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace", fontSize: "12px" }}>
                <p role="status" style={{ color: "var(--text-muted)" }}>Could not load personnel for Unit {selectedUnit}.</p>
                <button
                  type="button"
                  onClick={retryPersonnel}
                  className="uv-pill-btn"
                  style={{ marginTop: "12px" }}
                >
                  RETRY
                </button>
              </div>
            ) : personnel.length === 0 ? (
              <div role="status" style={{ textAlign: "center", padding: "40px", fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace", fontSize: "12px", color: "var(--text-muted)" }}>
                No personnel are reported for Unit {selectedUnit} yet.
              </div>
            ) : (
              <div className="uv-cards-grid">
                {personnel.map((shooter, idx) => {
                  const displayName = shooterDisplayName(shooter) ?? "Unnamed shooter";
                  const badge = shooter.badge_number || shooter.shooter_id || shooter.id;
                  const badgeText = badge && String(badge).trim() !== "" ? `#${badge}` : null;
                  const statusLabel = typeof shooter.status === "string" && shooter.status.trim() !== "" ? shooter.status : null;
                  const statusStr = (statusLabel ?? "").toLowerCase();
                  const statusClass = statusStr === "active" ? "active" : statusStr === "absent" ? "absent" : "ready";
                  const avgScore = toFiniteNumber(shooter.overall_avg_score);
                  const metaLine = [
                    typeof shooter.rank === "string" && shooter.rank.trim() !== "" ? shooter.rank : null,
                    badgeText,
                  ].filter(Boolean).join(" • ");

                  const targetId = String(shooter.shooter_id || shooter.id || displayName);
                  return (
                    <div
                      key={`${shooter.id || shooter.shooter_id || "s"}_${idx}`}
                      onClick={() => onSelectShooter(targetId)}
                      className="uv-card"
                    >
                      {/* Left Side Prominent Profile Picture */}
                      <div className="uv-avatar-left">
                        {shooter.avatar_url ? (
                          <img src={shooter.avatar_url} alt={displayName} />
                        ) : (
                          <span>{displayName.charAt(0)}</span>
                        )}
                      </div>

                      {/* Right Side Content & Meta */}
                      <div className="flex-1 min-w-0 flex flex-col justify-between gap-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex flex-col truncate">
                            <div className="uv-card-name truncate">{displayName}</div>
                            {metaLine ? <div className="uv-card-badge">{metaLine}</div> : null}
                          </div>
                          {statusLabel ? <div className={`uv-status-pill ${statusClass}`}>{statusLabel}</div> : null}
                        </div>

                        <div className="uv-card-meta grid grid-cols-2 gap-2 my-0.5">
                          <div>
                            <span style={{ fontSize: "9.5px", textTransform: "uppercase", display: "block", color: "var(--text-muted)" }}>Weapon</span>
                            <b style={{ fontSize: "11.5px" }}>{shooter.current_weapon || "—"}</b>
                          </div>
                          <div>
                            <span style={{ fontSize: "9.5px", textTransform: "uppercase", display: "block", color: "var(--text-muted)" }}>Joined</span>
                            <b style={{ fontSize: "11.5px" }}>{shooter.joined_date || "—"}</b>
                          </div>
                        </div>

                        <div className="uv-card-footer flex items-center justify-between pt-1 border-t border-border/40" style={{ marginTop: "2px" }}>
                          <span className="text-xs">Avg Score: <b style={{ color: "var(--blue-bright)" }}>{avgScore !== null ? formatScore(avgScore) : "—"}</b></span>
                          <span className="text-xs" style={{ color: "var(--blue-bright)", fontWeight: 600 }}>Profile →</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        <ImportCsvModal
          isOpen={isImportModalOpen}
          onClose={() => setIsImportModalOpen(false)}
          onImportSuccess={(data) => {
            if (typeof window !== "undefined") {
              try { localStorage.setItem("taris_user_role", "instructor"); try { localStorage.setItem("pilss_user_role", "instructor"); } catch (e) {} } catch (e) {}
            }
            if (data.unit_number) {
              selectUnit(data.unit_number);
            }
            void alertDialog({
              title: "Session imported",
              description: data.message || "Session imported successfully!",
              tone: "success",
            });
          }}
        />

      </div>
    </div>
  );
};
