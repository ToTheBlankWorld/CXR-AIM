/**
 * TARIS motion tokens (Stage 1) — single source for UI micro-motion.
 * Durations are seconds (Motion convention); easings are cubic-bezier
 * tuples. Keep values conservative: feedback, not spectacle.
 */
export const DURATION_ENTRANCE = 0.24;
export const EASE_OUT_EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];
export const SPRING_PRESS = { type: "spring", stiffness: 500, damping: 30 } as const;
