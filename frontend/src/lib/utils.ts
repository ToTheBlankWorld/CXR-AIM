import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/**
 * Canonical class-name helper for the TARIS UI layer:
 * `clsx` for conditional composition + `tailwind-merge` so later
 * utility classes override earlier ones (e.g. a `className` prop
 * overriding a component default) without CSS specificity fights.
 */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
