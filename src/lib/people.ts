/**
 * The people who put money into the shop or take it out. Everyone signs in
 * with the same account, so each income and expense entry carries the name
 * typed in the form rather than a user id. Kept free of I/O so the screens
 * can use it too.
 */

import { roundMoney } from "./money";

export interface PersonTotals {
  name: string;
  /** Income entries: money this person put in. */
  putIn: number;
  /** Expense entries: money this person took out. */
  takenOut: number;
}

/** "  hamza   s " and "Hamza S" are the same person. */
export function personKey(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

export function cleanPersonName(name: string): string {
  return name.trim().replace(/\s+/g, " ");
}

/** The name to store: an existing person's spelling when it matches ("hamza" files under "Hamza"). */
export function canonicalPersonName(known: PersonTotals[], typed: string): string {
  const cleaned = cleanPersonName(typed);
  const key = personKey(cleaned);
  return known.find((p) => personKey(p.name) === key)?.name ?? cleaned;
}

/**
 * Merges per-name sums from both tables into one row per person, keeping the
 * first spelling seen. Rows without a name are left out.
 */
export function mergePersonTotals(
  income: { personName: string | null; amount: number }[],
  expenses: { personName: string | null; amount: number }[]
): PersonTotals[] {
  const people = new Map<string, PersonTotals>();
  const add = (rows: { personName: string | null; amount: number }[], field: "putIn" | "takenOut") => {
    for (const row of rows) {
      if (!row.personName?.trim()) continue;
      const key = personKey(row.personName);
      const person = people.get(key) ?? { name: cleanPersonName(row.personName), putIn: 0, takenOut: 0 };
      person[field] = roundMoney(person[field] + row.amount);
      people.set(key, person);
    }
  };
  add(income, "putIn");
  add(expenses, "takenOut");
  return [...people.values()].sort((a, b) => a.name.localeCompare(b.name));
}
