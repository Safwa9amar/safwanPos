import { isPermKey, type PermKey } from "@/lib/permissions";

/**
 * A 403 from blink-server is `{ error, code: "pos_role_denied", permission? }`; `permission` names the missing key on a server that
 * has permissions. Server actions hand the client one English string, so the key travels inside it as a marker; the toast layer
 * (`translateDenied`) turns it into a sentence in the user's language.
 */
export const DENIED_TEXT = "You are not authorized to perform this action.";
const MARK = /\[permission:([a-z_]+)\]/;

/** The English string a server action returns for a refused request (with the missing permission when the server named it). */
export function deniedMessage(permission?: unknown): string {
  return isPermKey(permission) ? `${DENIED_TEXT} [permission:${permission}]` : DENIED_TEXT;
}

/** The permission named in a denied message, if any. */
export function permissionInMessage(text: string): PermKey | null {
  const m = MARK.exec(text);
  return m && isPermKey(m[1]) ? m[1] : null;
}

/** A translated sentence for a denied message, or null when `text` is not one. */
export function translateDenied(text: string, t: (key: string, opts?: Record<string, unknown>) => string): string | null {
  if (!text.startsWith(DENIED_TEXT)) return null;
  const key = permissionInMessage(text);
  return key ? t("permissions.denied_named", { name: t(`permissions.keys.${key}.name`) }) : t("permissions.denied");
}
