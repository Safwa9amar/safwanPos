/** Reads the people behind income and expense entries. Server only. */

import prisma from "./prisma";
import { cleanPersonName, mergePersonTotals, personKey, type PersonTotals } from "./people";

/** Everyone who has put money in or taken it out, with their totals. */
export async function getPersonTotals(tenantId: string): Promise<PersonTotals[]> {
  const [income, expenses] = await Promise.all([
    prisma.capitalEntry.groupBy({
      by: ["personName"],
      where: { userId: tenantId, personName: { not: null } },
      _sum: { amount: true },
    }),
    prisma.expense.groupBy({
      by: ["personName"],
      where: { userId: tenantId, personName: { not: null } },
      _sum: { amount: true },
    }),
  ]);
  return mergePersonTotals(
    income.map((r) => ({ personName: r.personName, amount: r._sum.amount ?? 0 })),
    expenses.map((r) => ({ personName: r.personName, amount: r._sum.amount ?? 0 }))
  );
}

/**
 * The name to store: an existing person's spelling when it matches one, so
 * typing "hamza" files the entry under "Hamza" rather than a second person.
 */
export async function canonicalPersonName(tenantId: string, typed: string): Promise<string> {
  const cleaned = cleanPersonName(typed);
  const key = personKey(cleaned);
  const known = await getPersonTotals(tenantId);
  return known.find((p) => personKey(p.name) === key)?.name ?? cleaned;
}
