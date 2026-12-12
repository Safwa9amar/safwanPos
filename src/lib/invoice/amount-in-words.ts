/**
 * An amount of dinars written out in words, for the line "Arrêtée la présente facture à la somme de : …" of an invoice.
 * Pure. Supports `fr`, `ar` and `en` (any other language falls back to French, the language of Algerian invoices),
 * from 0 to 999 999 999.99 DA. Out of range or not a number: an empty string (the template then leaves the sentence out).
 *
 * French follows the traditional rules: hyphens inside 17-99 ("trente-quatre") and "et" without hyphens for 21, 31, 41, 51, 61, 71
 * ("vingt et un"), "quatre-vingts" / "deux cents" take an "s" only when nothing follows them (and before "million"), "mille" never
 * does, "un million de dinars" takes "de".
 * Arabic uses the nominative forms (مائتان, ألفان) and the counted-noun rules of دينار / سنتيم (1: "دينار واحد", 2: "ديناران", 3-10: plural,
 * 11-99: accusative singular, else singular).
 */

export const MAX_WORDS_AMOUNT = 999_999_999.99;

const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/** Splits an amount into whole dinars and centimes, or null when it cannot be written. */
function split(amount: number): { dinars: number; centimes: number } | null {
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0) return null;
  const cents = Math.round((amount + Number.EPSILON) * 100);
  if (cents > Math.round(MAX_WORDS_AMOUNT * 100)) return null;
  return { dinars: Math.floor(cents / 100), centimes: cents % 100 };
}

// ─── French ───

const FR_UNITS = [
  "zéro", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix", "onze", "douze", "treize", "quatorze", "quinze", "seize",
  "dix-sept", "dix-huit", "dix-neuf",
];
const FR_TENS = ["", "", "vingt", "trente", "quarante", "cinquante", "soixante"];

/** 1..99. `final`: nothing is said after it, so "quatre-vingts" keeps its s. */
function fr100(n: number, final: boolean): string {
  if (n < 20) return FR_UNITS[n];
  if (n < 70) {
    const t = Math.floor(n / 10);
    const u = n % 10;
    if (u === 0) return FR_TENS[t];
    return u === 1 ? `${FR_TENS[t]} et un` : `${FR_TENS[t]}-${FR_UNITS[u]}`;
  }
  if (n < 80) return n === 71 ? "soixante et onze" : `soixante-${FR_UNITS[n - 60]}`;
  if (n === 80) return final ? "quatre-vingts" : "quatre-vingt";
  return `quatre-vingt-${FR_UNITS[n - 80]}`;
}

/** 1..999. */
function fr1000(n: number, final: boolean): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  if (h === 0) return fr100(r, final);
  if (h === 1) return r === 0 ? "cent" : `cent ${fr100(r, final)}`;
  return r === 0 ? `${FR_UNITS[h]} cent${final ? "s" : ""}` : `${FR_UNITS[h]} cent ${fr100(r, final)}`;
}

/** 0..999 999 999 in French (lower case). */
export function frenchNumber(n: number): string {
  if (n === 0) return "zéro";
  const parts: string[] = [];
  const millions = Math.floor(n / 1_000_000);
  const thousands = Math.floor(n / 1000) % 1000;
  const rest = n % 1000;
  if (millions > 0) parts.push(millions === 1 ? "un million" : `${fr1000(millions, true)} millions`);
  if (thousands > 0) parts.push(thousands === 1 ? "mille" : `${fr1000(thousands, false)} mille`);
  if (rest > 0) parts.push(fr1000(rest, true));
  return parts.join(" ");
}

function french({ dinars, centimes }: { dinars: number; centimes: number }): string {
  const out: string[] = [];
  if (dinars > 0 || centimes === 0) {
    // "un million de dinars": a round number of millions takes "de".
    const de = dinars >= 1_000_000 && dinars % 1_000_000 === 0 ? " de" : "";
    out.push(`${frenchNumber(dinars)}${de} dinar${dinars > 1 ? "s" : ""}`);
  }
  if (centimes > 0) out.push(`${frenchNumber(centimes)} centime${centimes > 1 ? "s" : ""}`);
  return cap(out.join(" et "));
}

// ─── English ───

const EN_UNITS = [
  "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen",
  "seventeen", "eighteen", "nineteen",
];
const EN_TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

function en100(n: number): string {
  if (n < 20) return EN_UNITS[n];
  const u = n % 10;
  return u === 0 ? EN_TENS[Math.floor(n / 10)] : `${EN_TENS[Math.floor(n / 10)]}-${EN_UNITS[u]}`;
}
function en1000(n: number): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  if (h === 0) return en100(r);
  return r === 0 ? `${EN_UNITS[h]} hundred` : `${EN_UNITS[h]} hundred ${en100(r)}`;
}
export function englishNumber(n: number): string {
  if (n === 0) return "zero";
  const parts: string[] = [];
  const millions = Math.floor(n / 1_000_000);
  const thousands = Math.floor(n / 1000) % 1000;
  const rest = n % 1000;
  if (millions > 0) parts.push(`${en1000(millions)} million`);
  if (thousands > 0) parts.push(`${en1000(thousands)} thousand`);
  if (rest > 0) parts.push(en1000(rest));
  return parts.join(" ");
}
function english({ dinars, centimes }: { dinars: number; centimes: number }): string {
  const out: string[] = [];
  if (dinars > 0 || centimes === 0) out.push(`${englishNumber(dinars)} dinar${dinars === 1 ? "" : "s"}`);
  if (centimes > 0) out.push(`${englishNumber(centimes)} centime${centimes === 1 ? "" : "s"}`);
  return cap(out.join(" and "));
}

// ─── Arabic ───

const AR_UNITS = [
  "صفر", "واحد", "اثنان", "ثلاثة", "أربعة", "خمسة", "ستة", "سبعة", "ثمانية", "تسعة", "عشرة", "أحد عشر", "اثنا عشر", "ثلاثة عشر", "أربعة عشر",
  "خمسة عشر", "ستة عشر", "سبعة عشر", "ثمانية عشر", "تسعة عشر",
];
const AR_TENS = ["", "", "عشرون", "ثلاثون", "أربعون", "خمسون", "ستون", "سبعون", "ثمانون", "تسعون"];
const AR_HUNDREDS = ["", "مائة", "مائتان", "ثلاثمائة", "أربعمائة", "خمسمائة", "ستمائة", "سبعمائة", "ثمانمائة", "تسعمائة"];
const AR_HUNDREDS_CONSTRUCT = ["", "مائة", "مائتا", "ثلاثمائة", "أربعمائة", "خمسمائة", "ستمائة", "سبعمائة", "ثمانمائة", "تسعمائة"];

/** 1..99, nominative: "واحد وعشرون". */
function ar100(n: number): string {
  if (n < 20) return AR_UNITS[n];
  const u = n % 10;
  return u === 0 ? AR_TENS[Math.floor(n / 10)] : `${AR_UNITS[u]} و${AR_TENS[Math.floor(n / 10)]}`;
}

/** 1..999 when a counted noun follows (so "200" is the construct "مائتا"). */
function ar1000(n: number, noun: boolean): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  if (h === 0) return ar100(r);
  const hundred = (noun ? AR_HUNDREDS_CONSTRUCT : AR_HUNDREDS)[h];
  return r === 0 ? hundred : `${AR_HUNDREDS[h]} و${ar100(r)}`;
}

/** "ألف" / "مليون" with a count of 1..999 in front of it. */
function arGroup(count: number, one: string, two: string, few: string, many: string): string {
  if (count === 1) return one;
  if (count === 2) return two;
  if (count <= 10) return `${AR_UNITS[count]} ${few}`;
  if (count < 100) return `${ar100(count)} ${many}`;
  const h = Math.floor(count / 100);
  const r = count % 100;
  if (r === 0) return `${AR_HUNDREDS_CONSTRUCT[h]} ${one}`;
  // 101 and 102 thousand: "مائة ألف وألفان"; the others: "مائة وخمسة وعشرون ألفًا".
  if (r === 1) return `${AR_HUNDREDS_CONSTRUCT[h]} ${one} و${one}`;
  if (r === 2) return `${AR_HUNDREDS_CONSTRUCT[h]} ${one} و${two}`;
  return `${AR_HUNDREDS[h]} و${r <= 10 ? `${AR_UNITS[r]} ${few}` : `${ar100(r)} ${many}`}`;
}

/** 0..999 999 999 in Arabic; `noun` = a counted noun (دينار) follows the last word. */
export function arabicNumber(n: number, noun = false): string {
  if (n === 0) return AR_UNITS[0];
  const parts: string[] = [];
  const millions = Math.floor(n / 1_000_000);
  const thousands = Math.floor(n / 1000) % 1000;
  const rest = n % 1000;
  if (millions > 0) parts.push(arGroup(millions, "مليون", "مليونان", "ملايين", "مليونًا"));
  if (thousands > 0) parts.push(arGroup(thousands, "ألف", "ألفان", "آلاف", "ألفًا"));
  if (rest > 0) parts.push(ar1000(rest, noun));
  return parts.join(" و");
}

/** The counted noun after a number of dinars / centimes. Exactly 1 and 2 are written by the noun alone. */
function arCounted(n: number, one: string, two: string, few: string, many: string): string {
  const number = n === 1 || n === 2 ? "" : `${arabicNumber(n, true)} `;
  if (n === 1) return `${one} واحد`;
  if (n === 2) return two;
  const k = n % 100;
  const noun = k >= 3 && k <= 10 ? few : k >= 11 ? many : one;
  return `${number}${noun}`;
}

function arabic({ dinars, centimes }: { dinars: number; centimes: number }): string {
  const out: string[] = [];
  if (dinars > 0) out.push(arCounted(dinars, "دينار", "ديناران", "دنانير", "دينارًا"));
  else if (centimes === 0) out.push("صفر دينار");
  if (centimes > 0) out.push(arCounted(centimes, "سنتيم", "سنتيمان", "سنتيمات", "سنتيمًا"));
  return out.join(" و");
}

/** `1234.5` -> "Mille deux cent trente-quatre dinars et cinquante centimes" (fr). */
export function amountInWords(amount: number, lang: string): string {
  const parts = split(amount);
  if (!parts) return "";
  const l = lang.split("-")[0];
  if (l === "ar") return arabic(parts);
  if (l === "en") return english(parts);
  return french(parts);
}
