"use client";

import { useEffect, useState } from "react";

import { getDeviceId, type PosLocalDb } from "@/lib/offline/db";

/**
 * This till's id. `getDeviceId` may WRITE (it creates the id on first use), so it must never run inside a Dexie live query
 * ("Readwrite transaction in liveQuery context"): read it once in an effect instead. `undefined` while reading, `null` with no database.
 */
export function useDeviceId(db: PosLocalDb | null | undefined): string | null | undefined {
  const [id, setId] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    if (!db) {
      setId(null);
      return;
    }
    getDeviceId(db)
      .then((v) => alive && setId(v))
      .catch(() => alive && setId(null));
    return () => {
      alive = false;
    };
  }, [db]);
  return id;
}
