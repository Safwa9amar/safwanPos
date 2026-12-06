/** "5 minutes ago" in the app language (en / fr / ar), from an ISO time. Falls back to a short date when the time is far back or unreadable. */
export function relativeTime(iso: string | null | undefined, language: string, now: Date = new Date()): string {
  if (!iso) return "";
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return "";
  const seconds = Math.round((then - now.getTime()) / 1000);
  const abs = Math.abs(seconds);
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["day", 86_400],
    ["hour", 3_600],
    ["minute", 60],
  ];
  try {
    const rtf = new Intl.RelativeTimeFormat(language, { numeric: "auto" });
    if (abs < 45) return rtf.format(0, "second");
    for (const [unit, size] of units) if (abs >= size) return rtf.format(Math.round(seconds / size), unit);
    return rtf.format(Math.round(seconds / 60), "minute");
  } catch {
    return new Date(then).toLocaleString(language, { dateStyle: "short", timeStyle: "short" });
  }
}
