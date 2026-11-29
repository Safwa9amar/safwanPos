/** Wilayas and communes of Algeria (from the `algeria-locations` package the app uses), loaded on demand. */
export interface Wilaya {
  id: number;
  name: string;
  ar: string;
}
/** `[code, name, name_ar]` */
export type Commune = [string, string, string];

export interface AlgeriaData {
  wilayas: Wilaya[];
  communes: Record<string, Commune[]>;
}

let cache: Promise<AlgeriaData> | null = null;

/** The 58 wilayas and their communes (a 60 KB chunk, fetched once, only when the location step opens). */
export function loadAlgeria(): Promise<AlgeriaData> {
  cache ??= import("./data/algeria-locations.json").then((m) => (m.default ?? m) as unknown as AlgeriaData);
  return cache;
}
