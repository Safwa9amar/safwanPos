import { describe, expect, it } from "vitest";

import {
  createDefaultHours,
  hoursPatch,
  openSwitchPatch,
  overridePatch,
  scheduleOpenNow,
  storeOpenState,
  toWeekHours,
  todayHoursLabel,
  validateHours,
} from "@/lib/store-hours";
import {
  deliveryTimeError,
  formAmount,
  normalizeDeliveryTime,
  parseDeliveryTime,
} from "@/lib/store-delivery";

// Algiers is UTC+1 all year, so 2026-11-29 (a Sunday) 10:00 UTC = 11:00 local.
const sundayAt = (hhmmUtc: string) => new Date(`2026-11-29T${hhmmUtc}:00Z`);

describe("storeOpenState", () => {
  const hours = {
    sun: { enabled: true, shifts: [{ open: "08:00", close: "12:00" }, { open: "14:00", close: "22:00" }] },
    mon: { enabled: true, shifts: [{ open: "09:00", close: "17:00" }] },
    sat: { enabled: true, shifts: [{ open: "22:00", close: "02:00" }] },
  };
  const base = { hours, is_open: true, manual_override: false };

  it("is open inside a shift", () => {
    expect(storeOpenState(base, sundayAt("10:00")).isOpen).toBe(true); // 11:00 local
  });

  it("is closed between shifts and reports the next opening today", () => {
    const s = storeOpenState(base, sundayAt("12:00")); // 13:00 local
    expect(s.isOpen).toBe(false);
    expect(s.next).toEqual({ day: "sun", time: "14:00", today: true });
  });

  it("looks to the next enabled day when today is done", () => {
    const s = storeOpenState(base, sundayAt("21:30")); // 22:30 local
    expect(s.next).toEqual({ day: "mon", time: "09:00", today: false });
  });

  it("keeps an overnight shift open after midnight", () => {
    // Monday 00:30 local = Sunday 23:30 UTC; Sunday has no overnight shift, so use Saturday's.
    const sunday0030 = new Date("2026-11-28T23:30:00Z"); // Sunday 00:30 local, carried from Saturday 22:00
    expect(storeOpenState(base, sunday0030).isOpen).toBe(true);
  });

  it("a manual override wins over the schedule", () => {
    expect(storeOpenState({ ...base, manual_override: true, is_open: false }, sundayAt("10:00"))).toMatchObject({
      isOpen: false,
      forced: true,
    });
    expect(storeOpenState({ ...base, manual_override: true, is_open: true }, sundayAt("03:00")).isOpen).toBe(true);
  });

  it("without hours the stored is_open decides", () => {
    expect(storeOpenState({ hours: null, is_open: false, manual_override: false }).isOpen).toBe(false);
    expect(storeOpenState({ hours: {}, is_open: true, manual_override: false }).isOpen).toBe(true);
  });

  it("labels today's shifts", () => {
    expect(todayHoursLabel(hours, sundayAt("10:00"))).toBe("08:00 - 12:00 · 14:00 - 22:00");
    expect(todayHoursLabel({ ...hours, sun: { enabled: false, shifts: [] } }, sundayAt("10:00"))).toBeNull();
  });
});

describe("open switch (app semantics)", () => {
  it("off closes now with an override; on hands back to the schedule", () => {
    expect(openSwitchPatch(false)).toEqual({ is_open: false, manual_override: true });
    expect(openSwitchPatch(true)).toEqual({ is_open: true, manual_override: false });
    // With hours: a state the schedule does not give is forced, a state it gives goes back to the schedule.
    expect(openSwitchPatch(true, false)).toEqual({ is_open: true, manual_override: true });
    expect(openSwitchPatch(false, true)).toEqual({ is_open: false, manual_override: true });
    expect(openSwitchPatch(true, true)).toEqual({ is_open: true, manual_override: false });
    expect(openSwitchPatch(false, false)).toEqual({ is_open: false, manual_override: false });
    expect(overridePatch(true, false)).toEqual({ manual_override: true, is_open: false });
    expect(overridePatch(true, true)).toEqual({ manual_override: true, is_open: true });
    expect(overridePatch(false, true)).toEqual({ manual_override: false });
    expect(scheduleOpenNow({ hours: null })).toBeNull();
    expect(scheduleOpenNow({ hours: {} })).toBeNull();
  });
});

describe("hours editing", () => {
  it("default week is Sat-Thu 08-22 with Friday closed", () => {
    const h = createDefaultHours();
    expect(h.fri.enabled).toBe(false);
    expect(h.sat).toEqual({ enabled: true, shifts: [{ open: "08:00", close: "22:00" }] });
  });

  it("flags bad, equal and overlapping shifts (enabled days only)", () => {
    const h = toWeekHours(null);
    h.sat = { enabled: true, shifts: [{ open: "8:00", close: "12:00" }] };
    h.sun = { enabled: true, shifts: [{ open: "08:00", close: "08:00" }] };
    h.mon = { enabled: true, shifts: [{ open: "08:00", close: "13:00" }, { open: "12:00", close: "18:00" }] };
    h.tue = { enabled: false, shifts: [{ open: "xx", close: "yy" }] };
    h.wed = { enabled: true, shifts: [{ open: "22:00", close: "02:00" }, { open: "09:00", close: "12:00" }] };
    expect(validateHours(h)).toEqual([
      { day: "sat", code: "invalid_time" },
      { day: "sun", code: "same_time" },
      { day: "mon", code: "overlap" },
    ]);
  });

  it("override save sets the forced status; otherwise the schedule decides", () => {
    const h = createDefaultHours();
    expect(hoursPatch(h, true, false)).toMatchObject({ manual_override: true, is_open: false });
    expect(hoursPatch(h, false, true)).not.toHaveProperty("is_open");
  });
});

describe("delivery terms", () => {
  it("parses and normalizes the estimate", () => {
    expect(parseDeliveryTime("15 – 25 min")).toEqual({ min: 15, max: 25 });
    expect(normalizeDeliveryTime("25-15")).toBe("15-25 min");
    expect(normalizeDeliveryTime("20")).toBe("20 min");
    expect(normalizeDeliveryTime("soon")).toBeNull();
  });

  it("validates the estimate and amounts", () => {
    expect(deliveryTimeError("")).toBeNull();
    expect(deliveryTimeError("abc")).toBe("format");
    expect(deliveryTimeError("10-500")).toBe("range");
    expect(formAmount("")).toBe(0);
    expect(formAmount("99,5")).toBe(99.5);
    expect(formAmount("-3")).toBeNaN();
  });
});
