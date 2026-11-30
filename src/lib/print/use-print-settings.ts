"use client";

import { useCallback, useEffect, useState } from "react";
import {
  DEFAULT_PRINT_SETTINGS,
  PRINT_SETTINGS_EVENT,
  PRINT_SETTINGS_KEY,
  loadPrintSettings,
  savePrintSettings,
  type PrintSettings,
} from "./settings";

/**
 * The device's printer settings. Starts from the defaults (so server and client
 * render the same markup) and adopts the stored values after mount.
 */
export function usePrintSettings() {
  const [settings, setSettings] = useState<PrintSettings>(DEFAULT_PRINT_SETTINGS);

  useEffect(() => {
    const sync = () => setSettings(loadPrintSettings());
    sync();
    const onStorage = (e: StorageEvent) => {
      if (e.key === PRINT_SETTINGS_KEY) sync();
    };
    window.addEventListener(PRINT_SETTINGS_EVENT, sync);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(PRINT_SETTINGS_EVENT, sync);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const update = useCallback((patch: Partial<PrintSettings>) => {
    const next = { ...loadPrintSettings(), ...patch };
    savePrintSettings(next);
    setSettings(next);
  }, []);

  return { settings, update };
}
