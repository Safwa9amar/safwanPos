"use client";

import { useCallback, useEffect, useState } from "react";

import { searchLibrary } from "@/app/product-discovery/actions";
import { useSync } from "@/context/sync-context";
import { useCanActOnline } from "@/hooks/use-can-act-online";
import { useConnectivityGate } from "@/hooks/use-connectivity-gate";
import { useSnapshot } from "@/hooks/use-snapshot";
import type { ApiLibraryList } from "@/lib/blink/types/library";
import { ensureOk } from "@/lib/offline/snapshots";
import { libraryKey, shouldStoreLibrary, staleLibraryKeys } from "@/lib/offline/stores-snapshots";

type Data = Partial<ApiLibraryList>;
export interface LibraryListResult {
  data: Data | null;
  loading: boolean;
  error: string | null;
  notSaved: boolean;
  savedAt: string | null;
  fromCache: boolean;
  refresh: () => Promise<void>;
}

/** The default library list, the only one this PC keeps (`stores.library`): a search or a category is read from Blink each time. */
export const fetchDefaultLibrary = async (): Promise<Data> => ensureOk(await searchLibrary("", undefined));

/**
 * The library browser's list. Only the DEFAULT list (no search text, no category) is saved on this PC, with the category chips
 * (their own snapshot, `stores.library.categories`): every other search was filling the 40 MB cache with one snapshot (up to 2 MB)
 * per query and pushing out more important saved data (repair tickets). A search or a category is live: online it is fetched, offline
 * it says it needs internet (the page shows the saved default list again when the search box is emptied).
 */
export function useLibraryList(q: string, category: string): LibraryListResult {
  const online = useCanActOnline();
  const gate = useConnectivityGate();
  const { db } = useSync();
  // Searches saved by earlier versions: drop them once (they only take room).
  useEffect(() => {
    if (!db) return;
    void db.snapshots
      .toCollection()
      .primaryKeys()
      .then((keys) => db.snapshots.bulkDelete(staleLibraryKeys(keys as string[])))
      .catch(() => undefined);
  }, [db]);
  const store = shouldStoreLibrary(q, category);
  const stored = useSnapshot<Data>(libraryKey("", ""), fetchDefaultLibrary, { minRole: "all", enabled: store });

  const liveKey = `${q.trim()}|${category}`;
  const [live, setLive] = useState<{ key: string; data: Data | null; error: string | null } | null>(null);
  const [tick, setTick] = useState(0);
  const liveOn = !store && online;
  useEffect(() => {
    if (!liveOn) return;
    let alive = true;
    searchLibrary(q.trim(), category || undefined)
      .then((res) => {
        if (!alive) return;
        if ("error" in res && res.error) setLive({ key: liveKey, data: null, error: res.error });
        else setLive({ key: liveKey, data: res as Data, error: null });
      })
      .catch((e: unknown) => alive && setLive({ key: liveKey, data: null, error: e instanceof Error ? e.message : "Request failed." }));
    return () => {
      alive = false;
    };
  }, [liveOn, liveKey, q, category, tick]);
  const refreshLive = useCallback(async () => setTick((n) => n + 1), []);

  if (store) return stored;
  const mine = live && live.key === liveKey ? live : null;
  return {
    data: mine?.data ?? null,
    // Not known yet: still checking (never "not saved / needs internet" before the connection was checked).
    loading: (liveOn && !mine) || (!store && gate === "pending"),
    error: mine?.error ?? null,
    notSaved: gate === "offline",
    savedAt: null,
    fromCache: false,
    refresh: refreshLive,
  };
}
