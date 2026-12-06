/** What one area registers so its pages get an offline shell. See docs/offline-page-recipe.md (step 6). */
export interface ThinArea {
  /** Exact paths of list / static pages (`/reports/sales`). */
  list: string[];
  /** Item pages: a pattern for the path and the key their ONE shared shell is cached under (`/repairs/[id]`). */
  items: { test: RegExp; key: string }[];
  /** Paths fetched once per session so the shell is cached before the internet goes. "shell" stands for any id (`/repairs/shell`). */
  warm: string[];
  /** Optional: segment names of static pages that sit next to an item page of this area and are NOT thin (they must not match the item pattern). */
  siblings?: string[];
}

export const emptyArea = (): ThinArea => ({ list: [], items: [], warm: [] });
