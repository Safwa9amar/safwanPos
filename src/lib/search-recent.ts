// Recently opened pages and records for the search palette (localStorage,
// every access wrapped: storage can be blocked or full).
export const RECENT_MAX = 5;
export const RECENT_PAGES_KEY = "blink.pos.search.recent.pages";
export const RECENT_RECORDS_KEY = "blink.pos.search.recent.records";

export interface RecentRecord {
  kind: string;
  id: string;
  title: string;
  subtitle?: string;
  href: string;
}

type Store = Pick<Storage, "getItem" | "setItem">;

function store(): Store | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function read(key: string, s: Store | null = store()): unknown[] {
  if (!s) return [];
  try {
    const v = JSON.parse(s.getItem(key) ?? "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function write(key: string, list: unknown[], s: Store | null = store()) {
  try {
    s?.setItem(key, JSON.stringify(list.slice(0, RECENT_MAX)));
  } catch {
    /* storage unavailable */
  }
}

export function readRecentPages(s?: Store | null): string[] {
  return read(RECENT_PAGES_KEY, s)
    .filter((x): x is string => typeof x === "string")
    .slice(0, RECENT_MAX);
}

export function pushRecentPage(href: string, s?: Store | null): string[] {
  const next = [href, ...readRecentPages(s).filter((h) => h !== href)].slice(0, RECENT_MAX);
  write(RECENT_PAGES_KEY, next, s);
  return next;
}

const isRecord = (x: unknown): x is RecentRecord =>
  !!x &&
  typeof x === "object" &&
  typeof (x as RecentRecord).kind === "string" &&
  typeof (x as RecentRecord).id === "string" &&
  typeof (x as RecentRecord).title === "string" &&
  typeof (x as RecentRecord).href === "string";

export function readRecentRecords(s?: Store | null): RecentRecord[] {
  return read(RECENT_RECORDS_KEY, s).filter(isRecord).slice(0, RECENT_MAX);
}

export function pushRecentRecord(rec: RecentRecord, s?: Store | null): RecentRecord[] {
  const next = [rec, ...readRecentRecords(s).filter((r) => !(r.kind === rec.kind && r.id === rec.id))].slice(
    0,
    RECENT_MAX
  );
  write(RECENT_RECORDS_KEY, next, s);
  return next;
}
