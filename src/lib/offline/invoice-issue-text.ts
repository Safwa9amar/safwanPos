import type { CatalogIssueText } from "@/lib/offline/catalog-issue-text";

/*
 * Review-item wording for a refused `invoice.create` / `invoice.update`: the same shape as the supplier and catalog kinds
 * (`sync.review.line.catalog_refused` with `what` and `reason` as translation keys). The server answers
 * `operation_refused` with `{op_kind, code, error, ...}`; a dependent of a refused sale arrives as `depends_on_rejected`.
 */

const str = (v: unknown) => (typeof v === "string" ? v : "");

export const INVOICE_OPS = ["invoice.create", "invoice.update"] as const;
const OPS = new Set<string>(INVOICE_OPS);

/** Reasons this module adds (the shared `invalid_payload`, `pos_role_denied`, `depends_on_rejected` already have keys). */
export const INVOICE_REASONS = ["sale_not_found", "sale_already_invoiced", "invoice_number_taken", "invoice_id_taken", "invoice_not_found"] as const;
const SHARED_REASONS = ["invalid_payload", "pos_role_denied", "depends_on_rejected", "depends_on_missing", "till_unreadable"];
const REASONS = new Set<string>([...INVOICE_REASONS, ...SHARED_REASONS]);

/** Every NEW translation key this module can return, for the locale check. */
export const INVOICE_ISSUE_KEYS: readonly string[] = [
  ...INVOICE_OPS.map((k) => `sync.review.op.${k}`),
  ...INVOICE_REASONS.map((c) => `sync.review.reason.${c}`),
];

export function isInvoiceIssue(issue: { kind: string; details: Record<string, unknown> }): boolean {
  const d = issue.details ?? {};
  return ["operation_refused", "rejected_op", "depends_on_rejected"].includes(issue.kind) && OPS.has(str(d.op_kind ?? d.own_kind));
}

export function invoiceIssueText(issue: { kind: string; details: Record<string, unknown> }): CatalogIssueText | null {
  if (!isInvoiceIssue(issue)) return null;
  const d = issue.details ?? {};
  const op = str(d.op_kind ?? d.own_kind);
  const code = str(d.code);
  const lines: CatalogIssueText["lines"] =
    issue.kind === "depends_on_rejected"
      ? [{ key: "sync.review.line.catalog_depends", vars: { what: `sync.review.op.${op}`, root: `sync.review.op.${OPS.has(str(d.root_kind)) ? str(d.root_kind) : "other"}` } }]
      : [{ key: "sync.review.line.catalog_refused", vars: { what: `sync.review.op.${op}`, reason: `sync.review.reason.${REASONS.has(code) ? code : "other"}` } }];
  return {
    key: "sync.review.kind.operation_refused",
    receiptNo: str(d.receipt_no) || null,
    saleId: str(d.sale_id) || null,
    title: str(d.number) || str(d.title) || null,
    href: "/invoices",
    keepMine: null,
    lines,
  };
}
