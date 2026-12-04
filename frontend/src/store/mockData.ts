import { Shot } from "./useStore";

// Single development feature flag controlling mock data fallbacks (false = strictly live backend data)
export const ALLOW_DEV_MOCK_FALLBACK = false;

// Get a target number (1, 2, 3, 4, or 5) from a shooter's ID
export const getTargetNumber = (shooter: any | null | undefined): string => {
  if (!shooter) return "All";
  const sId = (shooter.shooter_id || shooter.id || "").toString();
  if (sId.endsWith("-01") || sId.endsWith("-A") || sId.endsWith("01") || sId.endsWith("A") || sId === "P001" || sId === "P006") return "1";
  if (sId.endsWith("-02") || sId.endsWith("-B") || sId.endsWith("02") || sId.endsWith("B") || sId === "P002" || sId === "P007") return "2";
  if (sId.endsWith("-03") || sId.endsWith("-C") || sId.endsWith("03") || sId.endsWith("C") || sId === "P003" || sId === "P008") return "3";
  if (sId.endsWith("-04") || sId.endsWith("-D") || sId.endsWith("04") || sId.endsWith("D") || sId === "P004" || sId === "P009") return "4";
  if (sId.endsWith("-05") || sId.endsWith("-E") || sId.endsWith("05") || sId.endsWith("E") || sId === "P005" || sId === "P010") return "5";
  
  const match = sId.match(/(\d+|[A-Z])$/i);
  if (match) {
    const val = match[1];
    if (val === "1" || val.toUpperCase() === "A") return "1";
    if (val === "2" || val.toUpperCase() === "B") return "2";
    if (val === "3" || val.toUpperCase() === "C") return "3";
    if (val === "4" || val.toUpperCase() === "D") return "4";
    if (val === "5" || val.toUpperCase() === "E") return "5";
    return val;
  }
  return "All";
};

// Generates 5 consistent shots for a shooter based on their ID and active session.
// Uses deterministic profiles so they are stable when ALLOW_DEV_MOCK_FALLBACK is true.
export const getDeterministicMockShots = (sessionId: string, shooterId: string): Shot[] => {
  if (!ALLOW_DEV_MOCK_FALLBACK) {
    return [];
  }
  const cleanId = shooterId.toString().trim().toUpperCase();
  // Simple deterministic hash function
  let hash = 0;
  for (let i = 0; i < cleanId.length; i++) {
    hash = (hash * 31 + cleanId.charCodeAt(i)) & 0xffff;
  }
  
  // Specific overrides for standard IDs so they map to specific skill levels predictably:
  let templateIdx = hash % 5;
  const upperId = cleanId.toUpperCase();
  if (upperId.endsWith("01") || upperId.endsWith("-A") || upperId.endsWith("P001") || upperId.includes("KUMAR") || upperId.endsWith("P006") || upperId.includes("PATIL")) {
    templateIdx = 0; // Expert
  } else if (upperId.endsWith("02") || upperId.endsWith("-B") || upperId.endsWith("P002") || upperId.includes("SINGH") || upperId.endsWith("P007") || upperId.includes("SHARMA")) {
    templateIdx = 1; // Marksman
  } else if (upperId.endsWith("03") || upperId.endsWith("-C") || upperId.endsWith("P003") || upperId.includes("ALI") || upperId.endsWith("P008") || upperId.includes("RAO")) {
    templateIdx = 2; // Novice
  } else if (upperId.endsWith("04") || upperId.endsWith("-D") || upperId.endsWith("P004") || upperId.includes("KHAN") || upperId.endsWith("P009") || upperId.includes("NAIR")) {
    templateIdx = 3; // Sharpshooter
  } else if (upperId.endsWith("05") || upperId.endsWith("-E") || upperId.endsWith("P005") || upperId.includes("DAS") || upperId.endsWith("P010") || upperId.includes("JOSHI")) {
    templateIdx = 4; // Amateur
  }

  // 5 distinct templates: Expert, Marksman, Novice, Sharpshooter, Amateur
  // Scores clamped to {0, 2, 3, 4, 5}
  const templates = [
    // Template 0: Expert (e.g. Kumar, Shooter A) -> Centered, tight spread, high score
    [
      { score: 5, decimal: 5.0, x: 2.1, y: -1.5, ring: 5, distRing: 0.5, err: 0.11, tOffset: 0 },
      { score: 5, decimal: 5.0, x: -3.5, y: 1.2, ring: 5, distRing: 0.9, err: 0.14, tOffset: 85 },
      { score: 4, decimal: 4.0, x: 7.2, y: -4.8, ring: 4, distRing: -1.2, err: 0.18, tOffset: 195 },
      { score: 5, decimal: 5.0, x: 0.8, y: -0.4, ring: 5, distRing: 0.3, err: 0.08, tOffset: 310 },
      { score: 4, decimal: 4.0, x: -9.5, y: 6.2, ring: 4, distRing: -1.8, err: 0.15, tOffset: 430 }
    ],
    // Template 1: Marksman (e.g. Singh, Shooter B) -> Moderately centered, medium spread
    [
      { score: 4, decimal: 4.0, x: -14.2, y: 11.5, ring: 4, distRing: 1.4, err: 0.25, tOffset: 15 },
      { score: 4, decimal: 4.0, x: 25.8, y: -20.4, ring: 4, distRing: -0.8, err: 0.28, tOffset: 110 },
      { score: 5, decimal: 5.0, x: 11.2, y: 10.5, ring: 5, distRing: 1.1, err: 0.22, tOffset: 240 },
      { score: 3, decimal: 3.0, x: -38.5, y: -30.1, ring: 3, distRing: -2.2, err: 0.35, tOffset: 375 },
      { score: 4, decimal: 4.0, x: -22.4, y: 22.2, ring: 4, distRing: 1.5, err: 0.29, tOffset: 510 }
    ],
    // Template 2: Novice (e.g. Ali, Shooter C) -> Wider spread, lower scores
    [
      { score: 4, decimal: 4.0, x: 28.5, y: -25.2, ring: 4, distRing: -0.9, err: 0.34, tOffset: 30 },
      { score: 3, decimal: 3.0, x: -62.4, y: 50.1, ring: 3, distRing: 2.1, err: 0.45, tOffset: 165 },
      { score: 4, decimal: 4.0, x: 24.1, y: -22.4, ring: 4, distRing: -1.1, err: 0.38, tOffset: 290 },
      { score: 2, decimal: 2.0, x: -95.5, y: -82.1, ring: 2, distRing: -3.5, err: 0.52, tOffset: 415 },
      { score: 3, decimal: 3.0, x: 42.2, y: 35.1, ring: 3, distRing: 1.4, err: 0.40, tOffset: 560 }
    ],
    // Template 3: Sharpshooter (e.g. Khan, Shooter D) -> High precision, consistent results
    [
      { score: 5, decimal: 5.0, x: 4.8, y: -3.2, ring: 5, distRing: 0.8, err: 0.12, tOffset: 40 },
      { score: 5, decimal: 5.0, x: -8.5, y: 5.1, ring: 5, distRing: -0.6, err: 0.16, tOffset: 130 },
      { score: 4, decimal: 4.0, x: 10.2, y: -6.4, ring: 4, distRing: -0.8, err: 0.15, tOffset: 220 },
      { score: 5, decimal: 5.0, x: -12.4, y: -8.1, ring: 5, distRing: -1.0, err: 0.17, tOffset: 340 },
      { score: 4, decimal: 4.0, x: 6.5, y: 7.2, ring: 4, distRing: -0.7, err: 0.14, tOffset: 460 }
    ],
    // Template 4: Amateur (e.g. Das, Shooter E) -> High scatter, inconsistent scoring
    [
      { score: 3, decimal: 3.0, x: -44.2, y: 32.5, ring: 3, distRing: 1.8, err: 0.38, tOffset: 20 },
      { score: 3, decimal: 3.0, x: 38.6, y: -35.2, ring: 3, distRing: -1.9, err: 0.36, tOffset: 145 },
      { score: 2, decimal: 2.0, x: -55.8, y: 48.4, ring: 2, distRing: 2.5, err: 0.41, tOffset: 275 },
      { score: 0, decimal: 0.0, x: 65.2, y: -52.1, ring: 0, distRing: -2.8, err: 0.44, tOffset: 400 },
      { score: 2, decimal: 2.0, x: -88.4, y: -74.2, ring: 2, distRing: -3.8, err: 0.49, tOffset: 520 }
    ]
  ];

  const selectedTemplate = templates[templateIdx];
  const startTime = new Date(Date.now() - 1000 * 60 * 15).getTime(); // 15 minutes ago

  return selectedTemplate.map((shotDef, idx) => {
    const rawX = 500 + shotDef.x * 2.5;
    const rawY = 400 + shotDef.y * 2.5;
    const dateStr = new Date(startTime + shotDef.tOffset * 1000).toISOString();

    return {
      id: `mock-${cleanId}-${idx + 1}`,
      session_id: sessionId,
      image_id: null,
      shot_number: idx + 1,
      x_raw: rawX,
      y_raw: rawY,
      x_calibrated: shotDef.x,
      y_calibrated: shotDef.y,
      x_warped: rawX,
      y_warped: rawY,
      diameter_px: 12.0,
      diameter_mm: 5.56,
      confidence: 0.95 - (shotDef.err / 10),
      is_valid: true,
      score: shotDef.score,
      decimal_score: shotDef.decimal,
      nearest_ring_value: shotDef.ring,
      distance_to_nearest_ring_mm: shotDef.distRing,
      bullseye_id: 1,
      distance_to_center_mm: Math.sqrt(shotDef.x * shotDef.x + shotDef.y * shotDef.y),
      boundary_status: "certain",
      localization_error_mm: shotDef.err,
      lane: parseInt(getTargetNumber(shooterId)) || 1,
      shooter_id: shooterId,
      created_at: dateStr
    };
  });
};

// Calculates grouping size (max spread between any two shots) in inches
export const calculateGroupSizeIn = (shotsList: Shot[]): number => {
  const valid = shotsList.filter(s => s.is_valid && s.x_calibrated !== null && s.y_calibrated !== null);
  if (valid.length < 2) return 0;
  let maxDist = 0;
  for (let i = 0; i < valid.length; i++) {
    for (let j = i + 1; j < valid.length; j++) {
      const dx = (valid[i].x_calibrated || 0) - (valid[j].x_calibrated || 0);
      const dy = (valid[i].y_calibrated || 0) - (valid[j].y_calibrated || 0);
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > maxDist) maxDist = dist;
    }
  }
  return maxDist / 25.4;
};

// Calculates grouping score based on group size (out of 50 points)
export const calculateGroupingScore = (groupSizeIn: number, validShotsCount: number): number => {
  if (validShotsCount < 2) return 0;
  if (groupSizeIn <= 2.0) return 50;
  if (groupSizeIn <= 4.0) return 40;
  if (groupSizeIn <= 6.0) return 30;
  if (groupSizeIn <= 8.0) return 20;
  if (groupSizeIn <= 10.0) return 10;
  return 0;
};
