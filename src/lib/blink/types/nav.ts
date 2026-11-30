import type { NavCounterKey } from "@/lib/nav-model";

/** GET /pos/nav — the sidebar's live data. */
export interface NavStatus {
  store: { open: boolean; next_open_at: string | null; city: string | null };
  counts: Record<NavCounterKey, number | null>;
  /** Flexy / cards is configured on the server: the sidebar shows its area only when true. */
  flexy?: boolean;
}
