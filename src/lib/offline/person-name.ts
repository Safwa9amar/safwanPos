import { cleanPersonName, personKey, type PersonTotals } from "@/lib/people";

/**
 * The name to store: an existing person's spelling when it matches ("hamza" files under "Hamza").
 * Lives here until it is moved into `src/lib/people.ts` (plan Task 7, step 4).
 */
export function canonicalPersonName(known: PersonTotals[], typed: string): string {
  const cleaned = cleanPersonName(typed);
  const key = personKey(cleaned);
  return known.find((p) => personKey(p.name) === key)?.name ?? cleaned;
}
