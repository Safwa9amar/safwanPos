/**
 * Review-item wording for the Stage 3A stock kinds, as translation keys + values (the component formats
 * money and dates and translates), in the same shape as `money-issue-text.ts` (Stage 2): `href` for a link
 * to the thing, `keepMine` for an edit that clashed.
 *
 * Kept in its own module so the shared `sync-issue-text.ts` is not touched yet: its `issueText` is to try
 * `catalogIssueText(issue)` first (when `isCatalogIssue`) and add `href` / `keepMine` / `title` to its result
 * (plan Task A13). Line keys are namespaced `catalog_*` so they cannot clash with the Stage 2 ones.
 */
export interface KeepMine {
  entity: string;
  id: string;
  fields: { field: string; mine: unknown; theirs: unknown }[];
}
export type LineVars = Record<string, string | number | null>;
export interface CatalogIssueText {
  key: string;
  receiptNo: string | null;
  saleId: string | null;
  /** The thing's own name, when there is one (shown in bold next to the kind). */
  title: string | null;
  href: string | null;
  keepMine: KeepMine | null;
  lines: { key: string; vars: LineVars }[];
}

/** The kinds the server raises for products, categories and stock (and the dependency refusal shared with 3B). */
export const CATALOG_ISSUE_KINDS = new Set(["edit_conflict", "operation_refused", "rejected_op", "depends_on_rejected", "product_merged", "price_suggested"]);

const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0));
const str = (v: unknown) => (typeof v === "string" ? v : "");
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

const MONEY_FIELDS = new Set(["pos_price", "online_price", "cost_price", "pack_price", "price_2", "price_3"]);
const DATE_FIELDS = new Set(["production_date", "expiry_date"]);
const OPS = new Set(["product.create", "product.update", "product.delete", "stock.adjust", "category.save", "category.delete"]);
const REASONS = new Set(["product_not_found", "category_not_found", "pos_role_denied", "barcode_taken", "changed_since", "invalid_payload", "invalid_quantity", "depends_on_rejected", "depends_on_missing", "till_unreadable"]);
/** Entities this module words; the others (customer, expense…) belong to Stage 2's wording. */
const ENTITIES = new Set(["product", "supplier"]);

const opKey = (kind: unknown) => `sync.review.op.${OPS.has(str(kind)) ? str(kind) : "other"}`;
const reasonKey = (code: unknown) => `sync.review.reason.${REASONS.has(str(code)) ? str(code) : "other"}`;

/** True when this module words the item (so the caller knows to use `catalogIssueText` and not the sales / money wording). */
export function isCatalogIssue(issue: { kind: string; details: Record<string, unknown> }): boolean {
  if (!CATALOG_ISSUE_KINDS.has(issue.kind)) return false;
  return issue.kind === "edit_conflict" ? ENTITIES.has(str(issue.details?.entity)) : true;
}

function hrefFor(entity: string, id: string): string | null {
  if (entity === "product") return "/inventory";
  if (entity === "supplier" && id) return `/suppliers/${id}`;
  return null;
}

function listText(v: unknown): string {
  return Array.isArray(v) ? v.join(", ") : String(v ?? "");
}

/** The wording of a stock review item; null for every other kind (and for another entity's edit conflict). */
export function catalogIssueText(issue: { kind: string; details: Record<string, unknown> }): CatalogIssueText | null {
  if (!isCatalogIssue(issue)) return null;
  const d = issue.details ?? {};
  let lines: CatalogIssueText["lines"] = [];
  let href: string | null = null;
  let keepMine: KeepMine | null = null;
  let kindKey = issue.kind;
  let title: string | null = str(d.title) || null;

  if (issue.kind === "edit_conflict") {
    const entity = str(d.entity);
    const id = str(d.entity_id);
    const fields = (Array.isArray(d.fields) ? d.fields : []).map(rec);
    href = hrefFor(entity, id);
    lines = fields.map((f): CatalogIssueText["lines"][number] => {
      const field = str(f.field);
      let kind: string;
      let mine: unknown = f.mine ?? null;
      let theirs: unknown = f.theirs ?? null;
      if (MONEY_FIELDS.has(field)) kind = "money";
      else if (DATE_FIELDS.has(field)) kind = "date";
      else if (Array.isArray(f.mine) || Array.isArray(f.theirs)) {
        kind = "list";
        mine = mine === null ? null : listText(mine);
        theirs = theirs === null ? null : listText(theirs);
      } else if (typeof f.mine === "boolean" || typeof f.theirs === "boolean") {
        kind = "bool";
        mine = mine === null ? null : mine ? 1 : 0;
        theirs = theirs === null ? null : theirs ? 1 : 0;
      } else kind = "text";
      return { key: "sync.review.line.catalog_edit", vars: { title: title ?? "", field: `sync.review.pfield.${field}`, kind, mine: mine as string | number | null, theirs: theirs as string | number | null } };
    });
    const redo = fields.map((f) => ({ field: str(f.field), mine: f.mine, theirs: f.theirs }));
    keepMine = redo.length && id ? { entity, id, fields: redo } : null;
  } else if (issue.kind === "operation_refused" || issue.kind === "rejected_op") {
    kindKey = "operation_refused";
    href = hrefFor(str(d.entity), str(d.entity_id));
    lines = [{ key: "sync.review.line.catalog_refused", vars: { what: opKey(d.op_kind ?? d.own_kind), reason: reasonKey(d.code) } }];
  } else if (issue.kind === "depends_on_rejected") {
    lines = [{ key: "sync.review.line.catalog_depends", vars: { what: opKey(d.op_kind ?? d.own_kind), root: opKey(d.root_kind) } }];
  } else if (issue.kind === "product_merged") {
    href = hrefFor("product", str(d.entity_id));
    lines = [{ key: "sync.review.line.catalog_merged", vars: { title: str(d.title), existing: str(d.existing_title), code: str(d.barcode) } }];
  } else if (issue.kind === "price_suggested") {
    href = hrefFor("product", str(d.entity_id));
    lines = [{ key: "sync.review.line.catalog_suggested", vars: { title: str(d.title), suggested: num(d.suggested), current: num(d.current) } }];
    title = str(d.title) || null;
  }

  return { key: `sync.review.kind.${kindKey}`, receiptNo: null, saleId: null, title, href, keepMine, lines };
}

const MONEY_VARS = new Set(["suggested", "current"]);

/** Turns a line's raw values into what the sentence shows: money, dates, yes/no, field and operation names. */
export function formatCatalogLineVars(vars: LineVars, f: { money: (n: number) => string; date: (iso: string) => string; t: (key: string) => string }): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(vars)) {
    if (k === "kind") continue;
    if ((k === "field" || k === "what" || k === "reason" || k === "root") && typeof v === "string") out[k] = f.t(v);
    else if ((k === "mine" || k === "theirs") && (v === null || v === "")) out[k] = f.t("sync.review.empty_value");
    else if ((k === "mine" || k === "theirs") && vars.kind === "money") out[k] = f.money(Number(v));
    else if ((k === "mine" || k === "theirs") && vars.kind === "date" && typeof v === "string") out[k] = f.date(v);
    else if ((k === "mine" || k === "theirs") && vars.kind === "bool") out[k] = f.t(Number(v) ? "sync.review.yes" : "sync.review.no");
    else if (MONEY_VARS.has(k) && typeof v === "number") out[k] = f.money(v);
    else out[k] = v ?? "";
  }
  return out;
}

/**
 * Items with a `group` (a refusal and what depended on it) are shown together, the refusal itself first.
 * Items without one stay alone. Groups and loners keep the order in which they first appear.
 */
export function groupIssues<T extends { id: string; kind: string; details: Record<string, unknown> }>(items: T[]): { group: string | null; items: T[] }[] {
  const out: { group: string | null; items: T[] }[] = [];
  const byGroup = new Map<string, { group: string | null; items: T[] }>();
  for (const item of items) {
    const g = typeof item.details?.group === "string" ? item.details.group : null;
    if (!g) {
      out.push({ group: null, items: [item] });
      continue;
    }
    let bucket = byGroup.get(g);
    if (!bucket) {
      bucket = { group: g, items: [] };
      byGroup.set(g, bucket);
      out.push(bucket);
    }
    bucket.items.push(item);
  }
  for (const b of byGroup.values()) b.items.sort((x, y) => Number(x.kind === "depends_on_rejected") - Number(y.kind === "depends_on_rejected"));
  return out;
}
