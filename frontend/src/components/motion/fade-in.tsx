"use client";

import * as React from "react";
import { motion, useReducedMotion } from "motion/react";

import { cn } from "@/lib/utils";
import { DURATION_ENTRANCE, EASE_OUT_EXPO } from "./tokens";

interface FadeInProps {
  children: React.ReactNode;
  className?: string;
  /** Extra delay in seconds before the entrance starts. */
  delay?: number;
  /** Vertical offset (px) travelled while fading in; 0 for a pure fade. */
  distance?: number;
}

/**
 * Subtle entrance animation for panels and boundaries.
 * With `prefers-reduced-motion: reduce` the content renders in its final
 * state immediately (no transition is played).
 */
export function FadeIn({ children, className, delay = 0, distance = 8 }: FadeInProps) {
  const reduceMotion = useReducedMotion();
  return (
    <motion.div
      className={cn(className)}
      initial={reduceMotion ? false : { opacity: 0, y: distance }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: DURATION_ENTRANCE, delay, ease: EASE_OUT_EXPO }}
    >
      {children}
    </motion.div>
  );
}
