/** `GET /pos/search` and `GET /pos/search/peek` (blink-server, tag `pos`). Contract: docs/superpowers/specs/2026-11-30-pos-global-search-design.md */

export const SEARCH_KINDS = [
  "product",
  "pack",
  "customer",
  "sale",
  "order",
  "repair",
  "supplier",
  "purchase_order",
  "expense",
] as const;
export type SearchKind = (typeof SEARCH_KINDS)[number];

export type SearchIntent = "barcode" | "phone" | "ref" | "text";
export type HitActionId = "add_to_till" | "record_payment" | "reprint";

export interface SearchHit {
  kind: SearchKind;
  id: string;
  title: string;
  subtitle: string;
  ref?: string;
  status?: string;
  amount?: number;
  image?: string;
  /** A typo-tolerant ("close") match. */
  fuzzy?: boolean;
  /** The POS route that opens the record. */
  href: string;
  actions: HitActionId[] | string[];
}

export interface SearchGroup {
  kind: SearchKind;
  hits: SearchHit[];
}

export interface SearchResponse {
  q: string;
  intent: SearchIntent;
  top: SearchHit | null;
  groups: SearchGroup[];
}

export type PeekFieldType = "text" | "money" | "date" | "status" | "phone" | "qty";

export interface PeekField {
  /** Key under `search.fields.*`. */
  label_key: string;
  value: string | number | null;
  type: PeekFieldType;
}

export interface PeekResponse {
  kind: SearchKind;
  id: string;
  title: string;
  image?: string;
  fields: PeekField[];
  href: string;
  actions: HitActionId[] | string[];
}
