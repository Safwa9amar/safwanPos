// Search normalisation shared by blink-server and the POS (an identical copy lives in
// safwanPos/src/lib/search-normalize.ts; both are tested with the same cases).
// Latin: NFD + strip combining marks + lowercase. Arabic: strip tashkeel/tatweel and fold
// alef / ta marbuta / alef maksura / hamza carriers. Arabic-Indic and Persian digits -> 0-9.

const COMBINING_MARKS = /[̀-ͯ]/g;
const ARABIC_TASHKEEL = /[ً-ْٰ]/g;
const TATWEEL = /ـ/g;
const ARABIC_FOLD: Record<string, string> = {
  "أ": "ا", // أ -> ا
  "إ": "ا", // إ -> ا
  "آ": "ا", // آ -> ا
  "ٱ": "ا", // ٱ -> ا
  "ة": "ه", // ة -> ه
  "ى": "ي", // ى -> ي
  "ؤ": "و", // ؤ -> و
  "ئ": "ي", // ئ -> ي
};
const ARABIC_FOLD_RE = /[أإآٱةىؤئ]/g;

function foldDigit(ch: string): string {
  const c = ch.charCodeAt(0);
  if (c >= 0x0660 && c <= 0x0669) return String(c - 0x0660); // ٠-٩
  if (c >= 0x06f0 && c <= 0x06f9) return String(c - 0x06f0); // ۰-۹
  return ch;
}

export function normalizeSearch(input: string | null | undefined): string {
  if (!input) return "";
  // Arabic folds run BEFORE NFD: NFD would split أ/إ/آ/ؤ/ئ into base + combining hamza.
  return input
    .replace(ARABIC_FOLD_RE, (ch) => ARABIC_FOLD[ch] ?? ch)
    .normalize("NFD")
    .replace(COMBINING_MARKS, "")
    .toLowerCase()
    .replace(ARABIC_TASHKEEL, "")
    .replace(TATWEEL, "")
    .replace(ARABIC_FOLD_RE, (ch) => ARABIC_FOLD[ch] ?? ch)
    .replace(/[٠-٩۰-۹]/g, foldDigit)
    .replace(/\s+/g, " ")
    .trim();
}
