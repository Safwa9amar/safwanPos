import type {
  ApiRequiredAction,
  RequiredActionKind,
  RequiredActionSeverity,
  RequiredActionStatus,
} from "@/lib/blink/types/store";

/*
 * View model + routing for the merchant's Required Actions (GET
 * /merchant/required-actions), ported from the Blink app
 * (hooks/merchant-required-actions.ts). Pure.
 */

export interface RequiredActionDocument {
  key: string;
  reason: string | null;
}

export interface RequiredActionView {
  id: string;
  kind: RequiredActionKind;
  severity: RequiredActionSeverity;
  status: RequiredActionStatus;
  storeId: string | null;
  storeName: string | null;
  missing: string[];
  documents: RequiredActionDocument[];
  count: number;
  note: string | null;
  amount: number;
}

function toDocuments(docs: unknown): RequiredActionDocument[] {
  if (!Array.isArray(docs)) return [];
  const out: RequiredActionDocument[] = [];
  for (const d of docs) {
    if (typeof d === "string") {
      if (d) out.push({ key: d, reason: null });
    } else if (d && typeof d === "object" && typeof (d as { key?: unknown }).key === "string") {
      const { key, reason } = d as { key: string; reason?: unknown };
      out.push({ key, reason: typeof reason === "string" ? reason.trim() || null : null });
    }
  }
  return out;
}

export function toRequiredAction(a: ApiRequiredAction): RequiredActionView {
  return {
    id: a.id,
    kind: a.kind,
    severity: a.severity,
    status: a.status,
    storeId: a.store_id ?? null,
    storeName: a.params?.store_name?.trim() || null,
    missing: a.params?.missing ?? [],
    documents: toDocuments(a.params?.documents),
    count: a.params?.count ?? 0,
    note: a.params?.note?.trim() || null,
    amount: a.params?.amount ?? 0,
  };
}

export const SEVERITY_ORDER: readonly RequiredActionSeverity[] = ["blocking", "warning", "info"];

export interface RequiredActionGroup {
  severity: RequiredActionSeverity;
  actions: RequiredActionView[];
}

/** Non-empty groups, blocking first; the server's order is kept inside a group. */
export function groupBySeverity(actions: readonly RequiredActionView[]): RequiredActionGroup[] {
  return SEVERITY_ORDER.map((severity) => ({
    severity,
    actions: actions.filter((a) => a.severity === severity),
  })).filter((g) => g.actions.length > 0);
}

export type StoreTab = "overview" | "hours" | "delivery" | "documents";
export const STORE_TABS: readonly StoreTab[] = ["overview", "hours", "delivery", "documents"];

export function parseStoreTab(value: string | string[] | undefined): StoreTab {
  const v = Array.isArray(value) ? value[0] : value;
  return (STORE_TABS as readonly string[]).includes(v ?? "") ? (v as StoreTab) : "overview";
}

/** Where the POS fixes an action: a POS page, or the Blink app only. */
export type RequiredActionTarget = { href: string } | { app: true };

export function requiredActionTarget(a: Pick<RequiredActionView, "kind">): RequiredActionTarget | null {
  switch (a.kind) {
    case "store_under_review":
    case "store_rejected":
      return { href: "/store?tab=overview" };
    case "store_documents_missing":
    case "store_documents_rejected":
    case "store_documents_pending":
      return { href: "/store?tab=documents" };
    case "hours_not_set":
      return { href: "/store?tab=hours" };
    case "no_products":
    case "products_rejected":
    case "price_suggestions_rejected":
      return { href: "/inventory" };
    case "packs_rejected":
      return { href: "/packs" };
    // Blink Cash (PIN, dues) lives in the Blink app only.
    case "pin_not_set":
    case "dues_outstanding":
      return { app: true };
    default:
      return null;
  }
}

/** i18n key suffix per document key (store.docs.*). */
export const DOC_LABEL_KEY: Record<string, string> = {
  commercial_register_front: "register_front",
  commercial_register_back: "register_back",
  commercial_register_front_url: "register_front",
  commercial_register_back_url: "register_back",
  nif: "nif",
  nis: "nis",
};
