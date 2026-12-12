// Keyboard shortcuts of the POS: what can be bound, the default keys, and the rules for a binding.
// A binding is a "combo" string such as "Mod+K", "Alt+N", "F2" or "Shift+F3" ("Mod" = Ctrl on a PC,
// ⌘ on a Mac). Pure, so it is unit-tested; `useShortcut` (hooks/use-shortcuts.ts) listens for the keys
// and the screen at /settings/shortcuts edits them. Bindings are a property of the device (localStorage).

import { NAV_AREAS } from "@/lib/nav-model";

export type ShortcutScope = "global" | "sidebar" | "till" | "pay" | "purchase_order" | "products" | "customers" | "customer" | "suppliers" | "supplier";

export interface ShortcutAction {
  id: string;
  scope: ShortcutScope;
  /** i18n key of the action's name. */
  labelKey: string;
  /** The default combo ("" = none). */
  combo: string;
  /** May be bound to the bare + / − key (`PLAIN_KEYS`). Such a key only fires while nothing is being typed. */
  plain?: boolean;
}

/** Shown in this order on the settings screen. */
export const SHORTCUT_SCOPES: ShortcutScope[] = ["global", "sidebar", "till", "pay", "products", "customers", "customer", "suppliers", "supplier", "purchase_order"];

/** A sidebar link's shortcut: opens that page from any screen. */
export interface NavShortcut extends ShortcutAction {
  href: string;
}

/** Links that had a shortcut before every link got one: their ids stay, so what a user already rebound is kept. */
const NAV_IDS: Record<string, string> = {
  "/pos": "go_till",
  "/orders": "go_orders",
  "/inventory": "go_products",
  "/customers": "go_customers",
  "/suppliers": "go_suppliers",
  "/reports/history": "go_history",
  "/expenses": "go_expenses",
  "/cash-sessions": "go_cash",
  "/reports": "go_reports",
  "/settings": "go_settings",
};

/**
 * The default keys of the sidebar links: Shift + a function key, the everyday list first. Plain F1–F9 are the
 * till's carts, and Shift+F10 opens the right-click menu on Windows, so it is skipped. Every other link starts
 * without a key and can be given one on the settings screen.
 */
const NAV_DEFAULTS: Record<string, string> = {
  "/home": "Shift+F1",
  "/pos": "Shift+F2",
  "/inventory": "Shift+F3",
  "/customers": "Shift+F4",
  "/suppliers": "Shift+F5",
  "/reports/history": "Shift+F6",
  "/orders": "Shift+F7",
  "/expenses": "Shift+F8",
  "/cash-sessions": "Shift+F9",
  "/reports": "Shift+F11",
  "/settings": "Shift+F12",
};

/** The shortcut id of a sidebar link. */
export const navShortcutId = (href: string): string => NAV_IDS[href] ?? `go:${href}`;

/** One shortcut per sidebar link, in sidebar order. Named after the link itself. */
export const NAV_SHORTCUTS: NavShortcut[] = NAV_AREAS.flatMap((a) => a.pages).map((p) => ({
  id: navShortcutId(p.href),
  scope: "sidebar",
  labelKey: p.labelKey,
  combo: NAV_DEFAULTS[p.href] ?? "",
  href: p.href,
}));

export const SHORTCUT_ACTIONS: ShortcutAction[] = [
  ...NAV_SHORTCUTS,
  { id: "search", scope: "global", labelKey: "shortcuts.action.search", combo: "Mod+K" },
  { id: "quick_create", scope: "global", labelKey: "shortcuts.action.quick_create", combo: "Alt+N" },
  { id: "lock", scope: "global", labelKey: "shortcuts.action.lock", combo: "Alt+L" },
  { id: "till_focus_scan", scope: "till", labelKey: "shortcuts.action.till_focus_scan", combo: "F10" },
  { id: "till_pay", scope: "till", labelKey: "shortcuts.action.till_pay", combo: "F12" },
  { id: "till_new_cart", scope: "till", labelKey: "shortcuts.action.till_new_cart", combo: "Alt+T" },
  { id: "till_search_products", scope: "till", labelKey: "shortcuts.action.till_search_products", combo: "Alt+F" },
  { id: "till_drawer", scope: "till", labelKey: "shortcuts.action.till_drawer", combo: "Alt+R" },
  { id: "till_qty_plus", scope: "till", labelKey: "shortcuts.action.till_qty_plus", combo: "Plus", plain: true },
  { id: "till_qty_minus", scope: "till", labelKey: "shortcuts.action.till_qty_minus", combo: "Minus", plain: true },
  { id: "pay_confirm", scope: "pay", labelKey: "shortcuts.action.pay_confirm", combo: "Mod+Enter" },
  { id: "pay_confirm_print", scope: "pay", labelKey: "shortcuts.action.pay_confirm_print", combo: "Mod+P" },
  { id: "pay_cash", scope: "pay", labelKey: "shortcuts.action.pay_cash", combo: "Alt+C" },
  { id: "pay_card", scope: "pay", labelKey: "shortcuts.action.pay_card", combo: "Alt+B" },
  { id: "pay_credit", scope: "pay", labelKey: "shortcuts.action.pay_credit", combo: "Alt+D" },
  { id: "po_focus_search", scope: "purchase_order", labelKey: "shortcuts.action.po_focus_search", combo: "F2" },
  { id: "po_save", scope: "purchase_order", labelKey: "shortcuts.action.po_save", combo: "Mod+S" },
  { id: "products_new", scope: "products", labelKey: "shortcuts.action.products_new", combo: "Alt+A" },
  { id: "products_save", scope: "products", labelKey: "shortcuts.action.products_save", combo: "Mod+S" },
  { id: "customers_new", scope: "customers", labelKey: "shortcuts.action.customers_new", combo: "Alt+A" },
  { id: "customer_payment", scope: "customer", labelKey: "shortcuts.action.customer_payment", combo: "Alt+P" },
  { id: "suppliers_new", scope: "suppliers", labelKey: "shortcuts.action.suppliers_new", combo: "Alt+A" },
  { id: "supplier_payment", scope: "supplier", labelKey: "shortcuts.action.supplier_payment", combo: "Alt+P" },
  { id: "supplier_order", scope: "supplier", labelKey: "shortcuts.action.supplier_order", combo: "Alt+O" },
];

export type ShortcutId = (typeof SHORTCUT_ACTIONS)[number]["id"];

/** Keys with a fixed job that cannot be rebound (listed on the settings screen for reference). */
export const FIXED_SHORTCUTS: { combo: string; labelKey: string; scope: ShortcutScope }[] = [
  { combo: "F1 … F9", labelKey: "shortcuts.fixed.carts", scope: "till" },
  { combo: "Enter", labelKey: "shortcuts.fixed.enter", scope: "pay" },
  { combo: "Esc", labelKey: "shortcuts.fixed.escape", scope: "global" },
];

/** What the user changed: action id -> combo ("" = switched off). Absent = the default. */
export type ShortcutOverrides = Record<string, string>;

const MODIFIER_KEYS = new Set(["Control", "Meta", "Alt", "Shift", "AltGraph", "CapsLock", "OS"]);
const NAMED: Record<string, string> = { " ": "Space", ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right", Escape: "Esc" };

/**
 * The main key of a key press. A Latin letter is taken as PRINTED on the key (`key`), so "A" is the key marked A on a French
 * AZERTY keyboard as on a QWERTY one. When the key gives something else (an Arabic layout, or ⌥ + letter on a Mac, which types
 * a symbol), the key's position (`code`) is used, so an Arabic layout still gives "K" for the K key.
 */
export function mainKey(e: { key: string; code: string }): string | null {
  if (MODIFIER_KEYS.has(e.key)) return null;
  if (/^[a-zA-Z]$/.test(e.key)) return e.key.toUpperCase();
  const letter = /^Key([A-Z])$/.exec(e.code);
  if (letter) return letter[1];
  const digit = /^(?:Digit|Numpad)([0-9])$/.exec(e.code);
  if (digit) return digit[1];
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(e.key)) return e.key;
  if (e.key === "Enter" || e.code === "NumpadEnter") return "Enter";
  if (NAMED[e.key]) return NAMED[e.key];
  if (e.key.length === 1) return e.key.toUpperCase();
  return e.key;
}

/** The bare + and − keys (main row or number pad), the only keys usable without Ctrl / Alt, and only by actions marked `plain`. */
export const PLAIN_KEYS = ["Plus", "Minus"] as const;
export const isPlainCombo = (combo: string) => (PLAIN_KEYS as readonly string[]).includes(combo);

/** The combo a key press stands for, or null while only modifier keys are down. */
export function comboOf(e: { key: string; code: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean; shiftKey?: boolean }): string | null {
  // + and − on their own: wherever the layout puts them (Shift+= on a QWERTY, the 6 key on an AZERTY, the number pad), Shift ignored.
  if (!e.ctrlKey && !e.metaKey && !e.altKey) {
    if (e.key === "+" || e.code === "NumpadAdd") return "Plus";
    if (e.key === "-" || e.code === "NumpadSubtract") return "Minus";
  }
  const key = mainKey(e);
  if (!key) return null;
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push("Mod");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  parts.push(key);
  return parts.join("+");
}

export type ComboProblem = "needs_modifier" | "reserved";

/**
 * Whether a combo may be used as a shortcut. A plain letter, digit or symbol is refused (it would fire
 * while typing, and a barcode scanner "types" digits); so are the keys with a fixed job.
 */
export function comboProblem(combo: string, plainOk = false): ComboProblem | null {
  if (isPlainCombo(combo)) return plainOk ? null : "needs_modifier";
  const parts = combo.split("+");
  const key = parts[parts.length - 1];
  const mods = parts.slice(0, -1);
  const strong = mods.includes("Mod") || mods.includes("Alt");
  if (key === "Esc" || key === "Tab") return "reserved";
  if (key === "Enter" && !strong) return "reserved";
  // F1–F9 switch carts on the till.
  if (/^F[1-9]$/.test(key) && mods.length === 0) return "reserved";
  const fKey = /^F([1-9]|1[0-9]|2[0-4])$/.test(key);
  if (!strong && !fKey) return "needs_modifier";
  return null;
}

/** The combo of every action after the user's changes. */
export function effectiveShortcuts(overrides: ShortcutOverrides): Record<string, string> {
  const out: Record<string, string> = {};
  for (const a of SHORTCUT_ACTIONS) out[a.id] = typeof overrides[a.id] === "string" ? overrides[a.id] : a.combo;
  return out;
}

/**
 * Two actions clash when they can be listening at the same time: same scope, one of them works everywhere (global or a sidebar link), or the
 * till and its sale dialog (the dialog opens on top of the till, which keeps listening).
 */
const everywhere = (s: ShortcutScope) => s === "global" || s === "sidebar";
const overlaps = (a: ShortcutScope, b: ShortcutScope) =>
  a === b || everywhere(a) || everywhere(b) || (a === "till" && b === "pay") || (a === "pay" && b === "till");

/** The action that already uses `combo` where `id` listens, if any. */
export function conflictFor(id: string, combo: string, overrides: ShortcutOverrides): ShortcutAction | null {
  if (!combo) return null;
  const me = SHORTCUT_ACTIONS.find((a) => a.id === id);
  if (!me) return null;
  const now = effectiveShortcuts(overrides);
  return SHORTCUT_ACTIONS.find((a) => a.id !== id && now[a.id] === combo && overlaps(a.scope, me.scope)) ?? null;
}

/** Tolerant parser of what is stored: unknown actions and unusable combos are dropped. */
export function parseShortcutOverrides(raw: unknown): ShortcutOverrides {
  let value: unknown = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      return {};
    }
  }
  if (!value || typeof value !== "object") return {};
  const out: ShortcutOverrides = {};
  for (const a of SHORTCUT_ACTIONS) {
    const v = (value as Record<string, unknown>)[a.id];
    if (typeof v !== "string" || v === a.combo) continue;
    if (v === "" || comboProblem(v, a.plain) === null) out[a.id] = v;
  }
  return out;
}

/** How a combo is shown: one label per key ("Mod" is ⌘ on a Mac, Ctrl elsewhere). */
export function comboLabels(combo: string, mac: boolean): string[] {
  if (!combo) return [];
  if (combo === "Plus") return ["+"];
  if (combo === "Minus") return ["−"];
  return combo.split("+").map((p) => (p === "Mod" ? (mac ? "⌘" : "Ctrl") : p === "Alt" && mac ? "⌥" : p === "Shift" && mac ? "⇧" : p));
}

export const SHORTCUTS_KEY = "blink-pos:shortcuts";
export const SHORTCUTS_EVENT = "blink-pos:shortcuts-changed";
