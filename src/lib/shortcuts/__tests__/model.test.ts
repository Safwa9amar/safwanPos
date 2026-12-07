import { describe, expect, it } from "vitest";

import { SHORTCUT_ACTIONS, comboLabels, comboOf, comboProblem, conflictFor, effectiveShortcuts, parseShortcutOverrides } from "@/lib/shortcuts/model";

describe("shortcut combos", () => {
  it("names a key press, with Ctrl and ⌘ both read as Mod", () => {
    expect(comboOf({ key: "k", code: "KeyK", ctrlKey: true })).toBe("Mod+K");
    expect(comboOf({ key: "k", code: "KeyK", metaKey: true })).toBe("Mod+K");
    expect(comboOf({ key: "N", code: "KeyN", altKey: true, shiftKey: true })).toBe("Alt+Shift+N");
    expect(comboOf({ key: "F10", code: "F10" })).toBe("F10");
    expect(comboOf({ key: "Enter", code: "NumpadEnter", ctrlKey: true })).toBe("Mod+Enter");
  });
  it("reads letters and digits from the key position, so an Arabic or French layout gives the same combo", () => {
    expect(comboOf({ key: "ن", code: "KeyK", ctrlKey: true })).toBe("Mod+K");
    expect(comboOf({ key: "&", code: "Digit1", altKey: true })).toBe("Alt+1");
    expect(comboOf({ key: "˜", code: "KeyN", altKey: true })).toBe("Alt+N");
  });

  it("takes a Latin letter as printed on the key: A on a French AZERTY keyboard is A, not Q", () => {
    // AZERTY: the key marked A sits where QWERTY has Q (code KeyQ).
    expect(comboOf({ key: "a", code: "KeyQ", altKey: true })).toBe("Alt+A");
    expect(comboOf({ key: "A", code: "KeyQ", altKey: true, shiftKey: true })).toBe("Alt+Shift+A");
    expect(comboOf({ key: "z", code: "KeyW", ctrlKey: true })).toBe("Mod+Z");
  });
  it("is null while only modifier keys are held", () => {
    expect(comboOf({ key: "Control", code: "ControlLeft", ctrlKey: true })).toBeNull();
    expect(comboOf({ key: "Alt", code: "AltLeft", altKey: true })).toBeNull();
  });
  it("refuses keys that would fire while typing or scanning, and keys with a fixed job", () => {
    expect(comboProblem("K")).toBe("needs_modifier");
    expect(comboProblem("5")).toBe("needs_modifier");
    expect(comboProblem("Shift+K")).toBe("needs_modifier");
    expect(comboProblem("Enter")).toBe("reserved");
    expect(comboProblem("Esc")).toBe("reserved");
    expect(comboProblem("Mod+Tab")).toBe("reserved");
    expect(comboProblem("F3")).toBe("reserved");
    expect(comboProblem("Mod+K")).toBeNull();
    expect(comboProblem("F10")).toBeNull();
    expect(comboProblem("Shift+F3")).toBeNull();
    expect(comboProblem("Mod+Enter")).toBeNull();
  });
  it("shows Ctrl on a PC and ⌘ on a Mac", () => {
    expect(comboLabels("Mod+K", false)).toEqual(["Ctrl", "K"]);
    expect(comboLabels("Mod+Alt+K", true)).toEqual(["⌘", "⌥", "K"]);
    expect(comboLabels("", false)).toEqual([]);
  });
});

describe("shortcut bindings", () => {
  it("every default is a usable combo, and no two defaults clash", () => {
    for (const a of SHORTCUT_ACTIONS) {
      // F2 on the purchase order screen is a default that predates the rule (carts only exist on the till).
      if (a.id !== "po_focus_search") expect(comboProblem(a.combo), a.id).toBeNull();
      expect(conflictFor(a.id, a.combo, {}), a.id).toBeNull();
    }
    expect(new Set(SHORTCUT_ACTIONS.map((a) => a.id)).size).toBe(SHORTCUT_ACTIONS.length);
  });
  it("applies the user's changes over the defaults; an empty combo switches an action off", () => {
    const now = effectiveShortcuts({ search: "Mod+F", lock: "" });
    expect(now.search).toBe("Mod+F");
    expect(now.lock).toBe("");
    expect(now.quick_create).toBe("Alt+N");
  });
  it("finds a clash with a global action or one of the same screen, not with another screen", () => {
    expect(conflictFor("till_pay", "Mod+K", {})?.id).toBe("search");
    expect(conflictFor("till_pay", "F10", {})?.id).toBe("till_focus_scan");
    expect(conflictFor("products_new", "F10", {})).toBeNull();
    // The sale dialog opens on top of the till, so the two share their keys.
    expect(conflictFor("pay_cash", "Alt+T", {})?.id).toBe("till_new_cart");
    expect(conflictFor("customers_new", "Alt+A", {})).toBeNull();
    expect(conflictFor("lock", "F10", {})?.id).toBe("till_focus_scan");
    expect(conflictFor("till_pay", "Mod+K", { search: "" })).toBeNull();
  });
  it("drops stored values it cannot use", () => {
    expect(parseShortcutOverrides('{"search":"Mod+F","lock":"","nope":"Alt+Q","go_till":"K","quick_create":"Alt+N"}')).toEqual({ search: "Mod+F", lock: "" });
    expect(parseShortcutOverrides("not json")).toEqual({});
    expect(parseShortcutOverrides(null)).toEqual({});
  });
});
