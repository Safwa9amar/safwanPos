import { formatCatalogLineVars, type CatalogIssueText, type LineVars } from "@/lib/offline/catalog-issue-text";

/*
 * Review-item wording for the Stage 3B supplier and purchase kinds, as translation keys + values, in the same
 * shape as `catalog-issue-text.ts` (3A) and `money-issue-text.ts` (Stage 2): `{ key, receiptNo, saleId, href,
 * keepMine, title, lines }`. Kept in its own module so the shared `sync-issue-text.ts` is not touched yet: its
 * `issueText` is to try `supplierIssueText(issue)` (when `isSupplierIssue`) BEFORE `catalogIssueText`, because a
 * supplier edit conflict is claimed by both. Lines reuse 3A's keys where the sentence is the same
 * (`catalog_edit`, `catalog_refused`, `catalog_depends`); the rest are `supplier_*` / `sfield` / `op` / `reason`.
 *
 * The server contract (blink-server): rejections are `operation_refused` with `{group, op_kind, code, error,
 * arg?, entity_id?, title?}`; dependents `depends_on_rejected`; edit clashes `edit_conflict {entity: "supplier",
 * entity_id, title, fields:[{field, base, mine, theirs}]}`; a merged duplicate `supplier_merged`; paying more
 * than was owed `supplier_overpaid {entity_id, name, balance}`.
 */

const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0));
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

/** This stage's operation kinds. */
const SUPPLIER_OPS = [
  "supplier.create", "supplier.update", "supplier.delete", "supplier.payment.create", "supplier.payment.update", "supplier.payment.delete",
  "po.create", "po.receive", "po.delete", "directPurchase.create", "directPurchase.delete",
] as const;
/** The earlier stage's kinds a purchase can depend on (their `sync.review.op.*` keys belong to 3A). */
const CATALOG_OPS = ["product.create", "product.update", "product.delete", "stock.adjust", "category.save", "category.delete"];
const OPS = new Set<string>(SUPPLIER_OPS);
const KNOWN_OPS = new Set<string>([...SUPPLIER_OPS, ...CATALOG_OPS]);

/** Reasons this stage adds (new keys). */
const SUPPLIER_REASONS = [
  "supplier_not_found", "payment_not_found", "po_not_found", "po_not_pending", "po_has_received", "po_cancelled", "over_receive", "supplier_in_use",
  "stock_too_low", "item_not_found", "purchase_not_found", "nothing_to_receive", "invalid_amount", "invalid_item", "empty_order", "batch_already_used",
  "create_failed", "update_failed",
] as const;
/** Reasons 3A already words (their keys are not repeated here). */
const SHARED_REASONS = ["product_not_found", "changed_since", "invalid_payload", "depends_on_rejected", "depends_on_missing", "till_unreadable"];
const REASONS = new Set<string>([...SUPPLIER_REASONS, ...SHARED_REASONS]);

export const SUPPLIER_FIELD_KEYS = [
  "name", "contact_name", "email", "phone", "address", "tax_id", "category", "payment_terms", "delivery_schedule", "communication_channel",
  "status", "logo_url", "contract_start_date", "contract_end_date", "monthly_supply_quota", "quality_rating", "notes",
] as const;
const DATE_FIELDS = new Set(["contract_start_date", "contract_end_date"]);

/** Every NEW translation key this module can return (the shared 3A ones are not repeated), for the locale check. */
export const SUPPLIER_ISSUE_KEYS: readonly string[] = [
  "sync.review.kind.supplier_overpaid",
  "sync.review.kind.supplier_merged",
  "sync.review.line.supplier_overpaid",
  "sync.review.line.supplier_merged",
  "sync.review.line.supplier_arg",
  "sync.review.line.supplier_payment_conflict",
  "sync.review.sfield.amount",
  ...SUPPLIER_OPS.map((k) => `sync.review.op.${k}`),
  ...SUPPLIER_REASONS.map((c) => `sync.review.reason.${c}`),
  ...SUPPLIER_FIELD_KEYS.map((f) => `sync.review.sfield.${f}`),
];

const opKey = (kind: unknown) => `sync.review.op.${KNOWN_OPS.has(str(kind)) ? str(kind) : "other"}`;
const reasonKey = (code: unknown) => `sync.review.reason.${REASONS.has(str(code)) ? str(code) : "other"}`;
const opOf = (d: Record<string, unknown>) => str(d.op_kind ?? d.own_kind);

/** True when this module words the item (so the caller uses it, and BEFORE `catalogIssueText`, which also claims supplier edit conflicts). */
export function isSupplierIssue(issue: { kind: string; details: Record<string, unknown> }): boolean {
  const d = issue.details ?? {};
  switch (issue.kind) {
    case "supplier_overpaid":
    case "supplier_merged":
      return true;
    case "edit_conflict":
      return str(d.entity) === "supplier" || str(d.entity) === "supplier_payment";
    case "operation_refused":
    case "rejected_op":
    case "depends_on_rejected":
      return OPS.has(opOf(d));
    default:
      return false;
  }
}

/** The page most useful for a refused operation. */
function refusalHref(op: string, d: Record<string, unknown>): string {
  if (op.startsWith("directPurchase.")) return "/purchases";
  if (op.startsWith("po.")) return str(d.supplier_id) ? `/suppliers/${str(d.supplier_id)}` : "/suppliers";
  // A payment's create names its supplier; an edit or delete only names the payment.
  if (op === "supplier.payment.create" || op === "supplier.create" || op === "supplier.update" || op === "supplier.delete") return str(d.entity_id) ? `/suppliers/${str(d.entity_id)}` : "/suppliers";
  return "/suppliers";
}

/** The wording of a supplier / purchase review item; null for every other kind. */
export function supplierIssueText(issue: { kind: string; details: Record<string, unknown> }): CatalogIssueText | null {
  if (!isSupplierIssue(issue)) return null;
  const d = issue.details ?? {};
  let lines: CatalogIssueText["lines"] = [];
  let href: string | null = null;
  let keepMine: CatalogIssueText["keepMine"] = null;
  let kindKey = issue.kind;
  const title: string | null = str(d.title) || str(d.name) || null;

  if (issue.kind === "supplier_overpaid") {
    href = str(d.entity_id) ? `/suppliers/${str(d.entity_id)}` : "/suppliers";
    lines = [{ key: "sync.review.line.supplier_overpaid", vars: { name: str(d.name), balance: num(d.balance) } }];
  } else if (issue.kind === "supplier_merged") {
    href = str(d.entity_id) ? `/suppliers/${str(d.entity_id)}` : "/suppliers";
    lines = [{ key: "sync.review.line.supplier_merged", vars: { name: str(d.name), existing: str(d.existing_name) } }];
  } else if (issue.kind === "edit_conflict" && str(d.entity) === "supplier_payment") {
    // The server held the WHOLE edit (amount and notes are saved together): nothing of it was applied, and there is no "Keep mine".
    const fields = (Array.isArray(d.fields) ? d.fields : []).map(rec);
    href = "/suppliers";
    lines = fields.map((f): CatalogIssueText["lines"][number] => ({
      key: "sync.review.line.supplier_payment_conflict",
      vars: { title: title ?? "", field: `sync.review.sfield.${str(f.field)}`, kind: str(f.field) === "amount" ? "money" : "text", base: (f.base ?? null) as LineVars[string], theirs: (f.theirs ?? null) as LineVars[string] },
    }));
  } else if (issue.kind === "edit_conflict") {
    const id = str(d.entity_id);
    const fields = (Array.isArray(d.fields) ? d.fields : []).map(rec);
    href = id ? `/suppliers/${id}` : "/suppliers";
    lines = fields.map((f): CatalogIssueText["lines"][number] => ({
      key: "sync.review.line.catalog_edit",
      vars: {
        title: title ?? "", field: `sync.review.sfield.${str(f.field)}`, kind: DATE_FIELDS.has(str(f.field)) ? "date" : "text",
        mine: (f.mine ?? null) as LineVars[string], theirs: (f.theirs ?? null) as LineVars[string],
      },
    }));
    const redo = fields.map((f) => ({ field: str(f.field), mine: f.mine, theirs: f.theirs }));
    keepMine = redo.length && id ? { entity: "supplier", id, fields: redo } : null;
  } else if (issue.kind === "operation_refused" || issue.kind === "rejected_op") {
    kindKey = "operation_refused";
    href = refusalHref(opOf(d), d);
    lines = [{ key: "sync.review.line.catalog_refused", vars: { what: opKey(opOf(d)), reason: reasonKey(d.code) } }];
    if (str(d.arg)) lines.push({ key: "sync.review.line.supplier_arg", vars: { arg: str(d.arg) } });
  } else if (issue.kind === "depends_on_rejected") {
    href = refusalHref(opOf(d), d);
    lines = [{ key: "sync.review.line.catalog_depends", vars: { what: opKey(opOf(d)), root: opKey(d.root_kind) } }];
  }

  return { key: `sync.review.kind.${kindKey}`, receiptNo: null, saleId: null, title, href, keepMine, lines };
}

/** Turns a line's raw values into what the sentence shows: the balance as money, the rest as the shared formatter does. */
export function formatSupplierLineVars(vars: LineVars, f: { money: (n: number) => string; date: (iso: string) => string; t: (key: string) => string }): Record<string, string | number> {
  const { balance, base, ...rest } = vars;
  const out = formatCatalogLineVars(rest, f);
  // The value the till believed (payment edits): shown the way "mine" is.
  if (base !== undefined) out.base = formatCatalogLineVars({ kind: rest.kind ?? null, mine: base }, f).mine;
  if (balance !== undefined) out.balance = f.money(Number(balance));
  return out;
}
