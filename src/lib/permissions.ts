/**
 * Per-staff permissions (pure, no React, no I/O). The shared contract with blink-server:
 *  - a staff member keeps one base `role` (manager | cashier | repair) and may carry stored overrides
 *    `permissions: { [key]: boolean }` (null / missing key = the role's default) and a free `title`;
 *  - effective = override ?? ROLE_DEFAULTS[role]; the owner always has everything;
 *  - three things stay owner only and are not keys: stores, Blink Cash / earnings / flexy wallet, account / backup, support.
 * ROLE_DEFAULTS reproduce the gates this app had before permissions existed (see `__tests__/permissions.test.ts`).
 */

export const PERMISSION_KEYS = [
  "till_sell",
  "till_discount",
  "sale_cancel",
  "sale_return",
  "sales_history",
  "products_view",
  "products_manage",
  "stock_adjust",
  "see_costs",
  "purchases",
  "customers",
  "debts",
  "expenses",
  "cash_drawer",
  "cash_history",
  "reports",
  "online_orders",
  "online_manage",
  "staff_manage",
  "settings",
  "repairs",
  "flexy",
] as const;
export type PermKey = (typeof PERMISSION_KEYS)[number];

export type StaffBaseRole = "manager" | "cashier" | "repair";
export const STAFF_BASE_ROLES: readonly StaffBaseRole[] = ["manager", "cashier", "repair"];
/** Stored overrides, as on the wire. */
export type PermissionOverrides = Partial<Record<PermKey, boolean>>;

export const isPermKey = (k: unknown): k is PermKey => typeof k === "string" && (PERMISSION_KEYS as readonly string[]).includes(k);

/** The access of each base role, derived from the gates in `src/middleware.ts`, `nav-model.ts` and the component checks. */
export const ROLE_DEFAULTS: Record<StaffBaseRole, Record<PermKey, boolean>> = {
  manager: Object.fromEntries(PERMISSION_KEYS.map((k) => [k, true])) as Record<PermKey, boolean>,
  cashier: {
    till_sell: true, till_discount: false, sale_cancel: false, sale_return: false, sales_history: false,
    products_view: true, products_manage: false, stock_adjust: false, see_costs: false, purchases: false,
    customers: true, debts: true, expenses: false, cash_drawer: true, cash_history: false,
    reports: false, online_orders: true, online_manage: false, staff_manage: false, settings: false,
    repairs: false, flexy: true,
  },
  repair: {
    till_sell: false, till_discount: false, sale_cancel: false, sale_return: false, sales_history: true,
    products_view: true, products_manage: false, stock_adjust: false, see_costs: false, purchases: false,
    customers: true,
    // The code opens /debts, /orders, /reports and /stats to the repair role (the contract table said no): code wins.
    debts: true, expenses: true, cash_drawer: false, cash_history: false,
    reports: true, online_orders: true, online_manage: false, staff_manage: false, settings: false,
    repairs: true, flexy: false,
  },
};

export const isStaffBaseRole = (r: unknown): r is StaffBaseRole => r === "manager" || r === "cashier" || r === "repair";

/** What a gate needs to know about who is acting: `AuthUser` and `ActingStaff`-applied users both fit. */
export interface PermSubject {
  posRole?: string | null;
  staff?: { permissions?: Record<string, boolean> | null } | null;
}

/** Keep only known keys with boolean values (a staff row from an older / newer server may carry anything). */
export function cleanOverrides(raw: unknown): PermissionOverrides | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const out: PermissionOverrides = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) if (isPermKey(k) && typeof v === "boolean") out[k] = v;
  return out;
}

/** Effective value of one key for a role plus its stored overrides. */
export function effectiveFor(role: string | null | undefined, overrides: Record<string, boolean> | null | undefined, key: PermKey): boolean {
  if (role === "owner") return true;
  if (!isStaffBaseRole(role)) return false;
  const o = overrides?.[key];
  return typeof o === "boolean" ? o : ROLE_DEFAULTS[role][key];
}

/** Effective value for the signed-in person: owner always true, staff = override ?? role default, unknown / signed out = false. */
export function effective(user: PermSubject | null | undefined, key: PermKey): boolean {
  if (!user) return false;
  return effectiveFor(user.posRole, user.staff?.permissions, key);
}
export const can = effective;

/** The full effective set of a role plus overrides. */
export function effectiveSet(role: StaffBaseRole, overrides: Record<string, boolean> | null | undefined): Record<PermKey, boolean> {
  return Object.fromEntries(PERMISSION_KEYS.map((k) => [k, effectiveFor(role, overrides, k)])) as Record<PermKey, boolean>;
}

/** The overrides that turn a role's defaults into `set` (null when there are none). */
export function overridesFor(_role: StaffBaseRole, set: Record<PermKey, boolean>): PermissionOverrides | null {
  // Always the FULL explicit set, never only the differences from the role: the server derives its own role defaults
  // from its route gates and they are not identical to this app's (e.g. suppliers / purchases are open to cashiers on the
  // server). Sending every key makes what the owner sees on the switches exactly what the server enforces.
  const out: PermissionOverrides = {};
  for (const k of PERMISSION_KEYS) out[k] = !!set[k];
  return out;
}

export const countGranted = (role: StaffBaseRole, overrides: Record<string, boolean> | null | undefined) =>
  PERMISSION_KEYS.filter((k) => effectiveFor(role, overrides, k)).length;

// ---------------------------------------------------------------------------------------------------------------------
// Rules: what a page / menu entry needs.
// ---------------------------------------------------------------------------------------------------------------------

/** `null` = any signed-in person; "owner" = the owner only; a key; every key of `all`; at least one key of `any`. */
export type PermRule = null | "owner" | PermKey | { all: readonly PermKey[] } | { any: readonly PermKey[] };

export const ruleKeys = (rule: PermRule): PermKey[] => (rule === null || rule === "owner" ? [] : typeof rule === "string" ? [rule] : "all" in rule ? [...rule.all] : [...rule.any]);

export function ruleAllows(user: PermSubject | null | undefined, rule: PermRule): boolean {
  if (!user || !user.posRole) return false;
  if (user.posRole === "owner") return true;
  if (!isStaffBaseRole(user.posRole)) return false;
  if (rule === null) return true;
  if (rule === "owner") return false;
  if (typeof rule === "string") return effective(user, rule);
  if ("all" in rule) return rule.all.every((k) => effective(user, k));
  return rule.any.some((k) => effective(user, k));
}

/** Same, for a bare role (no overrides). */
export const ruleAllowsRole = (role: string | null | undefined, rule: PermRule) => ruleAllows({ posRole: role }, rule);

/** Rules that mean "the manager level of information": reports that show money. */
const MONEY_REPORTS: PermRule = { all: ["reports", "see_costs"] };

/**
 * Route gates by prefix, first match wins (more specific first). Mirrors `src/middleware.ts` before permissions existed.
 * Where a page is wider than one key (suppliers / settings), the rule is an `any`.
 */
export const ROUTE_RULES: { path: string; rule: PermRule }[] = [
  { path: "/stores", rule: "owner" },
  { path: "/blink-cash", rule: "owner" },
  { path: "/flexy/wallet", rule: "owner" },
  { path: "/earnings", rule: "owner" },
  { path: "/account", rule: "owner" },
  { path: "/dashboard", rule: MONEY_REPORTS },
  { path: "/pricing", rule: "online_manage" },
  { path: "/online", rule: "online_manage" },
  { path: "/notifications", rule: "online_manage" },
  { path: "/settings/profile", rule: null },
  { path: "/settings/sync/review", rule: "settings" },
  { path: "/settings/sync", rule: null },
  { path: "/settings/backup", rule: "owner" },
  { path: "/settings/offline", rule: "settings" },
  { path: "/settings/till", rule: "settings" },
  { path: "/settings/shortcuts", rule: null },
  { path: "/settings/users", rule: "staff_manage" },
  { path: "/inventory", rule: "products_view" },
  { path: "/product-discovery", rule: "products_view" },
  { path: "/pos", rule: { any: ["till_sell", "repairs"] } },
  { path: "/flexy", rule: "flexy" },
  { path: "/orders", rule: "online_orders" },
  { path: "/store", rule: "online_manage" },
  { path: "/packs/till", rule: "products_manage" },
  { path: "/packs", rule: "online_manage" },
  { path: "/strategy", rule: MONEY_REPORTS },
  { path: "/reports/history", rule: "sales_history" },
  // Invoices: the same people as the sales history (the till_sell staff make them from the sale; see the dialog).
  { path: "/invoices", rule: "sales_history" },
  { path: "/reports", rule: "reports" },
  { path: "/stats", rule: "reports" },
  { path: "/customers", rule: "customers" },
  { path: "/debts", rule: "debts" },
  { path: "/suppliers", rule: { any: ["purchases", "products_view"] } },
  { path: "/purchases/scan", rule: "purchases" },
  { path: "/purchases", rule: { any: ["purchases", "products_view"] } },
  { path: "/repairs", rule: "repairs" },
  { path: "/expenses", rule: "expenses" },
  { path: "/cash-sessions", rule: "cash_history" },
  { path: "/display", rule: null },
  { path: "/settings", rule: { any: ["settings", "repairs"] } },
  { path: "/income", rule: "expenses" },
  { path: "/zakat", rule: MONEY_REPORTS },
];

/** The rule of a path (same prefix matching as the middleware); `undefined` = no gate at all. */
export function ruleForPath(pathname: string): PermRule | undefined {
  return ROUTE_RULES.find((r) => pathname.startsWith(r.path))?.rule;
}

/** May this person open this path? Owner always; no gate = any signed-in role. */
export function mayOpen(user: PermSubject | null | undefined, pathname: string): boolean {
  if (!user?.posRole) return false;
  const rule = ruleForPath(pathname);
  return rule === undefined ? ruleAllows(user, null) : ruleAllows(user, rule);
}

/** Where a person lands after signing in / when they open a page they cannot: till, then orders, then products… */
export const START_PAGES = ["/pos", "/orders", "/inventory", "/customers", "/reports/history", "/repairs", "/expenses", "/stats", "/settings/profile"] as const;
export function startPageFor(user: PermSubject | null | undefined): string {
  return START_PAGES.find((p) => mayOpen(user, p)) ?? "/settings/profile";
}

// ---------------------------------------------------------------------------------------------------------------------
// Presets ("types of staff"): a base role + a title + a set of differences.
// ---------------------------------------------------------------------------------------------------------------------

export type PresetId = "manager" | "cashier" | "senior_cashier" | "stock_keeper" | "accountant" | "orders_clerk" | "repair" | "custom";
export interface StaffPreset {
  id: PresetId;
  role: StaffBaseRole;
  /** Stored as the staff title (by language); null = no title. */
  titles: { ar: string; fr: string; en: string } | null;
  /** Keys switched on / off relative to the base role's defaults. */
  add: readonly PermKey[];
  remove: readonly PermKey[];
}

export const PRESETS: readonly StaffPreset[] = [
  { id: "manager", role: "manager", titles: null, add: [], remove: [] },
  { id: "cashier", role: "cashier", titles: null, add: [], remove: [] },
  {
    id: "senior_cashier", role: "cashier", titles: { ar: "كاشير رئيسي", fr: "Caissier principal", en: "Senior cashier" },
    add: ["till_discount", "sale_return", "sales_history", "cash_history"], remove: [],
  },
  {
    id: "stock_keeper", role: "cashier", titles: { ar: "أمين مخزون", fr: "Magasinier", en: "Stock keeper" },
    add: ["products_manage", "stock_adjust", "purchases", "see_costs"], remove: ["till_sell", "debts", "cash_drawer", "online_orders", "flexy"],
  },
  {
    id: "accountant", role: "cashier", titles: { ar: "محاسب", fr: "Comptable", en: "Accountant" },
    add: ["sales_history", "see_costs", "expenses", "debts", "cash_history", "reports"], remove: ["till_sell", "cash_drawer", "flexy", "online_orders"],
  },
  {
    id: "orders_clerk", role: "cashier", titles: { ar: "مسؤول الطلبات", fr: "Préparateur de commandes", en: "Orders clerk" },
    add: ["online_orders"], remove: ["till_sell", "debts", "cash_drawer", "flexy"],
  },
  { id: "repair", role: "repair", titles: null, add: [], remove: [] },
  { id: "custom", role: "cashier", titles: null, add: [], remove: [] },
];

export const presetById = (id: PresetId): StaffPreset => PRESETS.find((p) => p.id === id) ?? PRESETS[PRESETS.length - 1];

/** The full set a preset grants. */
export function presetSet(id: PresetId): Record<PermKey, boolean> {
  const p = presetById(id);
  const set = { ...ROLE_DEFAULTS[p.role] };
  for (const k of p.add) set[k] = true;
  for (const k of p.remove) set[k] = false;
  return set;
}

/** The overrides to store for a preset (null for the three plain roles). */
export const presetOverrides = (id: PresetId): PermissionOverrides | null => overridesFor(presetById(id).role, presetSet(id));

export type TitleLang = "ar" | "fr" | "en";
export const presetTitle = (id: PresetId, lang: TitleLang): string | null => presetById(id).titles?.[lang] ?? null;

/** Which preset a stored role + title + overrides amounts to, else "custom". */
export function presetOf(staff: { role: string; title?: string | null; permissions?: Record<string, boolean> | null }): PresetId {
  if (!isStaffBaseRole(staff.role)) return "custom";
  const title = (staff.title ?? "").trim();
  const set = effectiveSet(staff.role, staff.permissions);
  for (const p of PRESETS) {
    if (p.id === "custom" || p.role !== staff.role) continue;
    const same = PERMISSION_KEYS.every((k) => presetSet(p.id)[k] === set[k]);
    if (!same) continue;
    if (p.titles === null ? title === "" : title === "" || Object.values(p.titles).includes(title)) return p.id;
  }
  return "custom";
}

/** Keys a manager-level grant should warn about. */
export const DANGEROUS_KEYS: readonly PermKey[] = ["staff_manage", "settings", "see_costs", "sale_cancel"];

/** Groups of the staff form, in display order. */
export const PERMISSION_GROUPS: { id: string; keys: readonly PermKey[] }[] = [
  { id: "till", keys: ["till_sell", "till_discount"] },
  { id: "sales", keys: ["sale_cancel", "sale_return", "sales_history"] },
  { id: "products", keys: ["products_view", "products_manage", "stock_adjust", "see_costs"] },
  { id: "purchases", keys: ["purchases"] },
  { id: "money", keys: ["customers", "debts", "expenses", "cash_drawer", "cash_history"] },
  { id: "online", keys: ["online_orders", "online_manage"] },
  { id: "reports", keys: ["reports"] },
  { id: "admin", keys: ["staff_manage", "settings"] },
  { id: "services", keys: ["repairs", "flexy"] },
];

// ---------------------------------------------------------------------------------------------------------------------
// Server-error reading.
// ---------------------------------------------------------------------------------------------------------------------

/** `pos_role_denied` answers carry the permission that was missing (new servers only). */
export const permissionFromDenied = (body: unknown): PermKey | null => {
  const p = (body as { permission?: unknown } | null | undefined)?.permission;
  return isPermKey(p) ? p : null;
};
