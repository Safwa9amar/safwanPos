import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * Staggered entrance for the direct children of a block (page sections, a row of stat tiles, a grid of cards).
 * Pure CSS (see `.stagger` in globals.css): 35ms steps capped at 8, 220ms each, filled `backwards` so the children are
 * visible without JS and nothing is left behind afterwards. Off with the Animations switch / reduced motion.
 *
 *   variant "fade-up" (default)  sections, rows
 *   variant "scale-in"           tiles, cards
 *
 * Children mounted later (a banner that appears after load) play once when they appear. For long lists use
 * `useEnterOnce` + `list-enter` instead so only the first rows animate, once.
 */
export const Stagger = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement> & { variant?: "fade-up" | "scale-in" }
>(({ className, variant = "fade-up", ...props }, ref) => (
  <div ref={ref} className={cn("stagger", variant === "scale-in" && "stagger-scale", className)} {...props} />
));
Stagger.displayName = "Stagger";
