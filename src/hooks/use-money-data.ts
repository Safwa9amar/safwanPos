"use client";

import { useMemo } from "react";
import { useLiveQuery } from "dexie-react-hooks";

import { useSync } from "@/context/sync-context";
import { roundMoney } from "@/lib/money";
import { buildCustomerDetail, buildDebtsOverview, buildStatementDto } from "@/lib/offline/customer-ledger";
import { customerAliasOf } from "@/lib/offline/customer-merge";
import { getMeta } from "@/lib/offline/db";
import { peopleOf, toCategories, toExpenses, toIncomeEntries } from "@/lib/offline/finance-data";
import { localToCustomer } from "@/lib/offline/till-data";

/*
 * What the daily-money screens read: this PC's copy of the store's data, live (the screen updates the
 * moment a write is saved or a pull lands). `ready` is false until the first sync has filled the copy.
 */

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

/** The customer list and the total owed. */
export function useCustomersData() {
  const { db } = useSync();
  const local = useLiveQuery(async () => (db ? { customers: await db.customers.toArray(), synced: !!(await getMeta<string>(db, "cursor")) } : undefined), [db]);
  return useMemo(() => {
    if (!local) return { loading: true, ready: false, customers: [], totalDebt: 0 };
    const customers = local.customers.map(localToCustomer).sort(byName);
    const totalDebt = roundMoney(customers.reduce((sum, c) => sum + (c.balance > 0 ? c.balance : 0), 0));
    return { loading: false, ready: local.synced, customers, totalDebt };
  }, [local]);
}

/** Everything one customer's pages need (detail and statement). */
function useCustomerRows(customerId: string | null) {
  const { db } = useSync();
  return useLiveQuery(async () => {
    if (!db || !customerId) return undefined;
    return {
      synced: !!(await getMeta<string>(db, "cursor")),
      customer: (await db.customers.get(customerId)) ?? null,
      payments: await db.customerPayments.where("customer_id").equals(customerId).toArray(),
      sales: await db.customerSales.where("customer_id").equals(customerId).toArray(),
      localSales: await db.sales.where("customerId").equals(customerId).toArray(),
      repairs: await db.customerRepairs.where("customer_id").equals(customerId).toArray(),
      settings: await db.settings.get(db.storeId),
    };
  }, [db, customerId]);
}

export function useCustomerDetail(customerId: string | null) {
  const rows = useCustomerRows(customerId);
  return useMemo(() => {
    if (!rows) return { loading: true, ready: false, notFound: false, customer: null, shopName: null as string | null };
    if (!rows.customer) return { loading: false, ready: rows.synced, notFound: rows.synced, customer: null, shopName: null as string | null };
    const { customer, shopName } = buildCustomerDetail({ ...rows, customer: rows.customer, shopName: rows.settings?.name ?? null });
    return { loading: false, ready: rows.synced, notFound: false, customer, shopName };
  }, [rows]);
}

/** The printable statement. `from` / `to` are `YYYY-MM-DD` (both ends inclusive), "" = open. */
export function useStatement(customerId: string | null, from: string, to: string) {
  const rows = useCustomerRows(customerId);
  return useMemo(() => {
    if (!rows) return { loading: true, ready: false, notFound: false, customer: null, statement: null };
    if (!rows.customer) return { loading: false, ready: rows.synced, notFound: rows.synced, customer: null, statement: null };
    const day = /^\d{4}-\d{2}-\d{2}$/;
    const statement = buildStatementDto({
      ...rows,
      customer: rows.customer,
      from: day.test(from) ? `${from}T00:00:00.000Z` : null,
      to: day.test(to) ? `${to}T23:59:59.999Z` : null,
    });
    const { customer } = buildCustomerDetail({ ...rows, customer: rows.customer, shopName: rows.settings?.name ?? null });
    return { loading: false, ready: rows.synced, notFound: false, customer, statement };
  }, [rows, from, to]);
}

/** Who owes the shop (aged) and what the shop owes its suppliers. */
export function useDebts() {
  const { db } = useSync();
  const rows = useLiveQuery(
    async () =>
      db
        ? {
            synced: !!(await getMeta<string>(db, "cursor")),
            customers: await db.customers.toArray(),
            sales: await db.customerSales.toArray(),
            localSales: await db.sales.where("customerId").aboveOrEqual("").filter((s) => s.paymentType === "CREDIT").toArray(),
            repairs: await db.customerRepairs.toArray(),
            payments: await db.customerPayments.toArray(),
            suppliers: await db.debtSuppliers.toArray(),
            settings: await db.settings.get(db.storeId),
          }
        : undefined,
    [db]
  );
  return useMemo(() => {
    if (!rows) return { loading: true, ready: false, overview: null };
    return { loading: false, ready: rows.synced, overview: buildDebtsOverview({ ...rows, shopName: rows.settings?.name ?? null }) };
  }, [rows]);
}

/** Expenses (or other income) with their categories, and the people totals both screens show. */
export function useFinanceData(type: "expense" | "income") {
  const { db } = useSync();
  const rows = useLiveQuery(
    async () =>
      db
        ? {
            synced: !!(await getMeta<string>(db, "cursor")),
            expenses: await db.expenses.toArray(),
            income: await db.income.toArray(),
            categories: await (type === "expense" ? db.expenseCategories : db.incomeCategories).toArray(),
          }
        : undefined,
    [db, type]
  );
  return useMemo(() => {
    if (!rows) return { loading: true, ready: false, expenses: [], entries: [], categories: [], people: [] };
    return {
      loading: false,
      ready: rows.synced,
      expenses: type === "expense" ? toExpenses(rows.expenses, rows.categories) : [],
      entries: type === "income" ? toIncomeEntries(rows.income, rows.categories) : [],
      categories: toCategories(rows.categories),
      people: peopleOf(rows.income, rows.expenses),
    };
  }, [rows, type]);
}

/**
 * A customer this till made that the server merged into an existing one: an open page for the till's id
 * moves to the survivor (`/customers/<id>` stays a valid link for as long as the alias is kept).
 */
export function useCustomerAlias(id: string | null): string | null {
  const { db } = useSync();
  return useLiveQuery(async () => (db && id ? customerAliasOf(db, id) : null), [db, id]) ?? null;
}
