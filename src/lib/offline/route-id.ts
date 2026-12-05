/**
 * The id in `/customers/<id>` (or `/customers/<id>/statement`), read from the URL.
 * Never `useParams()`: offline, a page may be served from another customer's cached shell, and its
 * baked-in params are that other customer's (spike rule 1).
 */
export function routeIdFromPath(pathname: string | null | undefined, base: string): string | null {
  if (!pathname) return null;
  const clean = pathname.split("?")[0].replace(/\/+$/, "");
  const prefix = `${base.replace(/\/+$/, "")}/`;
  if (!clean.startsWith(prefix)) return null;
  const id = clean.slice(prefix.length).split("/")[0];
  if (!id) return null;
  try {
    return decodeURIComponent(id);
  } catch {
    return id;
  }
}
