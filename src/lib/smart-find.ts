// "Smart" product lookup for the till's scan box: the same box takes a scanned barcode, part of a barcode,
// or a few letters of a name in any language (Arabic, French, English), a brand or a category.
// Pure, so it is unit-tested. Matching ignores accents, Arabic letter variants and letter case
// (`normalizeSearch`), accepts the words in any order, and forgives one wrong letter in a longer word.
import { normalizeSearch } from "@/lib/search-normalize";

export interface Findable {
  name: string;
  barcodes: string[];
  /** Other names of the same product: translations, brand, category. */
  also?: (string | null | undefined)[];
}

/** One edit (a wrong, missing or extra letter) apart. */
function near(a: string, b: string): boolean {
  if (a === b) return true;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > 1) return false;
  let i = 0;
  while (i < la && i < lb && a[i] === b[i]) i++;
  if (la === lb) return a.slice(i + 1) === b.slice(i + 1);
  return la > lb ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

/** How well one typed word matches one field (0 = not at all). `loose` also accepts one wrong letter. */
function wordScore(token: string, field: string, words: string[], loose = false): number {
  if (!field) return 0;
  if (field.startsWith(token)) return 60;
  if (words.some((w) => w.startsWith(token))) return 45;
  if (field.includes(token)) return 25;
  // One wrong letter: only on words long enough for that to be a typo and not another word ("coca" must not
  // find "corail" or "local"), and the first letter must be right.
  if (loose && token.length >= 5 && words.some((w) => w[0] === token[0] && (near(token, w.slice(0, token.length)) || near(token, w)))) return 12;
  return 0;
}

/**
 * The products matching what was typed, best first (at most `limit`). Digits are tried as a barcode first:
 * the exact barcode, then barcodes starting, ending or containing them. Words must ALL be found, in the name
 * or in one of the other names; a match in the name counts more than one elsewhere.
 */
export function smartFind<T>(items: T[], text: string, describe: (item: T) => Findable, limit = 6): T[] {
  const exact = rank(items, text, describe, limit, false);
  // Typos are forgiven only when nothing matches as typed, so a correct word never brings look-alikes with it.
  return exact.length > 0 ? exact : rank(items, text, describe, limit, true);
}

function rank<T>(items: T[], text: string, describe: (item: T) => Findable, limit: number, loose: boolean): T[] {
  const q = normalizeSearch(text);
  if (!q) return [];
  const digits = /^\d+$/.test(q);
  const tokens = q.split(" ").filter(Boolean);
  const scored: { item: T; score: number; name: string }[] = [];

  for (const item of items) {
    const f = describe(item);
    const name = normalizeSearch(f.name);
    let score = 0;

    if (digits) {
      for (const raw of f.barcodes) {
        const code = String(raw);
        if (code === q) score = Math.max(score, 1000);
        else if (q.length >= 3 && code.startsWith(q)) score = Math.max(score, 500);
        else if (q.length >= 3 && code.endsWith(q)) score = Math.max(score, 400);
        else if (q.length >= 4 && code.includes(q)) score = Math.max(score, 300);
      }
    }

    if (score === 0) {
      const nameWords = name.split(" ");
      const others = (f.also ?? []).map((a) => normalizeSearch(a)).filter(Boolean);
      let total = 0;
      let all = true;
      for (const token of tokens) {
        const inName = wordScore(token, name, nameWords, loose);
        let best = inName;
        if (best < 60) for (const o of others) best = Math.max(best, wordScore(token, o, o.split(" ")) - 8);
        if (best <= 0) {
          all = false;
          break;
        }
        total += best;
      }
      if (all) score = total + (name === q ? 40 : name.startsWith(q) ? 20 : 0);
    }

    if (score > 0) scored.push({ item, score, name });
  }

  return scored
    .sort((a, b) => b.score - a.score || a.name.length - b.name.length || a.name.localeCompare(b.name))
    .slice(0, limit)
    .map((s) => s.item);
}

/** True when every word typed is found in the product (the grid filter: no ranking, no limit). */
export function smartMatches(text: string, f: Findable): boolean {
  return !normalizeSearch(text) || smartFind([f], text, (x) => x, 1).length === 1;
}
