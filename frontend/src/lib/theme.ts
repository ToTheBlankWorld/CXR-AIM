/**
 * TARIS theme preference — single source of truth for LIGHT / DARK /
 * SYSTEM on the Web frontend. The resolved mode is expressed as the
 * `.light` class on <html>/<body> (absence = TARIS DARK); every route
 * boots through {@link applyThemeClass} so login/signup/dashboard always
 * agree, and OS changes are followed live while SYSTEM is selected.
 */
export type ThemePref = "dark" | "light" | "system";

const STORAGE_KEY = "taris-theme";
const LEGACY_STORAGE_KEY = "pilss-theme";
export const THEME_CHANGE_EVENT = "taris-theme-change";
export const LEGACY_THEME_CHANGE_EVENT = "pilss-theme-change";

export function readThemePref(): ThemePref {
  if (typeof window === "undefined" || typeof localStorage === "undefined") {
    return "system";
  }
  const saved = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_STORAGE_KEY);
  return saved === "dark" || saved === "light" || saved === "system"
    ? saved
    : "system";
}

export function resolveIsLight(pref: ThemePref): boolean {
  if (pref === "light") return true;
  if (pref === "dark") return false;
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    return window.matchMedia("(prefers-color-scheme: light)").matches;
  }
  return false;
}

/**
 * Applies the resolved mode and returns an OS-listener cleanup (only
 * active while SYSTEM is selected — call it from a `useEffect`).
 */
export function applyThemeClass(pref: ThemePref): () => void {
  if (typeof document === "undefined" || typeof window === "undefined") {
    return () => undefined;
  }
  const mq =
    typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-color-scheme: light)")
      : null;
  const apply = (p: ThemePref = pref) => {
    const light = resolveIsLight(p);
    document.documentElement.classList.toggle("light", light);
    document.body.classList.toggle("light", light);
    window.dispatchEvent(new Event(THEME_CHANGE_EVENT));
    window.dispatchEvent(new Event(LEGACY_THEME_CHANGE_EVENT));
  };
  apply();
  if (pref === "system" && mq !== null) {
    const onChange = () => apply("system");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }
  return () => undefined;
}

export function persistThemePref(pref: ThemePref): void {
  if (typeof localStorage === "undefined") return;
  localStorage.setItem(STORAGE_KEY, pref);
}
