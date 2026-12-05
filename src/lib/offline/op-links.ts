import type { PendingOpLike } from "@/lib/offline/stock-types";
import { SUPPLIER_OP_LINKS } from "@/lib/offline/supplier-op-links";

/**
 * What each operation kind touches, so the queue can order and undo it:
 *  creates    ids it brings into existence (others may depend on them)
 *  refs       ids it needs to exist / changes (it depends on whoever creates them; a pull leaves them alone while waiting)
 *  movements  the stock movements it will make for a product (shown as "waiting" in the stock history)
 * Shared with Stage 2 and 3B: add your kinds here.
 */
export interface OpLink {
  creates?: (payload: any) => string[]; // eslint-disable-line @typescript-eslint/no-explicit-any
  refs?: (payload: any) => string[]; // eslint-disable-line @typescript-eslint/no-explicit-any
  movements?: (payload: any, productId: string) => { qty: number; reason: string; sub_reason: string | null; note: string | null }[]; // eslint-disable-line @typescript-eslint/no-explicit-any
}

const one = (v: unknown): string[] => (typeof v === "string" && v ? [v] : []);

const CATALOG_LINKS: Record<string, OpLink> = {
  "product.create": { creates: (p) => one(p?.product_id) },
  "product.update": { refs: (p) => one(p?.product_id) },
  "product.delete": { refs: (p) => one(p?.product_id) },
  "stock.adjust": {
    refs: (p) => one(p?.product_id),
    movements: (p, productId) =>
      p?.product_id === productId
        ? [{ qty: p.direction === "in" ? p.qty : -p.qty, reason: p.direction === "in" ? "adjustment_in" : "adjustment_out", sub_reason: p.sub_reason ?? null, note: p.note ?? null }]
        : [],
  },
};

/** The catalog (3A) links and the supplier / purchase (3B) ones. */
export const OP_LINKS: Record<string, OpLink> = { ...CATALOG_LINKS, ...SUPPLIER_OP_LINKS };

export const opCreates = (kind: string, payload: unknown): string[] => OP_LINKS[kind]?.creates?.(payload) ?? [];
export const opRefs = (kind: string, payload: unknown): string[] => OP_LINKS[kind]?.refs?.(payload) ?? [];
export const opMovements = (kind: string, payload: unknown, productId: string) => OP_LINKS[kind]?.movements?.(payload, productId) ?? [];

/**
 * The `needs` of an operation about to be queued: the waiting operations (oldest first) that create an id
 * it uses. Settled operations are not passed in, so they are never a dependency.
 */
export function computeNeeds(waiting: PendingOpLike[], kind: string, payload: unknown): string[] {
  const refs = opRefs(kind, payload);
  if (!refs.length) return [];
  return capNeeds(waiting.filter((o) => opCreates(o.kind, o.payload).some((id) => refs.includes(id))).map((o) => o.opId));
}

/**
 * The server accepts at most this many `needs` per operation (pos-sync validator: `needs: ...max(100)`); more makes
 * it answer HTTP 400 for the whole push batch. An operation that references more than that (a purchase order with
 * hundreds of products made offline) keeps the most recent ones: the earliest creates were queued first, so they
 * are settled first, and the server refuses a dependent when ANY need failed, so the nearest dependencies matter most.
 */
export const MAX_NEEDS = 100;
export const capNeeds = (needs: string[]): string[] => (needs.length > MAX_NEEDS ? needs.slice(-MAX_NEEDS) : needs);

/** The operation kinds that bring ids into existence: the only ones another operation can depend on. */
export const CREATE_KINDS: string[] = Object.entries(OP_LINKS)
  .filter(([, l]) => l.creates)
  .map(([k]) => k);
