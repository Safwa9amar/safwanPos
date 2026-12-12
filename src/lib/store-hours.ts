import type { ApiDayHours, ApiShift, ApiWeekHours } from "@/lib/blink/types/store";

/*
 * Weekly opening hours + the open/closed rule, mirroring blink-server
 * `storeOpenState()` (src/lib/store-categories.ts) and the Blink merchant app's
 * Working Hours tab. Pure: no React, no server-only imports.
 */

export type DayKey = "sat" | "sun" | "mon" | "tue" | "wed" | "thu" | "fri";

/** Algerian week: starts on Saturday (the app's order). */
export const DAY_ORDER: DayKey[] = ["sat", "sun", "mon", "tue", "wed", "thu", "fri"];
/** JS / server order (Sunday first) used to step through the week. */
const JS_DAYS: DayKey[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
export const STORE_TZ = "Africa/Algiers";

export type WeekHours = Record<DayKey, ApiDayHours>;

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
export const isTime = (v: string) => TIME_RE.test(v);

/** Default week from the app: Saturday to Thursday 08:00-22:00, Friday closed. */
export function createDefaultHours(): WeekHours {
  const out = {} as WeekHours;
  for (const d of DAY_ORDER) {
    out[d] = { enabled: d !== "fri", shifts: [{ open: "08:00", close: "22:00" }] };
  }
  return out;
}

/** Stored hours (or none) -> a full editable week; missing days are closed. */
export function toWeekHours(hours: ApiWeekHours | null | undefined): WeekHours {
  const out = {} as WeekHours;
  for (const d of DAY_ORDER) {
    const day = hours?.[d];
    out[d] = {
      enabled: !!day?.enabled,
      shifts: (day?.shifts ?? []).map((s) => ({ open: s.open, close: s.close })),
    };
  }
  return out;
}

/** At least one enabled day with a shift (server `hoursSet`). */
export function hoursSet(hours: ApiWeekHours | null | undefined): boolean {
  if (!hours || typeof hours !== "object") return false;
  return Object.values(hours).some((d) => !!d?.enabled && Array.isArray(d.shifts) && d.shifts.length > 0);
}

export type HoursError = { day: DayKey; code: "invalid_time" | "same_time" | "overlap" };

const isOvernight = (s: ApiShift) => s.open > s.close;

/**
 * First problem per day, or an empty list. Enabled days only (a closed day's
 * shifts are not sent anywhere that matters). Overnight shifts (22:00-02:00)
 * are allowed like the app; overlap is only checked between same-day shifts.
 */
export function validateHours(hours: WeekHours): HoursError[] {
  const errors: HoursError[] = [];
  for (const day of DAY_ORDER) {
    const d = hours[day];
    if (!d.enabled) continue;
    if (d.shifts.some((s) => !isTime(s.open) || !isTime(s.close))) {
      errors.push({ day, code: "invalid_time" });
      continue;
    }
    if (d.shifts.some((s) => s.open === s.close)) {
      errors.push({ day, code: "same_time" });
      continue;
    }
    const sorted = [...d.shifts].sort((a, b) => a.open.localeCompare(b.open));
    const overlaps = sorted.some((s, i) => {
      const next = sorted[i + 1];
      if (!next) return false;
      const end = isOvernight(s) ? "24:00" : s.close;
      return next.open < end;
    });
    if (overlaps) errors.push({ day, code: "overlap" });
  }
  return errors;
}

/** Shifts sorted by opening time, as stored. */
export function normalizeHours(hours: WeekHours): ApiWeekHours {
  const out: ApiWeekHours = {};
  for (const day of DAY_ORDER) {
    out[day] = {
      enabled: hours[day].enabled,
      shifts: [...hours[day].shifts]
        .sort((a, b) => a.open.localeCompare(b.open))
        .map((s) => ({ open: s.open, close: s.close })),
    };
  }
  return out;
}

export function sameHours(a: WeekHours, b: WeekHours): boolean {
  return JSON.stringify(normalizeHours(a)) === JSON.stringify(normalizeHours(b));
}

/** Day key and "HH:MM" of `now` in the stores' timezone. */
export function localNow(now: Date): { day: DayKey; time: string } {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: STORE_TZ,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { day: get("weekday").slice(0, 3).toLowerCase() as DayKey, time: `${get("hour")}:${get("minute")}` };
}

const inShift = (time: string, { open, close }: ApiShift) =>
  open <= close ? time >= open && time < close : time >= open || time < close;

export interface OpenStateInput {
  hours: ApiWeekHours | null | undefined;
  is_open: boolean;
  manual_override: boolean;
}
export interface OpenState {
  isOpen: boolean;
  /** Forced by the merchant (the schedule is paused). */
  forced: boolean;
  /** Next scheduled opening (day key + time) while closed by the schedule, else null. */
  next: { day: DayKey; time: string; today: boolean } | null;
}

/**
 * Is the store taking orders at `now`? Follows the weekly schedule (overnight
 * shifts included) unless `manual_override` forces `is_open`; a store without
 * hours uses the stored `is_open`. Same rule as the server.
 */
export function storeOpenState(store: OpenStateInput, now: Date = new Date()): OpenState {
  const hours = store.hours && Object.keys(store.hours).length > 0 ? store.hours : null;
  if (!hours || store.manual_override) {
    return { isOpen: store.is_open ?? true, forced: store.manual_override, next: null };
  }
  const { day, time } = localNow(now);
  const today = hours[day];
  const todayOpen = !!today?.enabled && today.shifts.some((s) => inShift(time, s));
  const yesterday = hours[JS_DAYS[(JS_DAYS.indexOf(day) + 6) % 7]];
  const carry = !!yesterday?.enabled && yesterday.shifts.some((s) => s.open > s.close && time < s.close);
  const isOpen = todayOpen || carry;
  if (isOpen) return { isOpen: true, forced: false, next: null };

  const start = JS_DAYS.indexOf(day);
  for (let i = 0; i <= 7; i++) {
    const key = JS_DAYS[(start + i) % 7];
    const entry = hours[key];
    if (!entry?.enabled) continue;
    const opens = entry.shifts
      .map((s) => s.open)
      .filter((o) => i > 0 || o > time)
      .sort();
    if (opens.length) return { isOpen: false, forced: false, next: { day: key, time: opens[0], today: i === 0 } };
  }
  return { isOpen: false, forced: false, next: null };
}

/** Today's shifts as "08:00 - 22:00 · 14:00 - 18:00", or null when closed today. */
export function todayHoursLabel(hours: ApiWeekHours | null | undefined, now: Date = new Date()): string | null {
  if (!hours) return null;
  const d = hours[localNow(now).day];
  if (!d?.enabled || !d.shifts.length) return null;
  return d.shifts.map((s) => `${s.open} - ${s.close}`).join(" · ");
}

/**
 * The "Open now" switch. It always does what it says: when the wanted state is what the weekly schedule gives right now
 * (`scheduleOpen`), the store goes back to its schedule; otherwise the state is forced (manual override) until changed again.
 * `scheduleOpen` null = the store has no hours: the stored flag decides, as before.
 */
export function openSwitchPatch(nextOpen: boolean, scheduleOpen: boolean | null = null): { is_open: boolean; manual_override: boolean } {
  if (scheduleOpen === null) return nextOpen ? { is_open: true, manual_override: false } : { is_open: false, manual_override: true };
  return { is_open: nextOpen, manual_override: nextOpen !== scheduleOpen };
}

/** What the weekly schedule alone says right now (any manual override ignored); null when the store has no hours. */
export function scheduleOpenNow(store: Pick<OpenStateInput, "hours">, now: Date = new Date()): boolean | null {
  if (!store.hours || Object.keys(store.hours).length === 0) return null;
  return storeOpenState({ hours: store.hours, is_open: true, manual_override: false }, now).isOpen;
}

/** The Manual Override card: applied at once. Off hands the store back to its schedule; on forces `forcedOpen`. */
export function overridePatch(manualOverride: boolean, forcedOpen: boolean): { manual_override: boolean; is_open?: boolean } {
  return manualOverride ? { manual_override: true, is_open: forcedOpen } : { manual_override: false };
}

/** Working Hours tab save: the override directly sets the live status, else the schedule decides. */
export function hoursPatch(
  hours: WeekHours,
  manualOverride: boolean,
  forcedOpen: boolean
): { hours: ApiWeekHours; manual_override: boolean; is_open?: boolean } {
  return {
    hours: normalizeHours(hours),
    manual_override: manualOverride,
    ...(manualOverride ? { is_open: forcedOpen } : {}),
  };
}
