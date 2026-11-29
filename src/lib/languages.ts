/** Supported UI languages. Plain module: safe to import from server components. */
export const SUPPORTED_LANGUAGES = ["en", "fr", "ar"] as const;
export type AppLanguage = (typeof SUPPORTED_LANGUAGES)[number];

export function isSupportedLanguage(value: unknown): value is AppLanguage {
  return typeof value === "string" && (SUPPORTED_LANGUAGES as readonly string[]).includes(value);
}
