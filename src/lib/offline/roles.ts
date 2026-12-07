import type { PosRole } from "@/lib/blink/types/core";

/**
 * The role model, as the app uses it. Roles: `owner` (the signed-in merchant, no staff claim) and the staff roles
 * `manager`, `cashier`, `repair`. The owner passes every gate (middleware: `role !== "owner" && !roles.includes(role)`).
 *
 * Access groups, named after the middleware's constants (`src/middleware.ts`):
 *   owner         OWNER         owner only (/stores, /blink-cash, /flexy/wallet, /earnings, /account, /settings/backup)
 *   admin         ADMIN         owner + manager (/dashboard, /pricing, /notifications, /settings/users, /settings/offline, /settings/till, /cash-sessions, /store, /packs, /packs/till, /strategy, /zakat, /purchases/scan)
 *   admin_repair  ADMIN_REPAIR  owner + manager + repair (/reports, /stats, /repairs, /expenses, /income, /settings)
 *   all           ALL           every role (/pos, /inventory, /customers, /debts, /suppliers, /purchases, /orders, /product-discovery, /settings/sync, /settings/profile)
 * `/flexy` is the one odd gate: owner + manager + cashier (use an explicit role array).
 */
export type AccessGroup = "owner" | "admin" | "admin_repair" | "all";
/** Who may see something: a named group, or an explicit list of roles (the owner is always allowed). */
export type Access = AccessGroup | PosRole[];

export const ROLE_GROUPS: Record<AccessGroup, readonly PosRole[]> = {
  owner: ["owner"],
  admin: ["owner", "manager"],
  admin_repair: ["owner", "manager", "repair"],
  all: ["owner", "manager", "cashier", "repair"],
};

export const isPosRole = (r: unknown): r is PosRole => r === "owner" || r === "manager" || r === "cashier" || r === "repair";

/** Roles an access value stands for. */
export const rolesOf = (access: Access): readonly PosRole[] => (typeof access === "string" ? (ROLE_GROUPS[access] ?? []) : access);

/** May `role` see something with this access? Unknown / signed-out (null) = no. The owner always may. */
export function canSee(role: string | null | undefined, access: Access | string | null | undefined): boolean {
  if (!isPosRole(role)) return false;
  if (role === "owner") return true;
  if (access === null || access === undefined) return false;
  return (rolesOf(access as Access) as readonly string[]).includes(role);
}

/**
 * The route gates of `src/middleware.ts`, mirrored for the browser (the middleware does not run offline).
 * Order matters like in the middleware: first prefix match wins, so a more specific path comes first.
 * A contract test (`__tests__/roles.contract.test.ts`) reads the middleware source and fails when this table drifts.
 */
export const ROUTE_ACCESS: { path: string; roles: PosRole[] }[] = [
  { path: "/stores", roles: ["owner"] },
  { path: "/blink-cash", roles: ["owner"] },
  { path: "/flexy/wallet", roles: ["owner"] },
  { path: "/earnings", roles: ["owner"] },
  { path: "/account", roles: ["owner"] },
  { path: "/dashboard", roles: ["owner", "manager"] },
  { path: "/pricing", roles: ["owner", "manager"] },
  { path: "/online", roles: ["owner", "manager"] },
  { path: "/notifications", roles: ["owner", "manager"] },
  { path: "/settings/profile", roles: ["owner", "manager", "cashier", "repair"] },
  { path: "/settings/sync/review", roles: ["owner", "manager"] },
  { path: "/settings/sync", roles: ["owner", "manager", "cashier", "repair"] },
  { path: "/settings/backup", roles: ["owner"] },
  { path: "/settings/offline", roles: ["owner", "manager"] },
  { path: "/settings/till", roles: ["owner", "manager"] },
  { path: "/settings/shortcuts", roles: ["owner", "manager", "cashier", "repair"] },
  { path: "/settings/users", roles: ["owner", "manager"] },
  { path: "/inventory", roles: ["owner", "manager", "cashier", "repair"] },
  { path: "/product-discovery", roles: ["owner", "manager", "cashier", "repair"] },
  { path: "/pos", roles: ["owner", "manager", "cashier", "repair"] },
  { path: "/flexy", roles: ["owner", "manager", "cashier"] },
  { path: "/orders", roles: ["owner", "manager", "cashier", "repair"] },
  { path: "/store", roles: ["owner", "manager"] },
  { path: "/packs/till", roles: ["owner", "manager"] },
  { path: "/packs", roles: ["owner", "manager"] },
  { path: "/strategy", roles: ["owner", "manager"] },
  { path: "/reports", roles: ["owner", "manager", "repair"] },
  { path: "/stats", roles: ["owner", "manager", "repair"] },
  { path: "/customers", roles: ["owner", "manager", "cashier", "repair"] },
  { path: "/debts", roles: ["owner", "manager", "cashier", "repair"] },
  { path: "/suppliers", roles: ["owner", "manager", "cashier", "repair"] },
  { path: "/purchases/scan", roles: ["owner", "manager"] },
  { path: "/purchases", roles: ["owner", "manager", "cashier", "repair"] },
  { path: "/repairs", roles: ["owner", "manager", "repair"] },
  { path: "/expenses", roles: ["owner", "manager", "repair"] },
  { path: "/cash-sessions", roles: ["owner", "manager"] },
  { path: "/display", roles: ["owner", "manager", "cashier", "repair"] },
  { path: "/settings", roles: ["owner", "manager", "repair"] },
  { path: "/income", roles: ["owner", "manager", "repair"] },
  { path: "/zakat", roles: ["owner", "manager"] },
];

/** Roles the middleware lets onto this path; null = no gate (any signed-in role). Same prefix matching as the middleware. */
export function rolesForPath(pathname: string): PosRole[] | null {
  return ROUTE_ACCESS.find((r) => pathname.startsWith(r.path))?.roles ?? null;
}

/** May this role open this path? Mirrors the middleware (owner always; no gate = yes). */
export function roleMayOpen(role: string | null | undefined, pathname: string): boolean {
  if (!isPosRole(role)) return false;
  if (role === "owner") return true;
  const roles = rolesForPath(pathname);
  return roles === null || roles.includes(role);
}
