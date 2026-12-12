import { invoiceIssueText, isInvoiceIssue } from "@/lib/offline/invoice-issue-text";
import { formatSupplierLineVars, isSupplierIssue, supplierIssueText } from "@/lib/offline/supplier-issue-text";
import { catalogIssueText, formatCatalogLineVars } from "@/lib/offline/catalog-issue-text";
import { formatLineVars, moneyIssueText, type KeepMine, type LineVars } from "@/lib/offline/money-issue-text";

export { formatLineVars };

type LineFormat = Parameters<typeof formatLineVars>[1];
/** Formats one line's values: the stock lines (`catalog_*`) and the others name their fields differently. */
export function formatIssueLine(line: { key: string; vars: LineVars }, f: LineFormat): Record<string, string | number> {
  if (line.key === "sync.review.line.supplier_overpaid" || line.key === "sync.review.line.supplier_payment_conflict") return formatSupplierLineVars(line.vars, f);
  return line.key.startsWith("sync.review.line.catalog_") || line.key.startsWith("sync.review.line.supplier_") ? formatCatalogLineVars(line.vars, f) : formatLineVars(line.vars, f);
}
export type { KeepMine, LineVars };

/** What a review item says, as translation keys + values (the component formats money and translates). */
export interface IssueText {
  key: string;
  receiptNo: string | null;
  saleId: string | null;
  /** A page to open for this item (a customer, an expense…), when there is one. */
  href: string | null;
  /** For an edit that clashed: the values "Keep mine" re-sends. */
  keepMine: KeepMine | null;
  /** The thing's own name, when the wording has one (stock items). */
  title?: string | null;
  lines: { key: string; vars: LineVars }[];
}

const KNOWN = new Set(["price_differs", "product_deleted", "credit_limit_passed", "customer_missing", "receipt_renumbered", "late_offline", "operation_refused"]);
const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0));
const str = (v: unknown) => (typeof v === "string" ? v : "");

export function issueText(issue: { kind: string; details: Record<string, unknown> }): IssueText {
  // Invoices (a refused invoice.create / invoice.update).
  if (isInvoiceIssue(issue)) {
    const invoice = invoiceIssueText(issue);
    if (invoice) return invoice;
  }
  // Suppliers and purchases first: a supplier edit conflict and a refused purchase also look like catalog items.
  if (isSupplierIssue(issue)) {
    const supplier = supplierIssueText(issue);
    if (supplier) return supplier;
  }
  // Stock (products, categories, stock) has its own wording, but only for its own items: a refused sale or a
  // refused customer payment must keep the sales / money wording.
  const d0 = issue.details ?? {};
  const opKind = typeof d0.op_kind === "string" ? d0.op_kind : "";
  const stockRefusal = issue.kind === "operation_refused" && /^(product|category|stock)\./.test(opKind);
  const stockOther = ["rejected_op", "depends_on_rejected", "product_merged", "price_suggested"].includes(issue.kind);
  const stockEdit = issue.kind === "edit_conflict" && d0.entity === "product";
  if (stockRefusal || stockOther || stockEdit) {
    const stock = catalogIssueText(issue);
    if (stock) return stock;
  }
  // The daily-money kinds (and refused customer / finance operations) have their own wording.
  const money = moneyIssueText(issue);
  if (money) return money;
  const d = issue.details ?? {};
  const rows = Array.isArray(d.lines) ? (d.lines as Record<string, unknown>[]) : [];
  let lines: IssueText["lines"] = [];
  if (issue.kind === "price_differs") {
    lines = rows.map((l) => ({ key: "sync.review.line.price", vars: { title: str(l.title), charged: num(l.charged), catalog: num(l.catalog), quantity: num(l.quantity) } }));
  } else if (issue.kind === "product_deleted") {
    lines = rows.map((l) => ({ key: "sync.review.line.deleted", vars: { title: str(l.title), quantity: num(l.quantity), price: num(l.price) } }));
  } else if (issue.kind === "credit_limit_passed") {
    lines = [{ key: "sync.review.line.limit", vars: { debt: num(d.debt), balance: num(d.balance_after), limit: num(d.credit_limit) } }];
  } else if (issue.kind === "customer_missing") {
    lines = [{ key: "sync.review.line.customer", vars: { debt: num(d.debt) } }];
  } else if (issue.kind === "late_offline") {
    lines = [{ key: "sync.review.line.late", vars: { hours: num(d.hours_late) } }];
  } else if (issue.kind === "operation_refused") {
    const kind = str(d.op_kind);
    lines = [{ key: kind === "sale.create" ? "sync.review.line.refused_sale" : kind === "sale.cancel" ? "sync.review.line.refused_cancel" : "sync.review.line.refused_other", vars: { error: str(d.code) === "till_unreadable" ? "sync.review.reason.till_unreadable" : str(d.error), code: str(d.code) } }];
  }
  return {
    key: `sync.review.kind.${KNOWN.has(issue.kind) ? issue.kind : "unknown"}`,
    receiptNo: str(d.receipt_no) || null,
    saleId: str(d.sale_id) || null,
    href: null,
    keepMine: null,
    lines,
  };
}
