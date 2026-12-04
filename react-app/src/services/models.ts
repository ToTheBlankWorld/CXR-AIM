/**
 * Domain models + DTO shapes — exact JSON field names from the Kotlin DTOs.
 */

export type UserRoleRaw = 'shooter' | 'instructor' | 'technician' | 'developer';

export class UserRole {
  private constructor(public readonly raw: string) {}
  static readonly SHOOTER = new UserRole('shooter');
  static readonly INSTRUCTOR = new UserRole('instructor');
  static readonly TECHNICIAN = new UserRole('technician');
  static readonly DEVELOPER = new UserRole('developer');
  static readonly ALL = [UserRole.SHOOTER, UserRole.INSTRUCTOR, UserRole.TECHNICIAN, UserRole.DEVELOPER];
  static fromRaw(raw: string): UserRole | null {
    return UserRole.ALL.find((r) => r.raw === raw) ?? null;
  }
}

export enum Capability {
  VIEW_LIVE_SESSION = 'VIEW_LIVE_SESSION',
  VIEW_PROFILE = 'VIEW_PROFILE',
  VIEW_SETTINGS = 'VIEW_SETTINGS',
  VIEW_DEVICES = 'VIEW_DEVICES',
  VIEW_AUDIT = 'VIEW_AUDIT',
  VIEW_TECHNICIAN_TOOLS = 'VIEW_TECHNICIAN_TOOLS',
}

const BASE: Capability[] = [
  Capability.VIEW_LIVE_SESSION,
  Capability.VIEW_PROFILE,
  Capability.VIEW_SETTINGS,
];

/** capabilitiesFor — UX-only gate; the backend remains the boundary. */
export function capabilitiesFor(role: UserRole | null): Capability[] {
  if (!role) return [...BASE];
  switch (role.raw) {
    case 'technician':
      return [...BASE, Capability.VIEW_TECHNICIAN_TOOLS];
    case 'developer':
      return [...BASE, Capability.VIEW_DEVICES, Capability.VIEW_AUDIT];
    default:
      return [...BASE];
  }
}

export function hasCapability(role: UserRole | null, capability: Capability): boolean {
  return capabilitiesFor(role).includes(capability);
}

export interface AuthenticatedUser {
  id: string;
  username: string;
  role: UserRole | null;
  isActive: boolean;
}

export type LoginMode = 'MANUAL' | 'QR_PAIRED';

export type AuthState =
  | 'LOGGED_OUT'
  | 'AUTHENTICATING'
  | 'AUTHENTICATED'
  | 'SESSION_EXPIRED'
  | 'AUTH_ERROR'
  | 'DEVICE_REVOKED';

export type RestoreResult =
  | 'AUTHENTICATED'
  | 'NO_SESSION'
  | 'SESSION_EXPIRED'
  | 'WORKSTATION_UNREACHABLE'
  | 'DEVICE_REVOKED'
  | 'AUTH_ERROR';

export type ConnectionState =
  | 'DISCONNECTED'
  | 'CHECKING'
  | 'CONNECTING'
  | 'CONNECTED'
  | 'TIMEOUT'
  | 'UNREACHABLE'
  | 'INVALID_SERVER'
  | 'SERVER_ERROR'
  | 'RECONNECTING';

export interface ServerHealth {
  service: string;
  status: string;
  version?: string | null;
  protocol_version: number;
}

export interface SessionDto {
  id: string;
  name: string;
  status: string;
  description?: string | null;
  target_type?: string | null;
  bullet_caliber?: number | null;
  session_range?: string | null;
  drill_type?: string | null;
  bullets_per_drill?: number | null;
  unit_number?: string | number | null;
  session_date?: string | null;
  target_count?: number | null;
  created_at?: string | null;
  updated_at?: string | null;
}

/** GET /sessions/{id}/baseline — nullable when no baseline was captured. */
export interface SessionImageDto {
  id: string;
  session_id: string;
  image_type: string;
  file_path: string;
  metadata_json?: unknown;
  created_at?: string | null;
}

export interface ShotDto {
  id: string;
  session_id: string;
  shot_number: number;
  x_raw?: number | null;
  y_raw?: number | null;
  x_calibrated?: number | null;
  y_calibrated?: number | null;
  /** Rectified-image pixel coordinates (the workstation "Adjusted View"). */
  x_warped?: number | null;
  y_warped?: number | null;
  diameter_px?: number | null;
  diameter_mm?: number | null;
  score?: number | null;
  decimal_score?: number | null;
  distance_to_center_mm?: number | null;
  zone_name?: string | null;
  is_valid: boolean;
  lane?: number | null;
  shooter_id?: string | null;
  created_at?: string | null;
}

export interface StatisticsDto {
  total_shots: number;
  average_diameter_px?: number | null;
  largest_diameter_px?: number | null;
  smallest_diameter_px?: number | null;
  last_shot_time?: string | null;
  session_status?: string | null;
  camera_status?: string | null;
}

export interface BullseyeRing {
  value: number;
  outer_radius_mm: number;
  color?: string | null;
}

export interface Bullseye {
  id: string;
  center_x_mm: number;
  center_y_mm: number;
  rings: BullseyeRing[];
}

export interface ScoringRegion {
  id: string;
  name?: string | null;
  value: number;
  x_min_mm: number;
  y_min_mm: number;
  x_max_mm: number;
  y_max_mm: number;
}

export interface PolygonRegion {
  id: string;
  name?: string | null;
  value: number;
  polygon_mm: number[][];
}

export interface TargetDefinitionDto {
  name?: string | null;
  width_mm?: number | null;
  height_mm?: number | null;
  bullseyes: Bullseye[];
  scoring_regions: ScoringRegion[];
  polygon_regions: PolygonRegion[];
}

/**
 * Target config JSON on the workstation omits collections that are empty
 * (e.g. every shipped target file lacks `polygon_regions`, and
 * `figure_eleven.json` also lacks `bullseyes`). The REST endpoint returns the
 * file verbatim, so the DTO arrays can be absent at runtime even though the
 * Python model defaults them to empty lists. Normalize once at the repository
 * boundary so no renderer has to defend against missing arrays.
 */
export function normalizeTargetDefinition(raw: TargetDefinitionDto): TargetDefinitionDto {
  const list = <T,>(value: T[] | null | undefined): T[] => (Array.isArray(value) ? value : []);
  /**
   * Target files on the workstation serialize polygon points as "x y"
   * strings (e.g. "233.24 488.05"); some hand-authored files use [x, y].
   * Coerce both into the numeric pairs the renderer expects.
   */
  const points = (value: unknown): number[][] => {
    if (!Array.isArray(value)) return [];
    const out: number[][] = [];
    for (const point of value) {
      if (Array.isArray(point) && point.length >= 2) {
        const x = Number(point[0]);
        const y = Number(point[1]);
        if (Number.isFinite(x) && Number.isFinite(y)) out.push([x, y]);
      } else if (typeof point === 'string') {
        const parts = point.trim().split(/[\s,]+/).map(Number);
        if (parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
          out.push([parts[0], parts[1]]);
        }
      } else if (point && typeof point === 'object') {
        const p = point as { x?: unknown; y?: unknown };
        const x = Number(p.x);
        const y = Number(p.y);
        if (Number.isFinite(x) && Number.isFinite(y)) out.push([x, y]);
      }
    }
    return out;
  };
  return {
    ...raw,
    bullseyes: list(raw.bullseyes).map((bullseye) => ({
      ...bullseye,
      rings: list(bullseye?.rings),
    })),
    scoring_regions: list(raw.scoring_regions),
    polygon_regions: list(raw.polygon_regions).map((region) => ({
      ...region,
      polygon_mm: points(region.polygon_mm),
    })),
  };
}

export interface MobileDeviceDto {
  device_id: string;
  display_name?: string | null;
  platform: string;
  app_version?: string | null;
  status: string;
  paired_at?: string | null;
  last_seen_at?: string | null;
  last_ip?: string | null;
  last_username?: string | null;
  last_role?: string | null;
  revoked_at?: string | null;
  revoked_by?: string | null;
}

export interface DeviceRegistryResponse {
  devices: MobileDeviceDto[];
  total: number;
  limit: number;
  offset: number;
  stale_after_minutes: number;
  max_active_devices?: number | null;
}

export interface AuditLogDto {
  id: string;
  username?: string | null;
  action: string;
  detail?: string | null;
  ip_address?: string | null;
  created_at?: string | null;
}

export interface CameraPing {
  online: boolean;
  width?: number | null;
  height?: number | null;
}

export interface AiVerifierConfig {
  enabled: boolean;
}

export interface HeartbeatResponse {
  status: string;
  last_seen_at?: string | null;
  stale_after_minutes: number;
}

export interface SessionUiState {
  session: SessionDto | null;
  shots: ShotDto[];
  statistics: StatisticsDto | null;
  baselineFilePath: string | null;
  targetGeometry: TargetDefinitionDto | null;
  connectionState: RealtimeState;
  loading: boolean;
  lastSyncEpochMs: number | null;
  sessionClosed: boolean;
}

/** RealtimeState (same values as the Compose client). */
export type RealtimeState =
  | 'DISCONNECTED'
  | 'CONNECTING'
  | 'CONNECTED'
  | 'RECONNECTING'
  | 'AUTH_FAILED'
  | 'FORBIDDEN'
  | 'DEVICE_REVOKED'
  | 'SERVER_UNAVAILABLE'
  | 'CLOSED';

export const APP_VERSION = '1.0.0-stage12';
export const PLATFORM = 'android';
