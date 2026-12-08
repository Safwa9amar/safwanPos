import type { PosRole } from "@/lib/blink/types/core";
import { isPermKey, mayOpen, ruleAllows, ruleAllowsRole, ruleForPath, ROUTE_RULES, type PermKey, type PermRule, type PermSubject } from "@/lib/permissions";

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
export type Access = AccessGroup | PosRole[] | PermAccess;
/** A permission rule written as a string, so it can be stored with a snapshot / queued call: `perm:key`, `perm:all:a,b`, `perm:any:a,b`. */
export type PermAccess = `perm:${string}`;

/** Who is acting: a bare role (defaults only) or a user / acting staff carrying overrides. */
export type Actor = string | PermSubject | null | undefined;
const subjectOf = (actor: Actor): PermSubject | null => (typeof actor === "string" ? { posRole: actor } : actor ?? null);
/** A stable string for effects that must re-run when the role OR the overrides change. */
export function actorKey(actor: Actor): string {
  const s = subjectOf(actor);
  if (!s?.posRole) return "";
  const p = s.staff?.permissions;
  return p ? `${s.posRole}:${Object.keys(p).sort().map((k) => `${k}=${p[k] ? 1 : 0}`).join(",")}` : s.posRole;
}

/** The string form of a rule, for `minRole`. */
export function permAccess(rule: PermRule): Access {
  if (rule === null) return "all";
  if (rule === "owner") return "owner";
  if (typeof rule === "string") return `perm:${rule}`;
  return "all" in rule ? `perm:all:${rule.all.join(",")}` : `perm:any:${rule.any.join(",")}`;
}
/** Parse `perm:…` back to a rule (null when malformed). */
export function parsePermAccess(access: string): PermRule | undefined {
  if (!access.startsWith("perm:")) return undefined;
  const body = access.slice(5);
  const m = /^(all|any):(.*)$/.exec(body);
  const keys = (m ? m[2] : body).split(",").filter(isPermKey) as PermKey[];
  if (!keys.length || keys.length !== (m ? m[2] : body).split(",").length) return undefined;
  return m ? (m[1] === "all" ? { all: keys } : { any: keys }) : keys[0];
}

export const ROLE_GROUPS: Record<AccessGroup, readonly PosRole[]> = {
  owner: ["owner"],
  admin: ["owner", "manager"],
  admin_repair: ["owner", "manager", "repair"],
  all: ["owner", "manager", "cashier", "repair"],
};

export const isPosRole = (r: unknown): r is PosRole => r === "owner" || r === "manager" || r === "cashier" || r === "repair";

/** Roles an access value stands for. */
export const rolesOf = (access: Access): readonly PosRole[] => (typeof access === "string" ? (ROLE_GROUPS[access as AccessGroup] ?? []) : access);

/** May the actor see something with this access? Unknown / signed-out (null) = no. The owner always may. */
export function canSee(actor: Actor, access: Access | string | null | undefined): boolean {
  const subject = subjectOf(actor);
  if (!subject || !isPosRole(subject.posRole)) return false;
  if (subject.posRole === "owner") return true;
  if (access === null || access === undefined) return false;
  if (typeof access === "string" && access.startsWith("perm:")) {
    const rule = parsePermAccess(access);
    return rule === undefined ? false : ruleAllows(subject, rule);
  }
  return (rolesOf(access as Access) as readonly string[]).includes(subject.posRole);
}

/** May this actor open this path? Mirrors the middleware (owner always; no gate = yes). */
export function roleMayOpen(actor: Actor, pathname: string): boolean {
  return mayOpen(subjectOf(actor), pathname);
}

/** The roles (with their default permissions) a path lets in; null = no gate. Kept for tests and role-only callers. */
export function rolesForPath(pathname: string): PosRole[] | null {
  const rule = ruleForPath(pathname);
  if (rule === undefined) return null;
  return (ROLE_GROUPS.all as PosRole[]).filter((r) => r === "owner" || ruleAllowsRole(r, rule));
}

/** The route gates as role lists (what each role gets with no overrides), derived from `ROUTE_RULES`. Same order as the middleware matches. */
export const ROUTE_ACCESS: { path: string; roles: PosRole[] }[] = ROUTE_RULES.map((r) => ({
  path: r.path,
  roles: (ROLE_GROUPS.all as PosRole[]).filter((role) => role === "owner" || ruleAllowsRole(role, r.rule)),
}));
