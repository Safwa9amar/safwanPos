import {
  toCustomerWithDetails,
  type CustomerDetailDto,
  type CustomerDto,
  type CustomerWithDetails,
  type StatementDto,
} from "@/lib/blink/types/customers";
import { AGING_BUCKETS, ageCustomerDebt, emptyBuckets, type AgingBucket, type CreditSaleForAging } from "@/lib/debt-aging";
import { roundMoney } from "@/lib/money";
import { repairCreditAsCharge } from "@/lib/repairs";
import type {
  LocalCustomer,
  LocalCustomerPayment,
  LocalCustomerRepair,
  LocalCustomerSale,
  LocalDebtSupplier,
} from "@/lib/offline/types";
import type { LocalSale, LocalSettings } from "@/lib/offline/types";

// ─── Debts overview (types the debts page already uses) ─────────────────
export interface CustomerDebtRow {
  id: string;
  name: string;
  phone: string | null;
  balance: number;
  creditLimit: number | null;
  overdueAmount: number;
  oldestAgeDays: number;
  nextDueDate: string | null;
  lastPaymentDate: string | null;
  lastRemindedAt: string | null;
}
export interface SupplierDebtRow {
  id: string;
  name: string;
  phone: string | null;
  balance: number;
  lastPaymentDate: string | null;
}
export interface DebtsOverview {
  receivable: number;
  overdue: number;
  payable: number;
  buckets: Record<AgingBucket, number>;
  customers: CustomerDebtRow[];
  suppliers: SupplierDebtRow[];
  shopName: string | null;
}

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

/** A local customer as the wire shape the existing mappers (`toCustomer`, `toCustomerWithDetails`) take. */
export function customerDto(c: LocalCustomer): CustomerDto {
  return {
    id: c.id,
    name: c.name,
    phone: c.phone,
    email: c.email ?? null,
    address: c.address ?? null,
    balance: c.balance,
    credit_limit: c.credit_limit,
    last_reminded_at: c.last_reminded_at ?? null,
    blink_user_id: c.blink_user_id ?? null,
    created_at: c.created_at ?? c.updated_at,
    updated_at: c.updated_at,
  };
}

type SaleDto = CustomerDetailDto["sales"][number];

function customerSaleDto(s: LocalCustomerSale, customerName: string | null): SaleDto {
  return {
    id: s.id,
    receipt_no: s.receipt_no,
    sale_date: s.sale_date,
    payment_type: s.payment_type,
    total_amount: s.total_amount,
    discount: s.discount,
    amount_paid: s.amount_paid,
    due_date: s.due_date,
    customer_name: customerName,
    cancelled_at: s.cancelled_at,
    items: s.items.map((i) => ({ ...i, product_id: null })),
  };
}

/** A sale made on this till that the server has not sent back yet (Stage 1A `LocalSale`). */
export function localSaleToDto(s: LocalSale): SaleDto {
  const cancelledAt = (s as { cancellation?: { at: Date } | null }).cancellation?.at ?? null;
  return {
    id: s.id,
    receipt_no: s.receiptNo,
    sale_date: s.saleDate.toISOString(),
    payment_type: s.paymentType.toLowerCase() as SaleDto["payment_type"],
    total_amount: s.totalAmount,
    discount: s.discount,
    amount_paid: s.amountPaid,
    due_date: iso(s.dueDate),
    customer_name: s.customer?.name ?? null,
    cancelled_at: iso(cancelledAt),
    items: s.items.map((i) => ({
      id: i.id,
      product_id: i.productId,
      product_title: i.product.name,
      unit: i.product.unit.toLowerCase(),
      quantity: i.quantity,
      price: i.price,
      discount: i.discount,
    })),
  };
}

/** The sales of every customer, grouped ONCE (a customer's own list is then a lookup, not a scan of every sale). */
export interface SalesIndex {
  server: Map<string, LocalCustomerSale[]>;
  local: Map<string, LocalSale[]>;
  /** Ids the server has sent (a local sale with one of them is shown from the server's copy). */
  known: Set<string>;
}
export function indexSales(sales: LocalCustomerSale[], localSales: LocalSale[]): SalesIndex {
  const server = new Map<string, LocalCustomerSale[]>();
  const known = new Set<string>();
  for (const s of sales) {
    known.add(s.id);
    const list = server.get(s.customer_id);
    if (list) list.push(s);
    else server.set(s.customer_id, [s]);
  }
  const local = new Map<string, LocalSale[]>();
  for (const s of localSales) {
    if (!s.customerId) continue;
    const list = local.get(s.customerId);
    if (list) list.push(s);
    else local.set(s.customerId, [s]);
  }
  return { server, local, known };
}

/**
 * Server rows first; a sale made on this till shows until the server's copy arrives (same id).
 * `forMoney`: for a statement or the debt aging, leave out a local sale the server refused (its debt was taken
 * back from the balance); a cancelled one is already left out by its `cancelled_at`.
 */
function allSalesOf(idx: SalesIndex, customerId: string, name: string | null, forMoney = false): SaleDto[] {
  return [
    ...(idx.server.get(customerId) ?? []).map((s) => customerSaleDto(s, name)),
    ...(idx.local.get(customerId) ?? []).filter((s) => !idx.known.has(s.id) && !(forMoney && s.refused)).map(localSaleToDto),
  ].sort((a, b) => b.sale_date.localeCompare(a.sale_date));
}
const allSales = (customerId: string, name: string | null, sales: LocalCustomerSale[], localSales: LocalSale[], forMoney = false) =>
  allSalesOf(indexSales(sales.filter((s) => s.customer_id === customerId), localSales.filter((s) => s.customerId === customerId)), customerId, name, forMoney);

// ─── Customer detail ────────────────────────────────────────────────────
export function buildCustomerDetail(input: {
  customer: LocalCustomer;
  payments: LocalCustomerPayment[];
  sales: LocalCustomerSale[];
  localSales: LocalSale[];
  repairs: LocalCustomerRepair[];
  shopName: string | null;
}): { customer: CustomerWithDetails; shopName: string | null } {
  const { customer } = input;
  const dto: CustomerDetailDto = {
    customer: customerDto(customer),
    sales: allSales(customer.id, customer.name, input.sales, input.localSales),
    payments: input.payments
      .filter((p) => p.customer_id === customer.id)
      .sort((a, b) => b.payment_date.localeCompare(a.payment_date))
      .map((p) => ({
        id: p.id,
        amount: p.amount,
        payment_date: p.payment_date,
        notes: p.notes,
        kind: p.kind,
        voided_at: p.voided_at,
        void_reason: p.void_reason,
        recorded_by: p.recorded_by,
        voided_by: p.voided_by,
      })),
    repair_jobs: input.repairs
      .filter((r) => r.customer_id === customer.id)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((r) => ({
        id: r.id,
        ticket_number: r.ticket_number,
        device_model: r.device_model,
        status: r.status,
        final_cost: r.final_cost,
        credit_amount: r.credit_amount,
        collected_at: r.collected_at,
        due_date: r.due_date,
        created_at: r.created_at,
        updated_at: r.updated_at,
      })),
    shop_name: input.shopName,
  };
  return { customer: toCustomerWithDetails(dto), shopName: input.shopName };
}

// ─── Statement (the server's buildStatement, ported) ────────────────────
export interface StatementEntry {
  id: string;
  kind: "sale" | "repair" | "payment" | "write_off";
  date: string;
  /** Positive = adds to what the customer owes; negative = reduces it. */
  amount: number;
  ref: string | null;
}

/**
 * Builds a statement over [from, to]. `currentBalance` is the stored balance: whatever the entries do
 * not explain (debt from before the app, corrections) is folded into the opening balance, so the
 * closing figure always reconciles with the customer's account.
 * KEEP IN STEP with blink-server `buildStatement` (src/lib/pos-customers.ts); same test vectors.
 */
export function buildStatement(entries: StatementEntry[], currentBalance: number, from?: string | null, to?: string | null) {
  const sorted = [...entries].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  const explained = roundMoney(sorted.reduce((s, e) => s + e.amount, 0));
  const carried = roundMoney(currentBalance - explained);
  const fromMs = from ? new Date(from).getTime() : null;
  const toMs = to ? new Date(to).getTime() : null;

  let opening = carried;
  const inRange: StatementEntry[] = [];
  for (const e of sorted) {
    const t = new Date(e.date).getTime();
    if (fromMs !== null && t < fromMs) opening = roundMoney(opening + e.amount);
    else if (toMs !== null && t > toMs) continue;
    else inRange.push(e);
  }

  let running = opening;
  let charges = 0;
  let credits = 0;
  const lines = inRange.map((e) => {
    running = roundMoney(running + e.amount);
    if (e.amount >= 0) charges = roundMoney(charges + e.amount);
    else credits = roundMoney(credits - e.amount);
    return { ...e, balance: running };
  });
  return { opening_balance: opening, closing_balance: running, total_charges: charges, total_credits: credits, lines };
}

/** The account statement the printable page shows (the server's GET /pos/customers/{id}/statement, from local rows). */
export function buildStatementDto(input: {
  customer: LocalCustomer;
  payments: LocalCustomerPayment[];
  sales: LocalCustomerSale[];
  localSales: LocalSale[];
  repairs: LocalCustomerRepair[];
  settings: LocalSettings | undefined;
  from?: string | null;
  to?: string | null;
}): StatementDto {
  const { customer } = input;
  const entries: StatementEntry[] = [];
  for (const s of allSales(customer.id, customer.name, input.sales, input.localSales, true)) {
    if (s.payment_type !== "credit" || s.cancelled_at) continue; // a cancelled sale's debt was removed from the balance
    const charge = roundMoney(s.total_amount - s.discount - s.amount_paid);
    if (charge > 0) entries.push({ id: s.id, kind: "sale", date: s.sale_date, amount: charge, ref: s.receipt_no });
  }
  for (const r of input.repairs) {
    if (r.customer_id === customer.id && r.credit_amount > 0) {
      entries.push({ id: r.id, kind: "repair", date: r.collected_at ?? r.updated_at, amount: r.credit_amount, ref: String(r.ticket_number) });
    }
  }
  for (const p of input.payments) {
    if (p.customer_id === customer.id && !p.voided_at) entries.push({ id: p.id, kind: p.kind, date: p.payment_date, amount: -p.amount, ref: p.notes });
  }
  const st = buildStatement(entries, customer.balance, input.from, input.to);
  const s = input.settings;
  const extra = (s?.pos_settings ?? {}) as Record<string, string | undefined>;
  return {
    customer: customerDto(customer),
    shop: { name: s?.name ?? null, address: extra.address ?? null, phone: s?.phone ?? null, email: extra.email ?? null, logo: s?.logo ?? null },
    from: input.from ?? null,
    to: input.to ?? null,
    ...st,
  };
}

// ─── Debts overview (the server's GET /pos/customers/debts, from local rows) ─
export function buildDebtsOverview(input: {
  customers: LocalCustomer[];
  sales: LocalCustomerSale[];
  localSales: LocalSale[];
  repairs: LocalCustomerRepair[];
  payments: LocalCustomerPayment[];
  suppliers: LocalDebtSupplier[];
  shopName: string | null;
  now?: Date;
}): DebtsOverview {
  const now = input.now ?? new Date();
  const lastPayment = new Map<string, string>();
  for (const p of [...input.payments].sort((a, b) => b.payment_date.localeCompare(a.payment_date))) {
    if (p.kind === "payment" && !p.voided_at && !lastPayment.has(p.customer_id)) lastPayment.set(p.customer_id, p.payment_date);
  }

  const idx = indexSales(input.sales, input.localSales);
  const repairsBy = new Map<string, LocalCustomerRepair[]>();
  for (const r of input.repairs) {
    const list = repairsBy.get(r.customer_id);
    if (list) list.push(r);
    else repairsBy.set(r.customer_id, [r]);
  }
  const buckets = emptyBuckets();
  const customers = input.customers
    // Float residue can leave a "paid" customer at 0.0000001.
    .filter((c) => roundMoney(c.balance) > 0)
    .map((c): CustomerDebtRow => {
      const charges: CreditSaleForAging[] = [
        ...allSalesOf(idx, c.id, c.name, true)
          .filter((s) => s.payment_type === "credit" && !s.cancelled_at)
          .map((s) => ({ id: s.id, saleDate: s.sale_date, dueDate: s.due_date, totalAmount: s.total_amount, discount: s.discount, amountPaid: s.amount_paid })),
        ...(repairsBy.get(c.id) ?? [])
          .map((r) => repairCreditAsCharge({ id: r.id, collectedAt: r.collected_at, dueDate: r.due_date, creditAmount: r.credit_amount, updatedAt: r.updated_at }))
          .filter((r): r is CreditSaleForAging => r !== null),
      ];
      const aging = ageCustomerDebt(c.balance, charges, c.created_at ?? c.updated_at, now);
      for (const b of AGING_BUCKETS) buckets[b] = roundMoney(buckets[b] + aging.buckets[b]);
      return {
        id: c.id,
        name: c.name,
        phone: c.phone,
        balance: aging.outstanding,
        creditLimit: c.credit_limit,
        overdueAmount: aging.overdueAmount,
        oldestAgeDays: aging.oldestAgeDays,
        nextDueDate: iso(aging.nextDueDate),
        lastPaymentDate: lastPayment.get(c.id) ?? null,
        lastRemindedAt: c.last_reminded_at ?? null,
      };
    })
    // Most urgent first: overdue money, then the largest balances.
    .sort((a, b) => b.overdueAmount - a.overdueAmount || b.balance - a.balance);

  const suppliers = input.suppliers
    .filter((s) => roundMoney(s.balance) > 0)
    .sort((a, b) => b.balance - a.balance)
    .map((s): SupplierDebtRow => ({ id: s.id, name: s.name, phone: s.phone, balance: roundMoney(s.balance), lastPaymentDate: s.last_payment_date }));

  const sum = (xs: number[]) => roundMoney(xs.reduce((a, b) => a + b, 0));
  return {
    receivable: sum(customers.map((c) => c.balance)),
    overdue: sum(customers.map((c) => c.overdueAmount)),
    payable: sum(suppliers.map((s) => s.balance)),
    buckets,
    customers,
    suppliers,
    shopName: input.shopName,
  };
}
