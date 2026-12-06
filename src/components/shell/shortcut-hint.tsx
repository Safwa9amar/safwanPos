"use client";

import { useIsMac, useShortcuts } from "@/hooks/use-shortcuts";
import { comboLabels } from "@/lib/shortcuts/model";
import { cn } from "@/lib/utils";

/**
 * The keys of a shortcut, drawn as small key caps next to the button that does the same thing. Shows the
 * user's own keys (Settings > Keyboard shortcuts), nothing when the shortcut is switched off, and nothing on
 * phones and tablets (no keyboard). `tone="onPrimary"` for a coloured button.
 */
export function ShortcutHint({ id, tone = "default", className }: { id: string; tone?: "default" | "onPrimary"; className?: string }) {
  const { combos } = useShortcuts();
  const mac = useIsMac();
  const combo = combos[id];
  if (!combo) return null;
  return (
    <span className={cn("hidden shrink-0 items-center gap-0.5 lg:inline-flex", className)} dir="ltr" aria-hidden>
      {comboLabels(combo, mac).map((k, i) => (
        <kbd
          key={i}
          className={cn(
            "rounded-md border px-1.5 py-0.5 font-sans text-[10px] font-bold leading-none",
            tone === "onPrimary" ? "border-white/40 bg-white/15 text-white" : "border-border bg-muted text-muted-foreground"
          )}
        >
          {k}
        </kbd>
      ))}
    </span>
  );
}

/** The keys as plain text ("Ctrl+K"), for a `title` tooltip. Empty when the shortcut is off. */
export function useShortcutText(id: string): string {
  const { combos } = useShortcuts();
  const mac = useIsMac();
  return comboLabels(combos[id] ?? "", mac).join("+");
}
