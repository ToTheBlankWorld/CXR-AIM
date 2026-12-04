/**
 * Shared structural types for target definitions (Stage 3B extraction).
 *
 * Mirrors the shape served by GET /api/v1/targets and consumed by
 * TargetPreview (`src/components/dashboard/TargetPreview.tsx` declares the
 * same structure locally). Extracted verbatim from page.tsx so that
 * NewSessionWizard and ManageTargetsModal can share one description without
 * importing each other.
 */

export interface TargetRing {
  value: number;
  outer_radius_mm: number;
  color?: string;
}

export interface Bullseye {
  id: number;
  center_x_mm: number;
  center_y_mm: number;
  rings: TargetRing[];
  scoring_rule: string;
}

export interface ScoringRegion {
  id: number;
  name?: string | null;
  value: number;
  x_min_mm: number;
  y_min_mm: number;
  x_max_mm: number;
  y_max_mm: number;
}

export interface TargetDefinition {
  id: string;
  name: string;
  width_mm: number;
  height_mm: number;
  bullseyes: Bullseye[];
  scoring_regions?: ScoringRegion[];
  bullet_compatibility: string[];
  decimal_scoring_supported: boolean;
  preview_url?: string | null;
  thumbnail_url?: string | null;
}
