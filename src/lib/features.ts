// Feature switches for Blink POS. Turning one off hides it everywhere (sidebar,
// search, launchpad) and sends its URLs back to the till; the code and data stay.

export const FEATURES = {
  /** Repair jobs, part purchases and repair stats — hidden for now (user, 2026-11-30). */
  repairs: false,
  /** Flexy top-ups, cards and the Flexy wallet — hidden for now (user, 2026-12-01). */
  flexy: false,
} as const;

export type Features = { [K in keyof typeof FEATURES]: boolean };

/** Route prefixes owned by each switchable feature. */
const FEATURE_ROUTES: Record<keyof Features, string[]> = {
  repairs: ["/repairs"],
  flexy: ["/flexy"],
};

const under = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`);

/** False when `pathname` belongs to a feature that is switched off. */
export function isRouteEnabled(pathname: string, features: Features = FEATURES): boolean {
  return !(Object.keys(FEATURE_ROUTES) as (keyof Features)[]).some(
    (f) => !features[f] && FEATURE_ROUTES[f].some((p) => under(pathname, p))
  );
}
