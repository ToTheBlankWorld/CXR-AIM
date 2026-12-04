"use client";

import { motion, useReducedMotion, type HTMLMotionProps } from "motion/react";

import { cn } from "@/lib/utils";
import { SPRING_PRESS } from "./tokens";

/**
 * Pressable — nonessential tap feedback for action surfaces.
 *
 * Renders a real `<button>` with a spring press effect. Pair with
 * `buttonVariants()` to keep TARIS button styling, e.g.
 * `<Pressable className={buttonVariants({ size: "sm" })} onClick={fn}>`.
 * With `prefers-reduced-motion: reduce` the press animation is disabled
 * and the button behaves like a plain button.
 */
export function Pressable({ className, type = "button", ...props }: HTMLMotionProps<"button">) {
  const reduceMotion = useReducedMotion();
  return (
    <motion.button
      type={type}
      className={cn("cursor-pointer", className)}
      whileTap={reduceMotion ? undefined : { scale: 0.97 }}
      transition={SPRING_PRESS}
      {...props}
    />
  );
}
