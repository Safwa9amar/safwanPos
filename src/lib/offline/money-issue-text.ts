/**
 * Review-item wording for the Stage 2 "daily money" kinds, as translation keys + values (the component
 * formats money and dates and translates), like `src/lib/sync-issue-text.ts`.
 *
 * Kept in its own module so the shared `sync-issue-text.ts` is not touched yet: its `issueText` is to
 * delegate to `moneyIssueText` for these kinds and add `href` / `keepMine` to its result (plan Task 15).
 */
export interface KeepMine {
  entity: string;
  id: string;
  fields: { field: string; mine: unknown; theirs: unknown }[];
}
export type LineVars = Record<string, string | number | null>;
export interface MoneyIssueText {
  key: string;
  receiptNo: string | null;
  saleId: string | null;
  /** A page to open for this item (a customer, an expense…), when there is one. */
  href: string | null;
  /** For an edit that clashed: the values "Keep mine" re-sends. */
  keepMine: KeepMine | null;
  lines: { key: string; vars: LineVars }[];
}

/** The kinds the server raises for the daily-money operations. */
export const MONEY_ISSUE_KINDS = new Set([
  "edit_conflict", "delete_skipped", "balance_negative", "writeoff_clamped", "writeoff_not_needed",
  "customer_merged", "customer_same_phone", "category_merged", "operation_refused",
]);

const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0));
const str = (v: unknown) => (typeof v === "string" ? v : "");
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

const MONEY_FIELDS = new Set(["amount", "credit_limit"]);
const DATE_FIELDS = new Set(["expense_date", "entry_date"]);
const BLOCKED = new Set(["email_taken", "name_taken", "category_missing"]);
const REASONS = new Set(["customer_not_found", "not_found", "category_not_found", "pos_role_denied", "unrecordable", "id_conflict", "invalid_payload", "depends_on_rejected", "depends_on_missing", "handler_failed", "unknown_kind", "till_unreadable"]);
const OP_GROUPS: [RegExp, string][] = [
  [/^customer\.payment\.void$/, "void"],
  [/^customer\.payment$/, "payment"],
  [/^customer\.writeoff$/, "writeoff"],
  [/^customer\./, "customer"],
  [/^expense\./, "expense"],
  [/^income\./, "income"],
  [/^finance_category\./, "category"],
];

function hrefFor(entity: string, id: string): string | null {
  if (!id) return null;
  if (entity === "customer") return `/customers/${id}`;
  if (entity === "expense") return `/expenses?expense=${id}`;
  if (entity === "income") return "/income";
  if (entity === "expense_category") return "/expenses";
  if (entity === "income_category") return "/income";
  return null;
}

/** The wording of a daily-money review item; null for every other kind. */
export function moneyIssueText(issue: { kind: string; details: Record<string, unknown> }): MoneyIssueText | null {
  if (!MONEY_ISSUE_KINDS.has(issue.kind)) return null;
  const d = issue.details ?? {};
  let lines: MoneyIssueText["lines"] = [];
  let href: string | null = null;
  let keepMine: KeepMine | null = null;

  if (issue.kind === "edit_conflict") {
    const entity = str(d.entity);
    const label = str(d.label);
    const fields = (Array.isArray(d.fields) ? d.fields : []).map(rec);
    href = hrefFor(entity, str(d.id));
    lines = fields.map((f): MoneyIssueText["lines"][number] => {
      const field = str(f.field);
      const reason = str(f.reason);
      if (reason) {
        return BLOCKED.has(reason)
          ? { key: `sync.review.line.blocked.${reason}`, vars: { label, field, mine: (f.mine ?? null) as string | number | null } }
          : { key: "sync.review.line.rejected", vars: { what: "sync.review.op.other", reason: "sync.review.reason.other" } };
      }
      const kind = MONEY_FIELDS.has(field) ? "money" : DATE_FIELDS.has(field) ? "date" : "text";
      const mine = f.mine_label ?? f.mine ?? null;
      const theirs = f.theirs_label ?? f.theirs ?? null;
      return { key: "sync.review.line.edit", vars: { label, field, kind, mine: mine as string | number | null, theirs: theirs as string | number | null } };
    });
    const redo = fields.filter((f) => !str(f.reason)).map((f) => ({ field: str(f.field), mine: f.mine, theirs: f.theirs }));
    keepMine = redo.length && str(d.id) ? { entity, id: str(d.id), fields: redo } : null;
  } else if (issue.kind === "delete_skipped") {
    href = hrefFor(str(d.entity), str(d.id));
    lines = [{ key: `sync.review.line.delete.${str(d.reason) || "changed"}`, vars: { label: str(d.label) } }];
  } else if (issue.kind === "balance_negative") {
    href = hrefFor("customer", str(d.customer_id));
    lines = [{ key: "sync.review.line.negative", vars: { name: str(d.name), balance: num(d.balance) } }];
  } else if (issue.kind === "writeoff_clamped") {
    href = hrefFor("customer", str(d.customer_id));
    lines = [{ key: "sync.review.line.clamped", vars: { name: str(d.name), asked: num(d.asked), applied: num(d.applied) } }];
  } else if (issue.kind === "writeoff_not_needed") {
    href = hrefFor("customer", str(d.customer_id));
    lines = [{ key: "sync.review.line.not_needed", vars: { name: str(d.name) } }];
  } else if (issue.kind === "customer_merged") {
    href = hrefFor("customer", str(d.customer_id));
    lines = [{ key: "sync.review.line.merged", vars: { name: str(d.name) } }];
  } else if (issue.kind === "customer_same_phone") {
    href = hrefFor("customer", str(d.customer_id));
    lines = [{ key: "sync.review.line.same_phone", vars: { name: str(d.name), other: str(d.other_name) } }];
  } else if (issue.kind === "category_merged") {
    lines = [{ key: "sync.review.line.category_merged", vars: { name: str(d.name) } }];
  } else if (issue.kind === "operation_refused") {
    // The server's one "refused" kind (`details`: op_kind, code, error + what was lost). Sales have their own wording in sync-issue-text.
    const group = OP_GROUPS.find(([re]) => re.test(str(d.op_kind)))?.[1];
    if (!group) return null;
    const code = str(d.code);
    const reason = REASONS.has(code) ? code : "other";
    const vars: LineVars = { what: `sync.review.op.${group}`, reason: `sync.review.reason.${reason}` };
    href = hrefFor("customer", str(d.customer_id));
    const hasAmount = typeof d.amount === "number";
    if (hasAmount && str(d.name)) lines = [{ key: "sync.review.line.rejected_for", vars: { ...vars, name: str(d.name), amount: d.amount as number } }];
    else if (hasAmount && str(d.text)) lines = [{ key: "sync.review.line.rejected_item", vars: { ...vars, text: str(d.text), amount: d.amount as number } }];
    else if (hasAmount) lines = [{ key: "sync.review.line.rejected_amount", vars: { ...vars, amount: d.amount as number } }];
    else lines = [{ key: "sync.review.line.rejected", vars }];
  }

  return { key: `sync.review.kind.${issue.kind}`, receiptNo: str(d.receipt_no) || null, saleId: str(d.sale_id) || null, href, keepMine, lines };
}

const MONEY_VARS = new Set(["charged", "catalog", "price", "debt", "balance", "limit", "asked", "applied", "amount"]);

/** Turns a line's raw values into what the sentence shows: money, dates, field and operation names. */
export function formatLineVars(vars: LineVars, f: { money: (n: number) => string; date: (iso: string) => string; t: (key: string) => string }): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(vars)) {
    if (k === "kind") continue;
    if (k === "field" && typeof v === "string") out[k] = f.t(`sync.review.field.${v}`);
    else if ((k === "what" || k === "reason" || (k === "error" && typeof v === "string" && v.startsWith("sync.review.reason."))) && typeof v === "string") out[k] = f.t(v);
    else if ((k === "mine" || k === "theirs") && (v === null || v === "")) out[k] = f.t("sync.review.empty_value");
    else if ((k === "mine" || k === "theirs") && vars.kind === "money") out[k] = f.money(Number(v));
    else if ((k === "mine" || k === "theirs") && vars.kind === "date" && typeof v === "string") out[k] = f.date(v);
    else if (MONEY_VARS.has(k) && typeof v === "number") out[k] = f.money(v);
    else out[k] = v ?? "";
  }
  return out;
}
