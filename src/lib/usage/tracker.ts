"use client";

// Browser side of the usage tracker. trackPage / trackFeature only bump a counter in a localStorage buffer (survives reloads and
// offline); the buffer is sent to /sync-api/usage at most every 5 minutes, when the tab is hidden, and when connectivity returns.
// Silent on every failure: a failed send leaves the counts in the buffer.
import { addCount, FLUSH_EVERY_MS, isTrackablePage, pagePattern, parseBuffer, subtractSent, toEvents, type UsageBuffer } from "./core";
import type { UsageFeature } from "./features";

const STORAGE_KEY = "blink-pos-usage-v1";
const ENDPOINT = "/sync-api/usage";

let buffer: UsageBuffer | null = null;
let lastFlush = Date.now();
let timer: ReturnType<typeof setTimeout> | null = null;
let inFlight = false;
let started = false;

function load(): UsageBuffer {
  if (buffer) return buffer;
  try {
    buffer = parseBuffer(localStorage.getItem(STORAGE_KEY));
  } catch {
    buffer = {};
  }
  return buffer;
}

function save(next: UsageBuffer) {
  buffer = next;
  try {
    if (Object.keys(next).length) localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // storage full / blocked: counts stay in memory for this session
  }
}

async function flush(opts: { keepalive?: boolean } = {}): Promise<void> {
  if (typeof window === "undefined" || inFlight) return;
  const events = toEvents(load());
  if (!events.length) return;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;
  inFlight = true;
  lastFlush = Date.now();
  try {
    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ events }),
      keepalive: opts.keepalive ?? false,
      cache: "no-store",
    });
    // 2xx = counted. A 4xx other than 401/423 means the batch itself is bad: drop it, or it would be retried forever.
    if (res.ok || (res.status >= 400 && res.status < 500 && res.status !== 401 && res.status !== 423 && res.status !== 408 && res.status !== 429)) {
      save(subtractSent(load(), events));
    }
  } catch {
    // offline / server down: keep the counts
  } finally {
    inFlight = false;
  }
}

function schedule() {
  if (timer) return;
  const wait = Math.max(5_000, lastFlush + FLUSH_EVERY_MS - Date.now());
  timer = setTimeout(() => {
    timer = null;
    void flush();
  }, wait);
}

function start() {
  if (started || typeof window === "undefined") return;
  started = true;
  lastFlush = Date.now();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") void flush({ keepalive: true });
  });
  window.addEventListener("pagehide", () => void flush({ keepalive: true }));
  window.addEventListener("online", () => void flush());
}

function bump(kind: "page" | "feature", key: string) {
  if (typeof window === "undefined") return;
  try {
    start();
    save(addCount(load(), kind, key));
    schedule();
  } catch {
    // tracking must never break the app
  }
}

/** One view of a page, from its URL path (query / ids are stripped here). */
export function trackPage(pathname: string): void {
  const pattern = pagePattern(pathname);
  if (!isTrackablePage(pattern)) return;
  bump("page", pattern);
}

/** One use of a feature (a key of USAGE_FEATURES). */
export function trackFeature(key: UsageFeature): void {
  bump("feature", key);
}
