import { toLocaleTag } from "@/lib/money";
import { relativeAge } from "@/lib/store-notifications";

/** "5 min ago" / "yesterday" in the language, or a short date for older ones. */
export function ageLabel(iso: string, lang: string): string {
  const age = relativeAge(iso);
  const tag = toLocaleTag(lang);
  if (!age) return new Date(iso).toLocaleDateString(tag, { day: "numeric", month: "short" });
  const rtf = new Intl.RelativeTimeFormat(tag, { numeric: "auto", style: "short" });
  if (age.unit === "now") return rtf.format(0, "second");
  const unit = age.unit === "m" ? "minute" : age.unit === "h" ? "hour" : "day";
  return rtf.format(-age.value, unit);
}
