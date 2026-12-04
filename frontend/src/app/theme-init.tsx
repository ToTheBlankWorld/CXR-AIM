"use client";

import { useEffect } from "react";
import { applyThemeClass, readThemePref } from "../lib/theme";

/**
 * Route-level theme boot: applies the stored (or OS-following SYSTEM)
 * TARIS mode before first paint on every route, so login/signup and the
 * dashboard always agree without each page reimplementing it.
 */
export default function ThemeInit() {
  useEffect(() => {
    return applyThemeClass(readThemePref());
  }, []);
  return null;
}
