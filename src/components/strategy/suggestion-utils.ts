/** Display helpers for saved Blink AI suggestions. */

const KINDS = ["bundle", "catalog", "pricing", "promotion", "hours"] as const;

/** i18n key for a suggestion's free-form `kind`. */
export function suggestionKindKey(kind: string): string {
  return (KINDS as readonly string[]).includes(kind) ? `strategy.kind_${kind}` : "strategy.kind_general";
}

/** POS screen where a suggestion of that kind can be put in place. */
export function suggestionTarget(kind: string): string | null {
  switch (kind) {
    case "bundle":
    case "promotion":
      return "/packs";
    case "catalog":
    case "pricing":
      return "/inventory";
    case "hours":
      return "/store";
    default:
      return null;
  }
}
