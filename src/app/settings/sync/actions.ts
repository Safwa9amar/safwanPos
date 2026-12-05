"use server";

import { getSession } from "@/lib/auth";
import { blinkFetch } from "@/lib/blink/client";

export interface TillRow {
  id: string;
  code: number;
  name: string;
  lastSeenAt: string | null;
  pending: number;
  retired: boolean;
}

interface ApiDevice {
  id: string;
  code: number;
  name: string;
  last_seen_at: string | null;
  pending_count: number;
  retired_at: string | null;
}

const toTill = (d: ApiDevice): TillRow => ({ id: d.id, code: d.code, name: d.name, lastSeenAt: d.last_seen_at, pending: d.pending_count, retired: !!d.retired_at });

/** Tills of this store (owner / manager). Empty when offline or not allowed: the page still works. */
export async function getTills(): Promise<TillRow[]> {
  if (!(await getSession())) return [];
  try {
    const res = await blinkFetch<{ devices: ApiDevice[] }>("/pos/sync/devices");
    return res.devices.map(toTill);
  } catch {
    return [];
  }
}

export async function renameTill(id: string, name: string): Promise<{ success: boolean }> {
  if (!(await getSession())) return { success: false };
  const trimmed = name.trim().slice(0, 40);
  if (!trimmed) return { success: false };
  try {
    await blinkFetch(`/pos/sync/devices/${encodeURIComponent(id)}`, { method: "PATCH", body: { name: trimmed } });
    return { success: true };
  } catch {
    return { success: false };
  }
}
