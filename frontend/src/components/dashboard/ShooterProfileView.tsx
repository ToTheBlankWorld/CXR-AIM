"use client";

import React, { useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { BACKEND_URL } from "@/config";

interface ShooterProfileViewProps {
  shooterId: string;
  onBack: () => void;
}

interface ShooterProfileData {
  profile: {
    shooter_id: string;
    name: string;
    rank: string;
    badge_number: string;
    unit_number: string;
    current_weapon: string;
    joined_date: string;
    status: string;
    avatar_url?: string;
  };
  stats: {
    overall_avg_score: number;
    sessions_conducted: number;
    sessions_present: number;
    sessions_absent: number;
    trend_delta: number;
    unit_rank: number;
    total_unit_shooters: number;
  };
  radar: {
    shooter_scores: number[];
    unit_avg_scores: number[];
    labels: string[];
  };
  trend: number[];
  metrics: {
    consistency_sigma: number;
    best_session_score: number;
    worst_session_score: number;
    best_session_date: string;
    worst_session_date: string;
  };
  session_log: Array<{
    id?: string;
    session_date: string;
    status: string;
    grouping_score: number | null;
    application_score: number | null;
    moving_score: number | null;
    snap_score: number | null;
    total_score: number | null;
  }>;
}

type ProfileLoadError = "not-found" | "unauthorized" | "offline" | "server";

/**
 * Honest failure copy (Stage 4-A). The previous demo-profile fallback map
 * silently replaced missing/failed real data with fabricated people and
 * scores; that map is gone — a failure is now shown as a failure.
 */
const loadErrorMessage = (error: ProfileLoadError, shooterId: string): string => {
  switch (error) {
    case "not-found":
      return `No shooter profile was found for "${shooterId}" — the backend has no record with that id.`;
    case "unauthorized":
      return "This session is not authorized to view the profile (the server rejected the request).";
    case "offline":
      return "The workstation could not be reached — profile data is unavailable.";
    case "server":
      return "The profile request failed on the server.";
  }
};

export const ShooterProfileView: React.FC<ShooterProfileViewProps> = ({
  shooterId,
  onBack
}) => {
  const [data, setData] = useState<ShooterProfileData | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<ProfileLoadError | null>(null);
  const [attempt, setAttempt] = useState<number>(0);
  const [statusFilter, setStatusFilter] = useState<"all" | "present" | "absent">("all");

  useEffect(() => {
    let cancelled = false;
    const fetchProfile = async () => {
      setLoading(true);
      setLoadError(null);
      const url = `${BACKEND_URL}/api/v1/shooters/${encodeURIComponent(shooterId)}/profile`;
      try {
        const res = await fetch(url, { credentials: "include" });
        if (cancelled) return;
        if (res.ok) {
          const profileData = await res.json();
          setData(profileData);
        } else {
          setData(null);
          setLoadError(
            res.status === 404
              ? "not-found"
              : res.status === 401 || res.status === 403
                ? "unauthorized"
                : "server"
          );
        }
      } catch {
        if (!cancelled) {
          setData(null);
          setLoadError("offline");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void fetchProfile();
    return () => {
      cancelled = true;
    };
  }, [shooterId, attempt]);

  if (loading) {
    return (
      <div className="w-full py-20 flex flex-col items-center justify-center font-mono text-xs text-text-muted animate-pulse">
        Loading shooter profile analytics...
      </div>
    );
  }

  if (!data) {
    const message = loadError
      ? loadErrorMessage(loadError, shooterId)
      : "No profile data is available for this shooter.";
    return (
      <div className="w-full py-20 flex flex-col items-center justify-center font-mono text-xs text-red-500 gap-3">
        <span className="max-w-md text-center leading-5">{message}</span>
        <div className="flex gap-2">
          <button
            onClick={() => setAttempt((n) => n + 1)}
            className="px-3 py-1.5 bg-surface border border-border-custom rounded text-text-primary font-mono text-xs hover:bg-surface-secondary transition"
          >
            Retry
          </button>
          <button onClick={onBack} className="px-3 py-1.5 bg-surface border border-border-custom rounded text-text-primary font-mono text-xs hover:bg-surface-secondary transition">
            Back to Roster
          </button>
        </div>
      </div>
    );
  }

  const { profile, stats, radar, trend, metrics, session_log } = data;

  const filteredLogs = session_log.filter(row => {
    if (statusFilter === "present") return row.status.toLowerCase() === "present";
    if (statusFilter === "absent") return row.status.toLowerCase() === "absent";
    return true;
  });

  // Calculate Radar SVG polygon points. Stage 4-A: no fabricated series —
  // the radar renders only the real drill breakdown the backend returned
  // (scores + matching labels); otherwise an honest empty state is shown.
  const cx = 130, cy = 120, maxR = 90;
  const labels = Array.isArray(radar?.labels) ? radar.labels : [];
  const shooterScores = Array.isArray(radar?.shooter_scores) ? radar.shooter_scores : [];
  const unitAvgScores = Array.isArray(radar?.unit_avg_scores) ? radar.unit_avg_scores : [];
  const hasRadar = shooterScores.length > 0 && labels.length === shooterScores.length;
  const hasUnitAvg = hasRadar && unitAvgScores.length === shooterScores.length;
  const angleFor = (i: number) => (Math.PI * 2 * i / labels.length) - Math.PI / 2;
  
  const getPoint = (val: number, i: number) => {
    const r = (val / 100) * maxR;
    const a = angleFor(i);
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  };

  const shooterPoly = shooterScores.map((v, i) => getPoint(v, i).map(n => n.toFixed(1)).join(",")).join(" ");
  const unitPoly = unitAvgScores.map((v, i) => getPoint(v, i).map(n => n.toFixed(1)).join(",")).join(" ");

  // Calculate Trend Line SVG path. Only real trend data is plotted; the
  // previous hardcoded series was removed (Stage 4-A).
  const w = 460, h = 230, padL = 32, padR = 12, padT = 14, padB = 26;
  const sessionScores = Array.isArray(trend) ? trend : [];
  const hasTrend = sessionScores.length >= 2;
  const n = sessionScores.length;
  const xFor = (i: number) => padL + (w - padL - padR) * (n > 1 ? i / (n - 1) : 0);
  const yFor = (v: number) => padT + (h - padT - padB) * (1 - v / 100);

  const mainTrendPath = sessionScores.map((v, i) => `${i === 0 ? "M" : "L"}${xFor(i).toFixed(1)},${yFor(v).toFixed(1)}`).join(" ");

  const rollingAvgArr = sessionScores.map((_, i) => {
    const start = Math.max(0, i - 4);
    const slice = sessionScores.slice(start, i + 1);
    return slice.reduce((a, b) => a + b, 0) / slice.length;
  });
  const rollingTrendPath = rollingAvgArr.map((v, i) => `${i === 0 ? "M" : "L"}${xFor(i).toFixed(1)},${yFor(v).toFixed(1)}`).join(" ");

  return (
    <div className="sp-scope">
      <style>{`
        .sp-scope {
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
        .sp-wrap {
          max-width: 980px;
          width: 100%;
          margin: 0 auto;
        }
        .sp-back-btn {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          font-size: 11px;
          font-weight: 600;
          text-transform: uppercase;
          letter-spacing: 0.5px;
          color: var(--text-muted);
          background: var(--surface);
          border: 1px solid var(--border);
          padding: 6px 14px;
          border-radius: 4px;
          margin-bottom: 16px;
          cursor: pointer;
          transition: all 0.2s ease;
        }
        .sp-back-btn:hover {
          color: var(--text);
          border-color: var(--blue-bright);
        }
        .sp-header {
          display: flex;
          align-items: center;
          gap: 20px;
          background: var(--surface);
          border: 1px solid var(--border);
          border-radius: 6px;
          padding: 20px 24px;
          margin-bottom: 14px;
          position: relative;
          overflow: hidden;
          box-shadow: 0 1px 3px rgba(0,0,0,0.03);
        }
        .sp-header::before {
          content: "";
          position: absolute; left: 0; top: 0; bottom: 0;
          width: 4px;
          background: var(--blue-bright);
        }
        .sp-avatar {
          width: 64px; height: 64px;
          border-radius: 4px;
          background: var(--surface-2);
          border: 1px solid var(--border);
          display: flex; align-items: center; justify-content: center;
          font-family: var(--font-sans);
          font-size: 22px;
          color: var(--text-muted);
          flex-shrink: 0;
          overflow: hidden;
        }
        .sp-avatar img {
          width: 100%; height: 100%;
          object-fit: cover;
          display: block;
        }
        .sp-id-block { flex: 1; min-width: 0; }
        .sp-name-row {
          display: flex;
          align-items: baseline;
          gap: 12px;
          flex-wrap: wrap;
        }
        .sp-name {
          font-family: var(--font-sans);
          font-weight: 600;
          font-size: 24px;
          letter-spacing: 0.3px;
          text-transform: uppercase;
          line-height: 1.1;
        }
        .sp-badge-num {
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          font-size: 13px;
          color: var(--text-muted);
          letter-spacing: 0.5px;
        }
        .sp-status-pill {
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          font-size: 11px;
          text-transform: uppercase;
          letter-spacing: 0.8px;
          color: var(--green);
          border: 1px solid var(--green);
          border-radius: 20px;
          padding: 2px 9px;
          margin-left: auto;
          white-space: nowrap;
        }
        .sp-meta-row {
          display: flex;
          gap: 22px;
          margin-top: 10px;
          flex-wrap: wrap;
        }
        .sp-meta-item {
          font-size: 12.5px;
          color: var(--text-muted);
        }
        .sp-meta-item b {
          color: var(--text);
          font-weight: 500;
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          letter-spacing: 0.3px;
        }
        .sp-meta-label {
          text-transform: uppercase;
          font-size: 10.5px;
          letter-spacing: 0.8px;
          color: var(--text-muted);
          display: block;
          margin-bottom: 2px;
        }
        .sp-stat-row {
          display: grid;
          grid-template-columns: repeat(4, 1fr);
          gap: 14px;
          margin-bottom: 14px;
        }
        .sp-stat-tile {
          background: var(--surface);
          border: 1px solid var(--border);
          border-radius: 6px;
          padding: 16px 18px;
          box-shadow: 0 1px 3px rgba(0,0,0,0.02);
          transition: transform 0.2s ease, box-shadow 0.2s ease;
        }
        .sp-stat-tile:hover {
          box-shadow: 0 4px 12px rgba(0,0,0,0.04);
        }
        .sp-stat-label {
          font-size: 10.5px;
          text-transform: uppercase;
          letter-spacing: 1px;
          color: var(--text-muted);
          margin-bottom: 8px;
          font-weight: 500;
        }
        .sp-stat-value {
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          font-size: 26px;
          font-weight: 600;
          line-height: 1.1;
        }
        .sp-stat-sub {
          font-size: 11.5px;
          color: var(--text-muted);
          margin-top: 6px;
          line-height: 1.3;
        }
        .sp-up { color: var(--green); }
        .sp-down { color: var(--red); }
        .sp-grid-2 {
          display: grid;
          grid-template-columns: 1fr 1.15fr;
          gap: 14px;
          margin-bottom: 14px;
        }
        .sp-panel {
          background: var(--surface);
          border: 1px solid var(--border);
          border-radius: 6px;
          padding: 20px;
          box-shadow: 0 1px 3px rgba(0,0,0,0.02);
        }
        .sp-panel-title {
          font-family: var(--font-sans);
          font-size: 13px;
          text-transform: uppercase;
          letter-spacing: 1px;
          color: var(--text-muted);
          margin-bottom: 14px;
        }
        .sp-chart-container {
          width: 100%;
          overflow: hidden;
        }
        .sp-chart-empty {
          display: flex;
          align-items: center;
          justify-content: center;
          min-height: 230px;
          border: 1px dashed var(--border);
          border-radius: 4px;
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          font-size: 11px;
          text-transform: uppercase;
          letter-spacing: 0.5px;
          color: var(--text-disabled);
          text-align: center;
          padding: 16px;
        }
        .sp-legend {
          display: flex;
          gap: 16px;
          font-size: 11px;
          color: var(--text-muted);
          margin-top: 10px;
          justify-content: center;
          flex-wrap: wrap;
        }
        .sp-legend span { display: inline-flex; align-items: center; gap: 6px; }
        .sp-dot { width: 8px; height: 8px; border-radius: 50%; display: inline-block; }
        .sp-stat-row-3 {
          display: grid;
          grid-template-columns: repeat(2, 1fr);
          gap: 14px;
          margin-bottom: 14px;
        }
        .sp-footer-note {
          font-size: 11.5px;
          color: var(--text-muted);
          text-align: center;
          margin-top: 20px;
          margin-bottom: 12px;
          letter-spacing: 0.3px;
          line-height: 1.5;
        }
        .sp-session-log-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: 14px;
          flex-wrap: wrap;
          gap: 10px;
        }
        .sp-status-filter-wrapper {
          display: flex;
          align-items: center;
          gap: 8px;
        }
        .sp-status-filter {
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          font-size: 11.5px;
          padding: 6px 12px;
          border: 1px solid var(--border);
          border-radius: 4px;
          background: var(--surface-2);
          color: var(--text);
          cursor: pointer;
          outline: none;
        }
        .sp-session-log {
          max-height: 320px;
          overflow-y: auto;
          overflow-x: auto;
          border: 1px solid var(--border);
          border-radius: 4px;
        }
        .sp-session-table {
          width: 100%;
          min-width: 540px;
          border-collapse: collapse;
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          font-size: 12.5px;
        }
        .sp-session-table thead th {
          text-align: left;
          font-size: 10.5px;
          text-transform: uppercase;
          letter-spacing: 0.8px;
          color: var(--text-muted);
          font-weight: 500;
          padding: 8px 10px;
          border-bottom: 1px solid var(--border);
          position: sticky;
          top: 0;
          background: var(--surface);
          z-index: 2;
        }
        .sp-session-table tbody td {
          padding: 9px 10px;
          border-bottom: 1px solid var(--border);
          white-space: nowrap;
        }
        .sp-session-table tbody tr:last-child td { border-bottom: none; }
        .sp-session-table tbody tr.absent-row td { color: var(--text-muted); }
        .sp-status-chip {
          font-size: 11px;
          text-transform: uppercase;
          letter-spacing: 0.5px;
          padding: 2px 8px;
          border-radius: 12px;
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          display: inline-block;
        }
        .sp-status-chip.present { color: var(--green); border: 1px solid var(--green); background: rgba(30,142,82,0.08); }
        .sp-status-chip.absent { color: var(--red); border: 1px solid var(--red); background: rgba(214,69,63,0.08); }
        .sp-score-cell { font-weight: 700; }
        .sp-score-cell.dash { color: var(--text-muted); font-weight: 400; }

        @media (max-width: 860px) {
          .sp-stat-row { grid-template-columns: repeat(2, 1fr); }
          .sp-grid-2 { grid-template-columns: 1fr; }
        }
        @media (max-width: 580px) {
          .sp-scope { padding: 12px 10px; }
          .sp-header { padding: 16px 14px; gap: 14px; flex-wrap: wrap; }
          .sp-avatar { width: 52px; height: 52px; font-size: 18px; }
          .sp-name { font-size: 20px; }
          .sp-status-pill { margin-left: 0; }
          .sp-stat-row { grid-template-columns: repeat(2, 1fr); gap: 10px; }
          .sp-stat-row-3 { grid-template-columns: 1fr; gap: 10px; }
        }
      `}</style>

      <div className="sp-wrap">
        
        {/* Navigation Button */}
        <button onClick={onBack} className="sp-back-btn">
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Unit Roster</span>
        </button>

        {/* Identity header */}
        <div className="sp-header">
          <div className="sp-avatar">
            {profile.avatar_url ? (
              <img src={profile.avatar_url} alt={profile.name} />
            ) : (
              <span>{profile.name.charAt(0)}</span>
            )}
          </div>
          <div className="sp-id-block">
            <div className="sp-name-row">
              <div className="sp-name">{profile.name}</div>
              <div className="sp-badge-num">BADGE #{profile.badge_number}</div>
              <div className="sp-status-pill">{profile.status}</div>
            </div>
            <div className="sp-meta-row">
              <div className="sp-meta-item">
                <span className="sp-meta-label">Unit</span>
                <b style={{ color: "var(--blue-bright)" }}>{profile.unit_number}</b>
              </div>
              <div className="sp-meta-item">
                <span className="sp-meta-label">Weapon (current)</span>
                <b style={{ color: "var(--red)" }}>{profile.current_weapon}</b>
              </div>
              <div className="sp-meta-item">
                <span className="sp-meta-label">Member since</span>
                <b>{profile.joined_date}</b>
              </div>
            </div>
          </div>
        </div>

        {/* Headline stats */}
        <div className="sp-stat-row">
          <div className="sp-stat-tile">
            <div className="sp-stat-label">Overall Avg Score</div>
            <div className="sp-stat-value">{stats.overall_avg_score}</div>
            <div className="sp-stat-sub">across all drills</div>
          </div>
          
          <div className="sp-stat-tile">
            <div className="sp-stat-label">Sessions & Attendance</div>
            <div className="sp-stat-value" style={{ display: "flex", alignItems: "baseline", gap: "8px" }}>
              <span>{stats.sessions_conducted}</span>
              <span style={{ fontSize: "13px", fontWeight: 500, color: "var(--text-muted)", fontFamily: "var(--font-sans)", textTransform: "uppercase", letterSpacing: "0.5px" }}>Conducted</span>
            </div>
            <div className="sp-stat-sub" style={{ display: "flex", alignItems: "center", gap: "8px", marginTop: "6px" }}>
              <span style={{ color: "var(--green)", fontWeight: 600 }}><b style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" }}>{stats.sessions_present}</b> Present</span>
              <span style={{ color: "var(--text-muted)" }}>·</span>
              <span style={{ color: "var(--red)", fontWeight: 600 }}><b style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" }}>{stats.sessions_absent}</b> Absent</span>
            </div>
          </div>

          <div className="sp-stat-tile">
            <div className="sp-stat-label">Trend</div>
            {(() => {
              const deltaNum = typeof stats.trend_delta === "number" ? stats.trend_delta : parseFloat(String(stats.trend_delta)) || 0;
              const isNegative = deltaNum < 0;
              const absVal = Math.abs(deltaNum).toFixed(1);
              return (
                <div className={`sp-stat-value ${isNegative ? "sp-down" : "sp-up"}`}>
                  {isNegative ? "↓" : "↑"} {absVal}
                </div>
              );
            })()}
            <div className="sp-stat-sub">vs prior 5 sessions</div>
          </div>

          <div className="sp-stat-tile">
            <div className="sp-stat-label">Unit Rank</div>
            <div className="sp-stat-value">#{stats.unit_rank}<span style={{ fontSize: "16px", color: "var(--text-muted)" }}>/{stats.total_unit_shooters}</span></div>
            <div className="sp-stat-sub">Unit {profile.unit_number}</div>
          </div>
        </div>

        {/* Radar + line */}
        <div className="sp-grid-2">
          <div className="sp-panel">
            <div className="sp-panel-title">Drill Type Breakdown</div>
            {hasRadar ? (
              <>
                <div className="sp-chart-container">
                  <svg id="radar" viewBox="0 0 260 260" width="100%" height="230">
                    {[0.25, 0.5, 0.75, 1].map((f, i) => (
                      <circle key={i} cx={cx} cy={cy} r={maxR * f} fill="none" strokeWidth="1" style={{ stroke: "var(--border)" }} />
                    ))}
                    {labels.map((label, i) => {
                      const a = angleFor(i);
                      const x = cx + maxR * Math.cos(a);
                      const y = cy + maxR * Math.sin(a);
                      const lx = cx + (maxR + 22) * Math.cos(a);
                      const ly = cy + (maxR + 22) * Math.sin(a);
                      return (
                        <g key={i}>
                          <line x1={cx} y1={cy} x2={x} y2={y} strokeWidth="1" style={{ stroke: "var(--border)" }} />
                          <text x={lx} y={ly} textAnchor="middle" dominantBaseline="middle" fontSize="10" style={{ fill: "var(--text-disabled)" }} fontFamily="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace">
                            {label}
                          </text>
                        </g>
                      );
                    })}
                    <line x1={cx - 6} y1={cy} x2={cx + 6} y2={cy} strokeWidth="1" style={{ stroke: "var(--text-disabled)" }} />
                    <line x1={cx} y1={cy - 6} x2={cx} y2={cy + 6} strokeWidth="1" style={{ stroke: "var(--text-disabled)" }} />
                    
                    {hasUnitAvg ? (
                      <polygon points={unitPoly} fill="none" stroke="#D9791F" strokeWidth="1.4" strokeDasharray="4,3" />
                    ) : null}
                    <polygon points={shooterPoly} fill="rgba(46,95,217,0.20)" stroke="#2E5FD9" strokeWidth="2" />
                  </svg>
                </div>
                <div className="sp-legend">
                  <span><span className="sp-dot" style={{ background: "var(--blue-bright)" }} />Shooter avg</span>
                  {hasUnitAvg ? (
                    <span><span className="sp-dot" style={{ background: "var(--orange)" }} />Unit avg</span>
                  ) : null}
                </div>
              </>
            ) : (
              <div className="sp-chart-empty" role="status">
                No drill-breakdown data is available for this shooter.
              </div>
            )}
          </div>

          <div className="sp-panel">
            <div className="sp-panel-title">Performance Over Time</div>
            {hasTrend ? (
              <>
                <div className="sp-chart-container">
                  <svg id="trend" viewBox="0 0 460 230" width="100%" height="230">
                    {[0, 25, 50, 75, 100].map(v => (
                      <g key={v}>
                        <line x1={padL} y1={yFor(v)} x2={w - padR} y2={yFor(v)} strokeWidth="1" style={{ stroke: "var(--border)" }} />
                        <text x={padL - 6} y={yFor(v) + 3} textAnchor="end" fontSize="9" style={{ fill: "var(--text-disabled)" }} fontFamily="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace">{v}</text>
                      </g>
                    ))}
                    <path d={mainTrendPath} fill="none" stroke="#2E5FD9" strokeWidth="2" />
                    <path d={rollingTrendPath} fill="none" stroke="#D9791F" strokeWidth="1.4" strokeDasharray="4,3" />
                    <text x={padL} y={h - 6} fontSize="9" style={{ fill: "var(--text-disabled)" }} fontFamily="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace">earliest</text>
                    <text x={w - padR} y={h - 6} textAnchor="end" fontSize="9" style={{ fill: "var(--text-disabled)" }} fontFamily="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace">latest</text>
                  </svg>
                </div>
                <div className="sp-legend">
                  <span><span className="sp-dot" style={{ background: "var(--blue-bright)" }} />Session score</span>
                  <span><span className="sp-dot" style={{ background: "var(--orange)" }} />5-session rolling avg</span>
                </div>
              </>
            ) : (
              <div className="sp-chart-empty" role="status">
                No session trend data is available yet.
              </div>
            )}
          </div>
        </div>

        {/* Consistency / attendance */}
        <div className="sp-stat-row-3">
          <div className="sp-stat-tile">
            <div className="sp-stat-label">Consistency (σ)</div>
            <div className="sp-stat-value">{metrics.consistency_sigma}</div>
            <div className="sp-stat-sub">low variance — steady shooter</div>
          </div>
          <div className="sp-stat-tile">
            <div className="sp-stat-label">Best / Worst Session</div>
            <div className="sp-stat-value" style={{ fontSize: "20px" }}>
              {metrics.best_session_score} <span style={{ color: "var(--text-muted)", fontSize: "13px" }}>/ {metrics.worst_session_score}</span>
            </div>
            <div className="sp-stat-sub">{metrics.best_session_date} &nbsp;·&nbsp; {metrics.worst_session_date}</div>
          </div>
        </div>

        {/* Session-by-session log */}
        <div className="sp-panel" style={{ marginBottom: "14px" }}>
          <div className="sp-session-log-header">
            <div className="sp-panel-title" style={{ marginBottom: 0 }}>Session-by-Session Log</div>
            <div className="sp-status-filter-wrapper">
              <label htmlFor="statusFilter" style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace", fontSize: "11px", textTransform: "uppercase", color: "var(--text-muted)", letterSpacing: "0.5px" }}>Filter Status:</label>
              <select
                id="statusFilter"
                className="sp-status-filter"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as "all" | "present" | "absent")}
              >
                <option value="all">ALL SESSIONS ({session_log.length})</option>
                <option value="present">PRESENT ONLY ({session_log.filter(r => r.status.toLowerCase() === "present").length})</option>
                <option value="absent">ABSENT ONLY ({session_log.filter(r => r.status.toLowerCase() === "absent").length})</option>
              </select>
            </div>
          </div>

          <div className="sp-session-log">
            <table className="sp-session-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Status</th>
                  <th>Grouping /25</th>
                  <th>Application /25</th>
                  <th>Moving /25</th>
                  <th>Snap /25</th>
                  <th>Total /100</th>
                </tr>
              </thead>
              <tbody>
                {filteredLogs.map((row, idx) => {
                  const isAbsent = row.status.toLowerCase() === "absent";
                  return (
                    <tr key={row.id || idx} className={isAbsent ? "absent-row" : ""}>
                      <td>{row.session_date}</td>
                      <td>
                        <span className={`sp-status-chip ${isAbsent ? "absent" : "present"}`}>
                          {row.status}
                        </span>
                      </td>
                      <td className={`sp-score-cell ${isAbsent ? "dash" : ""}`}>{isAbsent ? "—" : row.grouping_score}</td>
                      <td className={`sp-score-cell ${isAbsent ? "dash" : ""}`}>{isAbsent ? "—" : row.application_score}</td>
                      <td className={`sp-score-cell ${isAbsent ? "dash" : ""}`}>{isAbsent ? "—" : row.moving_score}</td>
                      <td className={`sp-score-cell ${isAbsent ? "dash" : ""}`}>{isAbsent ? "—" : row.snap_score}</td>
                      <td className={`sp-score-cell ${isAbsent ? "dash" : ""}`}>{isAbsent ? "—" : row.total_score}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className="sp-footer-note">
          Attendance: <b>{stats.sessions_conducted} Conducted</b> ({stats.sessions_present} Present / {stats.sessions_absent} Absent)
        </div>

      </div>
    </div>
  );
};
