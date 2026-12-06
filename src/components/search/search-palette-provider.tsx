"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { useShortcut } from "@/hooks/use-shortcuts";

import { SearchPaletteContext } from "@/components/search/search-palette-context";
import { SearchPaletteDialog } from "@/components/search/search-palette";
import { useAuth } from "@/context/auth-context";

/** Owns the open state and the global Cmd/Ctrl+K shortcut; renders the palette while open. */
export function SearchPaletteProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const signedIn = !!user;

  // Ctrl / ⌘ + K by default; the user can change it in Settings > Keyboard shortcuts.
  useShortcut("search", () => setOpen((v) => !v), signedIn);

  const api = useMemo(() => ({ open: () => setOpen(true) }), []);
  const close = useCallback(() => setOpen(false), []);

  return (
    <SearchPaletteContext.Provider value={api}>
      {children}
      {open && signedIn && <SearchPaletteDialog close={close} />}
    </SearchPaletteContext.Provider>
  );
}
