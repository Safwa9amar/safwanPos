"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { SearchPaletteContext } from "@/components/search/search-palette-context";
import { SearchPaletteDialog } from "@/components/search/search-palette";
import { useAuth } from "@/context/auth-context";

/** Owns the open state and the global Cmd/Ctrl+K shortcut; renders the palette while open. */
export function SearchPaletteProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const signedIn = !!user;

  useEffect(() => {
    if (!signedIn) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [signedIn]);

  const api = useMemo(() => ({ open: () => setOpen(true) }), []);
  const close = useCallback(() => setOpen(false), []);

  return (
    <SearchPaletteContext.Provider value={api}>
      {children}
      {open && signedIn && <SearchPaletteDialog close={close} />}
    </SearchPaletteContext.Provider>
  );
}
