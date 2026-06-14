import { create } from "zustand";

export interface Detection {
  id: string;
  area: number;
  circularity: number;
  solidity: number;
  aspect_ratio: number;
  raw_contour: number[][] | null;
}

export interface Shot {
  id: string;
  session_id: string;
  image_id: string | null;
  shot_number: number;
  x_raw: number;
  y_raw: number;
  x_calibrated: number | null;
  y_calibrated: number | null;
  diameter_px: number;
  diameter_mm: number | null;
  confidence: number;
  is_valid: boolean;
  detection_method?: string | null;
  // Scoring fields (populated after detection)
  score?: number | null;
  decimal_score?: number | null;
  nearest_ring_value?: number | null;
  distance_to_nearest_ring_mm?: number | null;
  bullseye_id?: number | null;
  distance_to_center_mm?: number | null;
  boundary_status?: string | null;
  localization_error_mm?: number | null;
  created_at: string;
  detection?: Detection | null;
}

export interface TargetSummary {
  id: string;
  name: string;
  width_mm: number;
  height_mm: number;
  bullet_compatibility: string[];
  decimal_scoring_supported: boolean;
  has_rings: boolean;
  has_zones: boolean;
  preview_url: string | null;
}

export interface ProjectedZones {
  warped_size_px: number;
  target_name: string | null;
  scoring_regions: { id: number; name: string | null; value: number; polygon: number[][] }[];
  bullseyes: { id: number; center_pixel: number[]; rings: { value: number; outer_radius_mm: number; polygon: number[][] }[] }[];
}

export interface Session {
  id: string;
  name: string;
  description: string | null;
  status: string;
  created_at: string;
  updated_at: string;
  target_type?: string | null;
  bullet_caliber?: number | null;
}

export interface Statistics {
  total_shots: number;
  average_diameter_px: number;
  largest_diameter_px: number;
  smallest_diameter_px: number;
  last_shot_time: string | null;
  session_status: string;
  camera_status: string;
}

interface PlatformState {
  activeSession: Session | null;
  wsStatus: "connected" | "disconnected" | "connecting";
  shots: Shot[];
  statistics: Statistics;
  selectedShotId: string | null;
  baselineUrl: string | null;
  currentFrameUrl: string | null;
  differenceUrl: string | null;
  activeModel: any | null;
  targets: TargetSummary[];
  projectedZones: ProjectedZones | null;
  showZones: boolean;

  setTargets: (targets: TargetSummary[]) => void;
  setProjectedZones: (zones: ProjectedZones | null) => void;
  setShowZones: (show: boolean) => void;
  setActiveSession: (session: Session | null) => void;
  setWsStatus: (status: "connected" | "disconnected" | "connecting") => void;
  setShots: (shots: Shot[]) => void;
  addShot: (shot: Shot) => void;
  setStatistics: (stats: Statistics) => void;
  setSelectedShotId: (id: string | null) => void;
  setBaselineUrl: (url: string | null) => void;
  setCurrentFrameUrl: (url: string | null) => void;
  setDifferenceUrl: (url: string | null) => void;
  setActiveModel: (model: any | null) => void;
  reset: () => void;
}

const initialStatistics: Statistics = {
  total_shots: 0,
  average_diameter_px: 0,
  largest_diameter_px: 0,
  smallest_diameter_px: 0,
  last_shot_time: null,
  session_status: "inactive",
  camera_status: "offline"
};

export const useStore = create<PlatformState>((set) => ({
  activeSession: null,
  wsStatus: "disconnected",
  shots: [],
  statistics: initialStatistics,
  selectedShotId: null,
  baselineUrl: null,
  currentFrameUrl: null,
  differenceUrl: null,
  activeModel: null,
  targets: [],
  projectedZones: null,
  showZones: true,

  setTargets: (targets) => set({ targets }),
  setProjectedZones: (projectedZones) => set({ projectedZones }),
  setShowZones: (showZones) => set({ showZones }),
  setActiveSession: (session) => set({ activeSession: session }),
  setWsStatus: (status) => set({ wsStatus: status }),
  setShots: (shots) => set({ shots }),
  addShot: (shot) => set((state) => {
    // Avoid duplicate insertions
    if (state.shots.some((s) => s.id === shot.id)) return state;
    
    const newShots = [...state.shots, shot].sort((a, b) => a.shot_number - b.shot_number);
    
    // Update local statistics reactively before HTTP sync completes
    const validShots = newShots.filter((s) => s.is_valid);
    const total = validShots.length;
    const diameters = validShots.map((s) => s.diameter_px);
    const avg = total > 0 ? parseFloat((diameters.reduce((a, b) => a + b, 0) / total).toFixed(2)) : 0;
    const max = total > 0 ? parseFloat(Math.max(...diameters).toFixed(2)) : 0;
    const min = total > 0 ? parseFloat(Math.min(...diameters).toFixed(2)) : 0;

    return {
      shots: newShots,
      statistics: {
        ...state.statistics,
        total_shots: total,
        average_diameter_px: avg,
        largest_diameter_px: max,
        smallest_diameter_px: min,
        last_shot_time: shot.created_at
      }
    };
  }),
  setStatistics: (statistics) => set({ statistics }),
  setSelectedShotId: (selectedShotId) => set({ selectedShotId }),
  setBaselineUrl: (baselineUrl) => set({ baselineUrl }),
  setCurrentFrameUrl: (currentFrameUrl) => set({ currentFrameUrl }),
  setDifferenceUrl: (differenceUrl) => set({ differenceUrl }),
  setActiveModel: (activeModel) => set({ activeModel }),
  reset: () => set({
    activeSession: null,
    shots: [],
    statistics: initialStatistics,
    selectedShotId: null,
    baselineUrl: null,
    currentFrameUrl: null,
    differenceUrl: null,
    activeModel: null,
    projectedZones: null
  })
}));
