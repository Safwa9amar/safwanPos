/**
 * Repairs view models (camelCase, `Date`s — what the components already use) and the mappers from
 * blink-server `/pos/repairs/*` rows (snake_case, ISO strings). Pure: no server-only imports.
 */
import { computeRepairTotals, warrantyStatus } from "@/lib/repairs";
import type { RepairStats } from "@/lib/repair-stats";

export type RepairPaymentKind = "DEPOSIT" | "PAYMENT" | "REFUND";
export type RepairPaymentMethod = "CASH" | "CARD" | "CREDIT";

// ─── Wire helpers ───────────────────────────────────────────────────

const DATE_KEY = /(_at|_date|^until)$/;
const camelKey = (k: string) => k.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());

/** snake_case → camelCase keys (deep); `*_at` / `*_date` ISO strings become `Date`s. */
export function camelize<T = any>(value: unknown): T {
  if (Array.isArray(value)) return value.map((v) => camelize(v)) as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[camelKey(k)] = DATE_KEY.test(k) && typeof v === "string" ? new Date(v) : camelize(v);
    }
    return out as T;
  }
  return value as T;
}

const upper = <T extends string>(v: string) => v.toUpperCase() as T;

// ─── View models ────────────────────────────────────────────────────

export interface RepairJobRow {
  id: string;
  /** 0 while the ticket exists only on this till: it then carries `ticketRef` (see lib/offline/repairs-data). */
  ticketNumber: number;
  ticketRef?: string | null;
  customerName: string;
  customerPhone: string;
  customerId: string | null;
  deviceModel: string;
  imei: string | null;
  reportedProblem: string;
  notes: string | null;
  status: string;
  estimatedCost: number | null;
  finalCost: number | null;
  boxNumber: number | null;
  deviceCondition: string | null;
  accessories: string | null;
  laborCost: number;
  discount: number;
  readyAt: Date | null;
  notifiedAt: Date | null;
  collectedAt: Date | null;
  creditAmount: number;
  dueDate: Date | null;
  warrantyDays: number;
  warrantyOfId: string | null;
  paidAmount: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface RepairPartRow {
  id: string;
  jobId: string;
  description: string;
  quantity: number;
  unitCost: number;
  unitPrice: number;
  productId: string | null;
  purchaseItemId: string | null;
  createdAt: Date;
  /** The receipt this part was bought on, when it was. */
  purchaseItem: { purchase: { id: string; receiptNumber: string | null; supplier: { name: string } } } | null;
}

export interface RepairPaymentRow {
  id: string;
  jobId: string;
  kind: RepairPaymentKind;
  amount: number;
  method: RepairPaymentMethod;
  createdAt: Date;
  cashier: { name: string } | null;
}

export interface RepairEventRow {
  id: string;
  jobId: string;
  status: string;
  note: string | null;
  createdAt: Date;
  by: { name: string } | null;
}

export type RepairTotalsAndWarranty = {
  totals: ReturnType<typeof computeRepairTotals>;
  warranty: ReturnType<typeof warrantyStatus>;
};

export type RepairJobListItem = Omit<RepairJobRow, never> & {
  parts: { quantity: number; unitCost: number; unitPrice: number }[];
  payments: { kind: RepairPaymentKind; amount: number }[];
} & RepairTotalsAndWarranty;

export type RepairJobDetail = RepairJobRow & {
  passcode: string | null;
  customer: { id: string; name: string; phone: string | null; balance: number; creditLimit: number | null } | null;
  events: RepairEventRow[];
  parts: RepairPartRow[];
  payments: RepairPaymentRow[];
  warrantyOf: { id: string; ticketNumber: number; ticketRef?: string | null } | null;
  warrantyReturns: { id: string; ticketNumber: number; ticketRef?: string | null; status: string; createdAt: Date }[];
} & RepairTotalsAndWarranty;

export interface RepairFormOptions {
  customers: { id: string; name: string; phone: string | null; balance: number; creditLimit: number | null }[];
  products: { id: string; name: string; price: number; stock: number; lastCost: number }[];
}

// ─── Mappers ────────────────────────────────────────────────────────

const payment = (p: { kind: string; amount: number }) => ({ kind: upper<RepairPaymentKind>(p.kind), amount: Number(p.amount) });

export function toListItem(api: Record<string, unknown>): RepairJobListItem {
  const { parts, payments, ...job } = camelize<any>(api);
  const mappedParts = (parts ?? []) as RepairJobListItem["parts"];
  const mappedPayments = ((payments ?? []) as { kind: string; amount: number }[]).map(payment);
  const row = job as RepairJobRow;
  return {
    ...row,
    parts: mappedParts,
    payments: mappedPayments,
    totals: computeRepairTotals({ ...row, parts: mappedParts, payments: mappedPayments }),
    warranty: warrantyStatus(row),
  };
}

export function toDetail(api: Record<string, unknown>): RepairJobDetail {
  const { events, parts, payments, warrantyOf, warrantyReturns, customer, ...job } = camelize<any>(api);
  const mappedEvents: RepairEventRow[] = (events ?? []).map(({ byName, ...e }: any) => ({ ...e, by: byName ? { name: byName } : null }));
  const mappedParts: RepairPartRow[] = (parts ?? []).map(({ sourcePurchase, ...p }: any) => ({
    ...p,
    purchaseItem: sourcePurchase
      ? {
          purchase: {
            id: sourcePurchase.purchaseId,
            receiptNumber: sourcePurchase.receiptNumber ?? null,
            supplier: { name: sourcePurchase.supplierName ?? "" },
          },
        }
      : null,
  }));
  const mappedPayments: RepairPaymentRow[] = (payments ?? []).map(({ cashierName, ...p }: any) => ({
    ...p,
    kind: upper<RepairPaymentKind>(p.kind),
    method: upper<RepairPaymentMethod>(p.method),
    cashier: cashierName ? { name: cashierName } : null,
  }));
  const row = job as RepairJobRow & { passcode: string | null };
  return {
    ...row,
    customer: customer ?? null,
    events: mappedEvents,
    parts: mappedParts,
    payments: mappedPayments,
    warrantyOf: warrantyOf ?? null,
    warrantyReturns: warrantyReturns ?? [],
    totals: computeRepairTotals({ ...row, parts: mappedParts, payments: mappedPayments }),
    warranty: warrantyStatus(row),
  };
}

export function toFormOptions(api: { customers: any[]; products: any[] }): RepairFormOptions {
  return {
    customers: api.customers.map((c) => camelize(c)),
    products: api.products.map((p) => ({ id: p.id, name: p.title, price: Number(p.price), stock: Number(p.stock), lastCost: Number(p.last_cost) })),
  };
}

export function toStats(api: Record<string, any>): RepairStats {
  return {
    ...camelize<RepairStats>(api),
    // camelize turns the bucket keys ("2026-09-01") into themselves; keep the series as plain rows.
    series: api.series,
  };
}

// ─── Part purchases ─────────────────────────────────────────────────

export interface PartPurchaseItemRow {
  id: string;
  purchaseId: string;
  description: string;
  quantity: number;
  unitCost: number;
  repairPart: { id: string; unitPrice: number; job: { id: string; ticketNumber: number; ticketRef?: string | null; deviceModel: string } } | null;
}

export interface PartPurchaseRow {
  id: string;
  supplierId: string;
  receiptNumber: string | null;
  purchaseDate: Date;
  totalAmount: number;
  amountPaid: number;
  notes: string | null;
  supplier: { id: string; name: string; balance: number };
  items: PartPurchaseItemRow[];
  receiptImage: { id: string } | null;
  createdBy: { name: string } | null;
}

export interface PartPurchaseListData {
  purchases: PartPurchaseRow[];
  stores: { id: string; name: string; phone: string; balance: number }[];
  openJobs: { id: string; ticketNumber: number; ticketRef?: string | null; deviceModel: string; customerName: string }[];
}

export function toPurchaseList(api: Record<string, any>): PartPurchaseListData {
  const { purchases, stores, openJobs } = camelize<any>(api);
  return {
    purchases: (purchases ?? []).map(({ hasImage, createdByName, ...p }: any) => ({
      ...p,
      receiptImage: hasImage ? { id: p.id } : null,
      createdBy: createdByName ? { name: createdByName } : null,
    })),
    stores: stores ?? [],
    openJobs: openJobs ?? [],
  };
}

/** What the receipt scanner read (camelCase). */
export interface ReceiptScan {
  isReceipt: boolean;
  storeName: string | null;
  storePhone: string | null;
  receiptNumber: string | null;
  date: string | null;
  items: { description: string; quantity: number; unitPrice: number }[];
  total: number | null;
  amountPaid: number | null;
}
