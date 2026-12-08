import type { PosLocalDb } from "@/lib/offline/db";
import { canSee, type Actor } from "@/lib/offline/roles";

export type Translate = (key: string, opts?: Record<string, unknown>) => string;

/** What a write function needs to know about the till and the person at it. */
export interface WriteCtx {
  db: PosLocalDb;
  /** Who is unlocked on the till (null = the owner). Sent with every operation. */
  staffId: string | null;
  /** Shown as "recorded by". */
  userName: string;
  /** Who is acting: role + stored permissions (a bare role string means that role's defaults). */
  role: Actor;
  t: Translate;
  now?: () => Date;
}

export const clockOf = (ctx: WriteCtx): (() => Date) => ctx.now ?? (() => new Date());

/** May forgive debt, void a payment and use the finance screens (owner, manager, repair by default: the `expenses` permission). */
export const isOwnerLike = (role: Actor) => canSee(role, "perm:expenses");
/** Deleting an expense is for the owner and managers by default (`expenses` + `see_costs`), as on the server. */
export const isOwnerOrManager = (role: Actor) => canSee(role, "perm:all:expenses,see_costs");

export const blank = (v: string | null | undefined): string | null => {
  const s = (v ?? "").trim();
  return s === "" ? null : s;
};
