"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BACKEND_URL } from "@/config";
import { AuthUser } from "@/store/useStore";
import { RefreshCw, ShieldCheck, Users, Inbox, FileClock, KeyRound, Ban, CheckCircle2, Trash2, Plus, Smartphone, QrCode } from "lucide-react";
import PairDeviceModal from "@/components/dashboard/PairDeviceModal";
import RefreshButton from "@/components/dashboard/RefreshButton";
import type { LucideIcon } from "lucide-react";
import { confirmDialog, promptDialog } from "@/components/ui/confirm-dialog";
import { apiErrorMessage, validatePassword, validateRole, validateUsername } from "@/lib/apiError";

interface AccountRequest {
  id: string;
  username: string;
  full_name?: string | null;
  requested_role: string;
  status: string;
  requested_at: string;
  decided_by?: string | null;
  reason?: string | null;
}

interface AuditEntry {
  id: string;
  username?: string | null;
  action: string;
  detail?: string | null;
  ip_address?: string | null;
  created_at: string;
}

export type AdminTab = "users" | "requests" | "devices" | "audit";

type Tab = AdminTab;

// Stage 5: registered mobile devices (server-authoritative status;
// online/stale is DERIVED from last_seen_at vs stale_after_minutes —
// never stored, never a mutation of device status).
interface MobileDeviceRow {
  device_id: string;
  display_name?: string | null;
  platform: string;
  app_version?: string | null;
  status: string;
  paired_at?: string | null;
  last_seen_at?: string | null;
  last_ip?: string | null;
  revoked_at?: string | null;
  revoked_by?: string | null;
}

interface MobileDeviceList {
  devices: MobileDeviceRow[];
  total: number;
  limit: number;
  offset: number;
  stale_after_minutes: number;
  max_active_devices: number;
}

interface MobileDeviceDetail {
  device: MobileDeviceRow;
  active_session_users: string[];
}

function fmtDate(value: string) {
  try {
    const d = new Date(value.replace(" ", "T"));
    return d.toLocaleString();
  } catch {
    return value;
  }
}

export interface AdminPanelProps {
  /**
   * Optional controlled tab (Stage 4-A): the page can drive the active
   * tab from outside (role hotbar shortcuts). Uncontrolled when omitted —
   * the panel keeps its original internal behavior.
   */
  tab?: Tab;
  onTabChange?: (tab: Tab) => void;
}

export default function AdminPanel({ tab: controlledTab, onTabChange }: AdminPanelProps = {}) {
  const [internalTab, setInternalTab] = useState<Tab>("users");
  const tab = controlledTab !== undefined ? controlledTab : internalTab;
  const setTab = (next: Tab) => {
    if (controlledTab === undefined) setInternalTab(next);
    onTabChange?.(next);
  };
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [requests, setRequests] = useState<AccountRequest[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [createRole, setCreateRole] = useState("shooter");
  const [createUsername, setCreateUsername] = useState("");
  const [createPassword, setCreatePassword] = useState("");
  const [deviceList, setDeviceList] = useState<MobileDeviceList | null>(null);
  const [deviceDetail, setDeviceDetail] = useState<MobileDeviceDetail | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<MobileDeviceRow | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [pairingOpen, setPairingOpen] = useState(false);

  const flash = (msg: string, isError = false) => {
    if (isError) {
      setError(msg);
      setNotice("");
    } else {
      setNotice(msg);
      setError("");
    }
  };

  // Section loaders resolve to a value: `false` means the section could
  // not be refreshed (non-ok response or transport failure). Nothing is
  // fabricated and no stale section is silently presented as fresh
  // (Stage 4-M).
  const loadUsers = useCallback(async (): Promise<boolean> => {
    try {
      const res = await fetch(`${BACKEND_URL}/api/v1/admin/users`, { credentials: "include" });
      if (!res.ok) return false;
      setUsers(await res.json());
      return true;
    } catch {
      return false;
    }
  }, []);

  const loadRequests = useCallback(async (): Promise<boolean> => {
    try {
      const res = await fetch(`${BACKEND_URL}/api/v1/admin/account-requests?status=pending`, { credentials: "include" });
      if (!res.ok) return false;
      setRequests(await res.json());
      return true;
    } catch {
      return false;
    }
  }, []);

  const loadAudit = useCallback(async (): Promise<boolean> => {
    try {
      const res = await fetch(`${BACKEND_URL}/api/v1/admin/audit-logs?limit=100`, { credentials: "include" });
      if (!res.ok) return false;
      setAudit(await res.json());
      return true;
    } catch {
      return false;
    }
  }, []);

  const loadDevices = useCallback(async (): Promise<boolean> => {
    try {
      const res = await fetch(`${BACKEND_URL}/api/v1/mobile/devices?limit=500`, { credentials: "include" });
      if (!res.ok) return false;
      setDeviceList(await res.json());
      return true;
    } catch {
      return false;
    }
  }, []);

  // Per-tab refresh: re-runs exactly one section loader (a real refetch,
  // never a rerender). Guarded by ref so double clicks cannot pile up
  // requests; tab/filter/search state is untouched because loaders only
  // replace their own list.
  const [refreshing, setRefreshing] = useState<Tab | null>(null);
  const refreshingRef = useRef<Tab | null>(null);
  const refreshTab = useCallback(async (t: Tab, loader: () => Promise<boolean>) => {
    if (loading || refreshingRef.current !== null) return;
    refreshingRef.current = t;
    setRefreshing(t);
    try {
      const ok = await loader();
      if (!ok) flash("Refresh failed — the section could not be updated.", true);
    } catch {
      flash("Refresh failed.", true);
    } finally {
      refreshingRef.current = null;
      setRefreshing(null);
    }
  }, [loading]);

  // Server-reported active-device capacity (0 = unlimited). Derived from
  // the same authoritative `/mobile/devices` response the table renders.
  const deviceLimitReached = Boolean(
    deviceList &&
      deviceList.max_active_devices > 0 &&
      deviceList.devices.filter((d) => d.status === "active").length >= deviceList.max_active_devices
  );

  // Stable identity: PairDeviceModal's polling effect must not restart on
  // every AdminPanel render.
  const refreshDevicesAfterPairing = useCallback(() => {
    void loadDevices();
  }, [loadDevices]);

  const openDeviceDetail = useCallback(async (deviceId: string) => {
    try {
      const res = await fetch(`${BACKEND_URL}/api/v1/mobile/devices/${encodeURIComponent(deviceId)}`, {
        credentials: "include",
      });
      if (res.ok) {
        setDeviceDetail(await res.json());
      } else {
        setDeviceDetail(null);
      }
    } catch {
      setDeviceDetail(null);
    }
  }, []);

  const deviceConnection = useCallback(
    (d: MobileDeviceRow): "ONLINE" | "STALE" | "OFFLINE" | "REVOKED" => {
      if (d.status === "revoked") return "REVOKED";
      const staleMs = (deviceList?.stale_after_minutes ?? 2) * 60_000;
      if (!d.last_seen_at) return "OFFLINE";
      const seen = new Date(d.last_seen_at.replace(" ", "T")).getTime();
      if (Number.isNaN(seen)) return "OFFLINE";
      return Date.now() - seen <= staleMs ? "ONLINE" : "STALE";
    },
    [deviceList]
  );

  const request = async (path: string, method = "POST", body?: unknown) => {
    let res: Response;
    try {
      res = await fetch(`${BACKEND_URL}${path}`, {
        method,
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      // Network failure: no HTTP status exists (reported as status 0).
      return { res: null as unknown as Response, data: null, status: 0 };
    }
    let data: { detail?: unknown } | null = null;
    try {
      data = (await res.json()) as { detail?: unknown };
    } catch {
      // Empty body
    }
    return { res, data, status: res.status };
  };

  const errMsg = (status: number, data: { detail?: unknown } | null, fallback: string) =>
    apiErrorMessage(status, data, fallback);

  const deleteDeviceErrorMessage = (status: number, detail: string): string => {
    if (status === 401) return "Session expired — sign in again to delete this device.";
    if (status === 403) return "You do not have permission to delete devices.";
    if (status === 404) return "Device not found — it may already have been removed.";
    if (status === 409) return detail || "Device could not be deleted due to a conflict. Refresh and try again.";
    if (status === 429) return "Too many requests — wait a moment and try again.";
    if (status >= 500) return "TARIS workstation encountered an error. Try again.";
    return detail || "Delete failed";
  };

  const handleRevoke = useCallback(async () => {
    if (!revokeTarget) return;
    setRevoking(true);
    try {
      const { res, data, status } = await request(`/api/v1/mobile/devices/${encodeURIComponent(revokeTarget.device_id)}/revoke`, "POST");
      setRevoking(false);
      setRevokeTarget(null);
      if (res !== null && res.ok) {
        flash("DEVICE REVOKED — its sessions were terminated");
        setDeviceDetail(null);
        await loadDevices();
      } else {
        flash(deleteDeviceErrorMessage(status, errMsg(status, data, "")), true);
      }
    } catch {
      setRevoking(false);
      setRevokeTarget(null);
      flash("Could not reach the TARIS workstation.", true);
    }
  }, [revokeTarget, loadDevices]);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const results = await Promise.all([loadUsers(), loadRequests(), loadAudit(), loadDevices()]);
      if (results.some((ok) => !ok)) {
        flash("Some sections could not be refreshed.", true);
      }
    } catch {
      // Guarded: the section loaders already convert failures to `false`,
      // but a rejected loader must never leave the spinner stuck.
      flash("Refresh failed.", true);
    } finally {
      setLoading(false);
    }
  }, [loadUsers, loadRequests, loadAudit, loadDevices]);

  useEffect(() => {
    // Initial load goes through the same guarded refresh path, so an
    // unreachable workstation surfaces as an error (and the spinner ends)
    // instead of an unhandled rejection with four silent failures.
    const timer = setTimeout(() => {
      void refresh();
    }, 0);
    return () => clearTimeout(timer);
  }, [refresh]);

  // Create-form submit guard: double-clicks/double-submits while the
  // request is in flight are ignored (backend stays consistent).
  const [creating, setCreating] = useState(false);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creating) return;
    // Client-side validation mirrors the backend UserCreateRequest so
    // common mistakes surface instantly; the backend remains authoritative.
    const usernameError = validateUsername(createUsername);
    if (usernameError) {
      flash(usernameError, true);
      return;
    }
    const passwordError = validatePassword(createPassword);
    if (passwordError) {
      flash(passwordError, true);
      return;
    }
    const roleError = validateRole(createRole);
    if (roleError) {
      flash(roleError, true);
      return;
    }
    setCreating(true);
    try {
      const { res, data, status } = await request("/api/v1/admin/users/register", "POST", {
        username: createUsername.trim(),
        password: createPassword,
        role: createRole,
      });
      if (res !== null && res.ok) {
        const createdName = createUsername.trim();
        flash(`User '${createdName}' created.`);
        setCreateUsername("");
        setCreatePassword("");
        setShowCreate(false);
        await loadUsers();
      } else {
        // Input preserved on failure — only the message changes.
        flash(errMsg(status, data, "Create failed"), true);
      }
    } catch {
      flash("Could not reach the TARIS workstation.", true);
    } finally {
      setCreating(false);
    }
  };

  const handleActivate = async (id: string) => {
    const { res, data, status } = await request(`/api/v1/admin/users/${id}/activate`);
    if (res !== null && res.ok) flash("Activated");
    else flash(errMsg(status, data, "Activate failed"), true);
    await loadUsers();
  };

  const handleDeactivate = async (id: string) => {
    const { res, data, status } = await request(`/api/v1/admin/users/${id}/deactivate`);
    if (res === null || !res.ok) flash(errMsg(status, data, "Deactivate failed"), true);
    await loadUsers();
  };

  const handleRoleChange = async (id: string, role: string) => {
    if (validateRole(role)) {
      flash("Invalid role.", true);
      await loadUsers();
      return;
    }
    const { res, data, status } = await request(`/api/v1/admin/users/${id}`, "PATCH", { role });
    if (res === null || !res.ok) flash(errMsg(status, data, "Role update failed"), true);
    await loadUsers();
  };

  const handleDelete = async (id: string, username: string) => {
    const confirmed = await confirmDialog({
      title: "Delete user?",
      description: `Delete user “${username}”? This cannot be undone.`,
      confirmLabel: "Delete user",
      tone: "danger",
    });
    if (!confirmed) return;
    try {
      const { res, data, status } = await request(`/api/v1/admin/users/${id}`, "DELETE");
      if (res !== null && (res.ok || res.status === 204)) {
        flash(`User '${username}' deleted.`);
      } else {
        flash(errMsg(status, data, "Delete failed"), true);
      }
    } catch {
      flash("Could not reach the TARIS workstation.", true);
    }
    await loadUsers();
  };

  const handleResetPassword = async (id: string) => {
    const newPassword = await promptDialog({
      title: "Reset password",
      description: "Set a new password for this account. It must be at least 8 characters and mix letters with numbers.",
      label: "New password",
      inputType: "password",
      placeholder: "At least 8 characters",
      confirmLabel: "Update password",
      validate: (value) => validatePassword(value),
    });
    if (!newPassword) return;
    const passwordError = validatePassword(newPassword);
    if (passwordError) {
      flash(passwordError, true);
      return;
    }
    const { res, data, status } = await request(`/api/v1/admin/users/${id}/password`, "POST", { new_password: newPassword });
    if (res !== null && res.ok) flash("Password updated.");
    else flash(errMsg(status, data, "Password update failed"), true);
  };

  const handleApprove = async (req: AccountRequest) => {
    const password = await promptDialog({
      title: "Approve account",
      description: `Set an initial password for “${req.username}”. Leave it blank to create the account disabled.`,
      label: "Initial password",
      inputType: "password",
      placeholder: "At least 8 characters (optional)",
      confirmLabel: "Approve account",
      tone: "success",
      validate: (value) => (value.trim() ? validatePassword(value.trim()) : null),
    });
    if (password === null) return;
    if (password.trim()) {
      const passwordError = validatePassword(password.trim());
      if (passwordError) {
        flash(passwordError, true);
        return;
      }
    }
    // No body (not {}) for the disabled path — the backend treats an
    // omitted body as "create disabled".
    const body = password.trim() ? { new_password: password.trim() } : undefined;
    const { res, data, status } = await request(`/api/v1/admin/account-requests/${req.id}/approve`, "POST", body);
    if (res !== null && res.ok) {
      flash(`Account '${req.username}' approved.`);
      await loadRequests();
      await loadUsers();
    } else {
      flash(errMsg(status, data, "Approval failed"), true);
      await loadRequests();
    }
  };

  const handleReject = async (req: AccountRequest) => {
    const reason = (await promptDialog({
      title: "Reject account request",
      description: `Give a reason for rejecting “${req.username}”. The reason is stored in the audit log.`,
      label: "Reason",
      placeholder: "Not specified",
      confirmLabel: "Reject request",
      tone: "danger",
    })) || "Not specified";
    const { res, data, status } = await request(`/api/v1/admin/account-requests/${req.id}/reject`, "POST", { reason });
    if (res !== null && res.ok) flash(`Account '${req.username}' rejected.`);
    else flash(errMsg(status, data, "Reject failed"), true);
    await loadRequests();
  };

  const roleBadge = (role: string) => {
    const map: Record<string, string> = {
      developer: "bg-purple-500/15 text-purple-400 border-purple-500/30",
      instructor: "bg-indigo-500/15 text-indigo-400 border-indigo-500/30",
      technician: "bg-rose-500/15 text-rose-400 border-rose-500/30",
      shooter: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
    };
    return (
      <span className={`px-2 py-0.5 rounded border text-[11px] font-bold uppercase tracking-wider ${map[role] || "bg-white/10 text-white border-white/20"}`}>
        {role}
      </span>
    );
  };

  const tabs: { id: Tab; label: string; icon: LucideIcon; count?: number }[] = [
    { id: "users", label: "Users", icon: Users },
    { id: "requests", label: "Account Requests", icon: Inbox, count: requests.length },
    {
      id: "devices",
      label: "Mobile Devices",
      icon: Smartphone,
      count: deviceList?.devices.filter((d) => d.status === "active").length,
    },
    { id: "audit", label: "Audit Logs", icon: FileClock },
  ];

  return (
    <div className="grid grid-cols-1 gap-6 items-start">
      <div className="glass-panel border border-border-custom rounded-2xl p-5 md:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-purple-400" />
            <h2 className="text-sm md:text-base font-bold uppercase tracking-widest text-text-primary">
              Developer Administration
            </h2>
          </div>
          <div className="flex items-center gap-2">
            {(error || notice) && (
              <span className={`text-[11px] px-2 py-1 rounded border ${
                error ? "text-error-val border-error-val/30 bg-error-val/10" : "text-success-val border-success-val/30 bg-success-val/10"
              }`}>
                {error || notice}
              </span>
            )}
            <RefreshButton onRefresh={refresh} loading={loading} title="Refresh all sections" />
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 mb-5">
          {tabs.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-[11px] font-bold uppercase tracking-wider border transition cursor-pointer ${
                tab === t.id
                  ? "bg-purple-600 text-white border-purple-500 shadow"
                  : "bg-surface-secondary text-text-disabled hover:text-text-primary border-border-custom"
              }`}
            >
              <t.icon className="w-3.5 h-3.5" />
              {t.label}
              {!!t.count && (
                <span className="px-1.5 rounded-full bg-rose-600 text-white text-[11px]">{t.count}</span>
              )}
            </button>
          ))}
        </div>

        {tab === "users" && (
          <div className="space-y-3">
            <div className="flex justify-end gap-2">
              <RefreshButton
                onRefresh={() => void refreshTab("users", loadUsers)}
                loading={refreshing === "users" || loading}
                title="Refresh users"
              />
              <button
                onClick={() => setShowCreate(!showCreate)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-primary hover:bg-primary-hover text-white text-[11px] font-bold uppercase tracking-wider transition cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Create User
              </button>
            </div>

            {showCreate && (
              <form onSubmit={handleCreateUser} className="border border-border-custom rounded-lg p-3 space-y-3 bg-surface-secondary/60">
                <span className="text-[11px] uppercase tracking-wider text-text-secondary font-bold">Create User</span>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                  <input
                    placeholder="Username"
                    value={createUsername}
                    onChange={(e) => setCreateUsername(e.target.value)}
                    className="w-full bg-surface border border-border-custom rounded-md px-2.5 py-1.5 text-xs text-text-primary focus:outline-none focus:border-primary"
                    required
                  />
                  <input
                    placeholder="Initial password"
                    type="password"
                    value={createPassword}
                    onChange={(e) => setCreatePassword(e.target.value)}
                    className="w-full bg-surface border border-border-custom rounded-md px-2.5 py-1.5 text-xs text-text-primary focus:outline-none focus:border-primary"
                    required
                  />
                  <select
                    value={createRole}
                    onChange={(e) => setCreateRole(e.target.value)}
                    className="w-full bg-surface border border-border-custom rounded-md px-2.5 py-1.5 text-xs text-text-primary focus:outline-none focus:border-primary cursor-pointer"
                  >
                    <option value="shooter">Shooter</option>
                    <option value="instructor">Instructor</option>
                    <option value="technician">Technician</option>
                    <option value="developer">Developer</option>
                  </select>
                </div>
                <div className="flex gap-2">
                  <button type="submit" disabled={creating} className="px-3 py-1.5 rounded-md bg-primary text-white text-[11px] font-bold uppercase tracking-wider hover:bg-primary-hover transition cursor-pointer disabled:opacity-50 disabled:cursor-wait">
                    {creating ? "Creating…" : "Create"}
                  </button>
                  <button type="button" onClick={() => setShowCreate(false)} className="px-3 py-1.5 rounded-md bg-surface-secondary border border-border-custom text-[11px] font-bold uppercase tracking-wider text-text-disabled hover:text-text-primary transition cursor-pointer">
                    Cancel
                  </button>
                </div>
              </form>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-divider-custom text-[11px] uppercase tracking-wider text-text-disabled">
                    <th className="py-2 pr-3">Username</th>
                    <th className="py-2 pr-3">Role</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 pr-3">Last Active</th>
                    <th className="py-2 pr-3">Created</th>
                    <th className="py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u.id} className="border-b border-border-custom/50 hover:bg-surface-secondary/40 transition">
                      <td className="py-2.5 pr-3 font-bold text-text-primary">{u.username}</td>
                      <td className="py-2.5 pr-3">
                        <select
                          value={u.role}
                          onChange={(e) => handleRoleChange(u.id, e.target.value)}
                          className="bg-surface border border-border-custom rounded px-1.5 py-0.5 text-[11px] text-text-primary focus:outline-none cursor-pointer"
                        >
                          <option value="shooter">shooter</option>
                          <option value="instructor">instructor</option>
                          <option value="technician">technician</option>
                          <option value="developer">developer</option>
                        </select>
                      </td>
                      <td className="py-2.5 pr-3">
                        <span className={`px-2 py-0.5 rounded-full border text-[11px] font-bold uppercase ${
                          u.is_active ? "text-success-val border-success-val/30 bg-success-val/10" : "text-error-val border-error-val/30 bg-error-val/10"
                        }`}>
                          {u.is_active ? "Active" : "Disabled"}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 text-text-disabled">{u.last_active_at ? fmtDate(u.last_active_at) : "—"}</td>
                      <td className="py-2.5 pr-3 text-text-disabled">{fmtDate(u.created_at)}</td>
                      <td className="py-2.5">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            onClick={() => handleResetPassword(u.id)}
                            title="Reset Password"
                            className="p-1.5 rounded-md bg-surface-secondary hover:bg-hover-val border border-border-custom text-text-secondary hover:text-text-primary transition cursor-pointer"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                          </button>
                          {u.is_active ? (
                            <button
                              onClick={() => handleDeactivate(u.id)}
                              title="Deactivate"
                              className="p-1.5 rounded-md bg-surface-secondary hover:bg-hover-val border border-border-custom text-warning-val transition cursor-pointer"
                            >
                              <Ban className="w-3.5 h-3.5" />
                            </button>
                          ) : (
                            <button
                              onClick={() => handleActivate(u.id)}
                              title="Activate"
                              className="p-1.5 rounded-md bg-surface-secondary hover:bg-hover-val border border-border-custom text-success-val transition cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            onClick={() => handleDelete(u.id, u.username)}
                            title="Delete User"
                            className="p-1.5 rounded-md bg-surface-secondary hover:bg-hover-val border border-border-custom text-error-val transition cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {users.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-text-disabled text-xs">
                        No users found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === "requests" && (
          <div className="space-y-3">
            <div className="flex justify-end">
              <RefreshButton
                onRefresh={() => void refreshTab("requests", loadRequests)}
                loading={refreshing === "requests" || loading}
                title="Refresh account requests"
              />
            </div>
            {requests.length === 0 && (
              <p className="text-center py-8 text-text-disabled text-xs">No pending account requests.</p>
            )}
            {requests.map((r) => (
              <div key={r.id} className="border border-border-custom rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3 bg-surface-secondary/40">
                <div className="flex items-center gap-3">
                  <div>
                    <span className="font-bold text-text-primary text-sm">{r.username}</span>
                    {" — "}
                    {roleBadge(r.requested_role)}
                  </div>
                  <span className="text-[11px] text-text-disabled">
                    {r.full_name || "No full name"} · {fmtDate(r.requested_at)}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => handleApprove(r)}
                    className="px-3 py-1.5 rounded-md bg-success-val/90 hover:bg-success-val text-white text-[11px] font-bold uppercase tracking-wider transition cursor-pointer"
                  >
                    Approve
                  </button>
                  <button
                    onClick={() => handleReject(r)}
                    className="px-3 py-1.5 rounded-md bg-error-val/90 hover:bg-error-val text-white text-[11px] font-bold uppercase tracking-wider transition cursor-pointer"
                  >
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === "devices" && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] uppercase tracking-wider text-text-secondary">
                {deviceList
                  ? `${deviceList.devices.filter((d) => d.status === "active").length} ACTIVE / ${deviceList.total} TOTAL` +
                    (deviceList.max_active_devices > 0 ? ` · LIMIT ${deviceList.max_active_devices}` : " · NO LIMIT")
                  : "LOADING…"}
              </span>
              <div className="flex items-center gap-3">
                <span className="text-[11px] uppercase tracking-wider text-text-disabled">
                  ONLINE = seen ≤ {deviceList?.stale_after_minutes ?? 2} min
                </span>
                <RefreshButton
                  onRefresh={() => void refreshTab("devices", loadDevices)}
                  loading={refreshing === "devices" || loading}
                  title="Refresh mobile devices"
                />
                <button
                  type="button"
                  onClick={() => setPairingOpen(true)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-primary hover:bg-primary-hover text-white text-[11px] font-bold uppercase tracking-wider transition cursor-pointer"
                  aria-label="Pair a new mobile device by generating a QR code"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Device
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-divider-custom text-[11px] uppercase tracking-wider text-text-disabled">
                    <th className="py-2 pr-3">Device</th>
                    <th className="py-2 pr-3">Platform</th>
                    <th className="py-2 pr-3">Connection</th>
                    <th className="py-2 pr-3">Last Seen</th>
                    <th className="py-2 pr-3">Paired</th>
                    <th className="py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {(deviceList?.devices ?? []).map((d) => {
                    const conn = deviceConnection(d);
                    const connClass =
                      conn === "ONLINE"
                        ? "text-emerald-400 border-emerald-500/30 bg-emerald-500/10"
                        : conn === "REVOKED"
                          ? "text-rose-400 border-rose-500/30 bg-rose-500/10"
                          : conn === "STALE"
                            ? "text-amber-400 border-amber-500/30 bg-amber-500/10"
                            : "text-text-disabled border-border-custom bg-white/5";
                    return (
                      <tr key={d.device_id} className="border-b border-divider-custom/60">
                        <td className="py-2 pr-3 font-bold">
                          {d.display_name || `${d.device_id.slice(0, 8)}…`}
                        </td>
                        <td className="py-2 pr-3 uppercase text-text-secondary">
                          {d.platform}
                          {d.app_version ? ` · ${d.app_version}` : ""}
                        </td>
                        <td className="py-2 pr-3">
                          <span className={`px-2 py-0.5 rounded border text-[11px] font-bold tracking-wider ${connClass}`}>
                            {conn}
                          </span>
                        </td>
                        <td className="py-2 pr-3 text-text-secondary font-mono tabular-nums">
                          {d.last_seen_at ? fmtDate(d.last_seen_at) : "—"}
                        </td>
                        <td className="py-2 pr-3 text-text-secondary font-mono tabular-nums">
                          {d.paired_at ? fmtDate(d.paired_at) : "—"}
                        </td>
                        <td className="py-2 text-right">
                          <button
                            onClick={() => void openDeviceDetail(d.device_id)}
                            className="px-2 py-1 rounded border border-border-custom text-[11px] font-bold uppercase tracking-wider text-text-secondary hover:text-text-primary transition cursor-pointer"
                          >
                            View
                          </button>
                          {d.status === "active" && (
                            <button
                              onClick={() => setRevokeTarget(d)}
                              className="ml-1.5 px-2 py-1 rounded border border-rose-500/30 text-[11px] font-bold uppercase tracking-wider text-rose-400 hover:bg-rose-500/10 transition cursor-pointer"
                            >
                              Revoke
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {deviceList && deviceList.devices.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-4 text-center text-text-disabled text-[11px] uppercase tracking-wider">
                        No mobile devices paired yet
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {deviceDetail && (
              <div className="border border-border-custom rounded-lg p-3 space-y-2 bg-surface-secondary/60">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] uppercase tracking-wider font-bold text-text-secondary">
                    Device Detail
                  </span>
                  <button
                    onClick={() => setDeviceDetail(null)}
                    className="text-[11px] uppercase tracking-wider text-text-disabled hover:text-text-primary cursor-pointer"
                  >
                    Close
                  </button>
                </div>
                <dl className="grid grid-cols-2 md:grid-cols-3 gap-2 text-[11px] font-mono">
                  <div><dt className="text-text-disabled uppercase">Device ID</dt><dd className="break-all">{deviceDetail.device.device_id}</dd></div>
                  <div><dt className="text-text-disabled uppercase">Status</dt><dd>{deviceDetail.device.status}</dd></div>
                  <div><dt className="text-text-disabled uppercase">Platform</dt><dd>{deviceDetail.device.platform}</dd></div>
                  <div><dt className="text-text-disabled uppercase">App Version</dt><dd>{deviceDetail.device.app_version || "—"}</dd></div>
                  <div><dt className="text-text-disabled uppercase">Paired</dt><dd>{deviceDetail.device.paired_at ? fmtDate(deviceDetail.device.paired_at) : "—"}</dd></div>
                  <div><dt className="text-text-disabled uppercase">Last Seen</dt><dd>{deviceDetail.device.last_seen_at ? fmtDate(deviceDetail.device.last_seen_at) : "—"}</dd></div>
                  <div><dt className="text-text-disabled uppercase">Last IP</dt><dd>{deviceDetail.device.last_ip || "—"}</dd></div>
                  <div><dt className="text-text-disabled uppercase">Revoked</dt><dd>{deviceDetail.device.revoked_at ? `${fmtDate(deviceDetail.device.revoked_at)} by ${deviceDetail.device.revoked_by || "?"}` : "—"}</dd></div>
                  <div><dt className="text-text-disabled uppercase">Active Sessions</dt><dd>{deviceDetail.active_session_users.join(", ") || "none"}</dd></div>
                </dl>
              </div>
            )}

            {revokeTarget && (
              <div className="border border-rose-500/30 rounded-lg p-3 space-y-2 bg-rose-500/5">
                <span className="text-[11px] uppercase tracking-wider font-bold text-rose-400">
                  Revoke device {revokeTarget.display_name || revokeTarget.device_id.slice(0, 8)}?
                </span>
                <p className="text-[11px] text-text-secondary">
                  This will immediately terminate all active sessions for this
                  device. The device must pair again with a new QR code.
                </p>
                <div className="flex gap-2">
                  <button
                    onClick={() => void handleRevoke()}
                    disabled={revoking}
                    className="px-3 py-1.5 rounded-md bg-rose-600 text-white text-[11px] font-bold uppercase tracking-wider hover:bg-rose-500 transition disabled:opacity-50 cursor-pointer"
                  >
                    {revoking ? "Revoking…" : "Revoke"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setRevokeTarget(null)}
                    className="px-3 py-1.5 rounded-md bg-surface-secondary border border-border-custom text-[11px] font-bold uppercase tracking-wider text-text-disabled hover:text-text-primary transition cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {tab === "devices" && pairingOpen && (
          <PairDeviceModal
            open={pairingOpen}
            onClose={() => setPairingOpen(false)}
            onPaired={refreshDevicesAfterPairing}
            limitReached={deviceLimitReached}
          />
        )}

        {tab === "audit" && (
          <div className="space-y-3">
            <div className="flex justify-end">
              <RefreshButton
                onRefresh={() => void refreshTab("audit", loadAudit)}
                loading={refreshing === "audit" || loading}
                title="Refresh audit logs"
              />
            </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-divider-custom text-[11px] uppercase tracking-wider text-text-disabled">
                  <th className="py-2 pr-3">Time</th>
                  <th className="py-2 pr-3">Action</th>
                  <th className="py-2 pr-3">User</th>
                  <th className="py-2 pr-3">Detail</th>
                  <th className="py-2 text-right">IP</th>
                </tr>
              </thead>
              <tbody>
                {audit.map((a) => (
                  <tr key={a.id} className="border-b border-border-custom/50 hover:bg-surface-secondary/40 transition">
                    <td className="py-2 pr-3 whitespace-nowrap text-text-disabled font-mono tabular-nums">{fmtDate(a.created_at)}</td>
                    <td className="py-2 pr-3">
                      <span className="px-2 py-0.5 rounded border border-indigo-500/30 bg-indigo-500/10 text-indigo-400 text-[11px] font-bold uppercase">
                        {a.action}
                      </span>
                    </td>
                    <td className="py-2 pr-3 font-semibold text-text-primary">{a.username || "—"}</td>
                    <td className="py-2 pr-3 text-text-secondary">{a.detail || ""}</td>
                    <td className="py-2 text-right text-text-disabled font-mono">{a.ip_address || "—"}</td>
                  </tr>
                ))}
                {audit.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-text-disabled text-xs">
                      No audit entries yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          </div>
        )}
      </div>
    </div>
  );
}