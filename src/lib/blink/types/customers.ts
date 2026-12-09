/**
 * Customers & debts — wire shapes of blink-server `/pos/customers/*` (snake_case)
 * and the camelCase view models the screens use (Dates, uppercase enums as the
 * old Prisma rows had them).
 */

// ─── Wire ───────────────────────────────────────────────────────────
export interface CustomerDto {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  nif?: string | null;
  nis?: string | null;
  rc?: string | null;
  ai?: string | null;
  balance: number;
  credit_limit: number | null;
  last_reminded_at: string | null;
  blink_user_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface CustomerListDto {
  customers: CustomerDto[];
  total_debt: number;
}

export interface CustomerDetailDto {
  customer: CustomerDto;
  sales: {
    id: string;
    receipt_no: string;
    sale_date: string;
    payment_type: "cash" | "card" | "credit";
    total_amount: number;
    discount: number;
    amount_paid: number;
    due_date: string | null;
    customer_name: string | null;
    cancelled_at: string | null;
    items: {
      id: string;
      product_id: string | null;
      product_title: string;
      unit: string;
      quantity: number;
      price: number;
      discount: number;
    }[];
  }[];
  payments: {
    id: string;
    amount: number;
    payment_date: string;
    notes: string | null;
    kind: "payment" | "write_off";
    voided_at: string | null;
    void_reason: string | null;
    recorded_by: string | null;
    voided_by: string | null;
  }[];
  repair_jobs: {
    id: string;
    ticket_number: number;
    device_model: string;
    status: string;
    final_cost: number | null;
    credit_amount: number;
    collected_at: string | null;
    due_date: string | null;
    created_at: string;
    updated_at: string;
  }[];
  shop_name: string | null;
}

export interface StatementDto {
  customer: CustomerDto;
  shop: {
    name: string | null;
    address: string | null;
    phone: string | null;
    email: string | null;
    logo: string | null;
  };
  from: string | null;
  to: string | null;
  opening_balance: number;
  closing_balance: number;
  total_charges: number;
  total_credits: number;
  lines: {
    id: string;
    kind: "sale" | "repair" | "payment" | "write_off";
    date: string;
    amount: number;
    ref: string | null;
    balance: number;
  }[];
}

export interface DebtsDto {
  receivable: number;
  overdue: number;
  payable: number;
  buckets: { current: number; days31to60: number; days61to90: number; over90: number };
  customers: {
    id: string;
    name: string;
    phone: string | null;
    balance: number;
    credit_limit: number | null;
    overdue_amount: number;
    oldest_age_days: number;
    next_due_date: string | null;
    last_payment_date: string | null;
    last_reminded_at: string | null;
  }[];
  suppliers: {
    id: string;
    name: string;
    phone: string | null;
    balance: number;
    last_payment_date: string | null;
  }[];
  shop_name: string | null;
}

export interface BalanceChangeDto {
  success: boolean;
  customer_id: string;
  balance: number;
  payment_id: string | null;
}

// ─── View models ────────────────────────────────────────────────────
export interface Customer {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  /** Legal ids printed on invoices. */
  nif: string | null;
  nis: string | null;
  rc: string | null;
  ai: string | null;
  balance: number;
  /** null = no limit; 0 = no credit at all. */
  creditLimit: number | null;
  lastRemindedAt: Date | null;
  blinkUserId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CustomerSaleItem {
  id: string;
  quantity: number;
  price: number;
  discount: number;
  product: { name: string; unit: string };
}

export interface CustomerSale {
  id: string;
  /** The short reference printed on the receipt. */
  receiptNo: string;
  saleDate: Date;
  paymentType: "CASH" | "CARD" | "CREDIT";
  /** Stored BEFORE the discount. */
  totalAmount: number;
  discount: number;
  amountPaid: number;
  dueDate: Date | null;
  /** Set when the sale was cancelled / refunded: it no longer counts as debt. */
  cancelledAt: Date | null;
  items: CustomerSaleItem[];
  customer: { name: string } | null;
}

export interface CustomerPayment {
  id: string;
  amount: number;
  paymentDate: Date;
  notes: string | null;
  kind: "PAYMENT" | "WRITE_OFF";
  voidedAt: Date | null;
  voidReason: string | null;
  /** Who took the money. */
  cashier: { name: string | null } | null;
  /** Who voided the entry. */
  voidedBy: { name: string | null } | null;
}

/** A repair as it appears in a customer's history. */
export interface CustomerRepairSummary {
  id: string;
  ticketNumber: number;
  deviceModel: string;
  status: string;
  finalCost: number | null;
  /** Left on the customer's account at collection. */
  creditAmount: number;
  collectedAt: Date | null;
  dueDate: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CustomerWithDetails extends Customer {
  sales: CustomerSale[];
  payments: CustomerPayment[];
  repairJobs: CustomerRepairSummary[];
}

const d = (v: string | null): Date | null => (v ? new Date(v) : null);

export function toCustomer(c: CustomerDto): Customer {
  return {
    id: c.id,
    name: c.name,
    phone: c.phone,
    email: c.email,
    address: c.address,
    nif: c.nif ?? null,
    nis: c.nis ?? null,
    rc: c.rc ?? null,
    ai: c.ai ?? null,
    balance: c.balance,
    creditLimit: c.credit_limit,
    lastRemindedAt: d(c.last_reminded_at),
    blinkUserId: c.blink_user_id,
    createdAt: new Date(c.created_at),
    updatedAt: new Date(c.updated_at),
  };
}

export function toCustomerWithDetails(dto: CustomerDetailDto): CustomerWithDetails {
  return {
    ...toCustomer(dto.customer),
    sales: dto.sales.map((s) => ({
      id: s.id,
      receiptNo: s.receipt_no,
      saleDate: new Date(s.sale_date),
      paymentType: s.payment_type.toUpperCase() as CustomerSale["paymentType"],
      totalAmount: s.total_amount,
      discount: s.discount,
      amountPaid: s.amount_paid,
      dueDate: d(s.due_date),
      cancelledAt: d(s.cancelled_at),
      items: s.items.map((i) => ({
        id: i.id,
        quantity: i.quantity,
        price: i.price,
        discount: i.discount,
        product: { name: i.product_title, unit: i.unit },
      })),
      customer: s.customer_name ? { name: s.customer_name } : null,
    })),
    payments: dto.payments.map((p) => ({
      id: p.id,
      amount: p.amount,
      paymentDate: new Date(p.payment_date),
      notes: p.notes,
      kind: p.kind === "write_off" ? "WRITE_OFF" : "PAYMENT",
      voidedAt: d(p.voided_at),
      voidReason: p.void_reason,
      cashier: p.recorded_by ? { name: p.recorded_by } : null,
      voidedBy: p.voided_by ? { name: p.voided_by } : null,
    })),
    repairJobs: dto.repair_jobs.map((r) => ({
      id: r.id,
      ticketNumber: r.ticket_number,
      deviceModel: r.device_model,
      status: r.status,
      finalCost: r.final_cost,
      creditAmount: r.credit_amount,
      collectedAt: d(r.collected_at),
      dueDate: d(r.due_date),
      createdAt: new Date(r.created_at),
      updatedAt: new Date(r.updated_at),
    })),
  };
}
