/** Sales view models + the wire shapes of blink-server `/pos/sales`. */
import type { CompanyProfile } from "@/lib/blink/types/settings";
import type { SaleReturnRecord } from "@/components/reports/sale-history-types";
import { parseStampSettings } from "@/lib/invoice/stamp-duty";
import { parseVatSettings } from "@/lib/vat";

export type PaymentType = "CASH" | "CARD" | "CREDIT";

/** One content line of a pack (per ONE pack). */
export interface ApiPackContent {
  product_id: string | null;
  name: string;
  quantity: number;
  free_qty: number;
}

export interface ApiSaleItem {
  id: string;
  product_id: string | null;
  pack_id?: string | null;
  pack_items?: ApiPackContent[] | null;
  product_title: string;
  unit: string;
  quantity: number;
  price: number;
  discount: number;
  unit_cost: number | null;
}

export interface ApiSale {
  id: string;
  receipt_no: string;
  sale_date: string;
  total_amount: number;
  discount: number;
  final_amount: number;
  payment_type: "cash" | "card" | "credit";
  amount_paid: number;
  debt: number;
  due_date: string | null;
  customer_id: string | null;
  customer: { id: string; name: string; phone: string | null } | null;
  staff_id: string | null;
  staff_name: string | null;
  items: ApiSaleItem[];
}

export interface ApiSaleStore {
  name: string;
  logo: string | null;
  phone: string | null;
  pos_settings: Record<string, unknown>;
}

export interface SaleItem {
  id: string;
  saleId: string;
  productId: string | null;
  quantity: number;
  price: number;
  discount: number;
  unitCost: number | null;
  product: { name: string; unit: string };
  /** Pack lines: the pack's id and what ONE pack contains. */
  packId?: string | null;
  packItems?: PackContent[] | null;
  /** The list price, when the cashier changed this line's price at the till (`price` is what was charged). */
  listPrice?: number | null;
  /** Quantity given back by partial returns (absent: none). */
  returnedQuantity?: number;
}

export interface PackContent {
  /** The product behind the line (absent on old carts and on sale history): lets the tiles count a pack's stock. */
  productId?: string;
  name: string;
  quantity: number;
  freeQty: number;
}

/** A pack the till can sell, priced server-side (GET /pos/sales/packs). */
export interface ApiSellablePack {
  id: string;
  name: string;
  description: string | null;
  image: string | null;
  price: number;
  original_price: number;
  savings: number;
  discount_percent: number;
  item_count: number;
  max_sellable: number;
  items: {
    product_id: string;
    name: string;
    image: string | null;
    unit_price: number;
    quantity: number;
    free_qty: number;
    stock: number;
  }[];
}

export interface SellablePack {
  id: string;
  name: string;
  description: string | null;
  image: string | null;
  price: number;
  originalPrice: number;
  savings: number;
  discountPercent: number;
  /** Packs the current stock can cover. */
  maxSellable: number;
  items: PackContent[];
}

export function toSellablePack(p: ApiSellablePack): SellablePack {
  return {
    id: p.id,
    name: p.name,
    description: p.description,
    image: p.image,
    price: p.price,
    originalPrice: p.original_price,
    savings: p.savings,
    discountPercent: p.discount_percent,
    maxSellable: p.max_sellable,
    items: p.items.map((i) => ({ productId: i.product_id, name: i.name, quantity: i.quantity, freeQty: i.free_qty })),
  };
}

export const toPackContents = (items: ApiPackContent[] | null | undefined): PackContent[] | null =>
  items ? items.map((i) => ({ name: i.name, quantity: i.quantity, freeQty: i.free_qty })) : null;

/** "2x Milk +1 free, 1x Bread" — contents of ONE pack on a single line. */
export function packContentsLabel(items: readonly PackContent[], freeWord = "free"): string {
  return items.map((i) => `${i.quantity}x ${i.name}${i.freeQty > 0 ? ` +${i.freeQty} ${freeWord}` : ""}`).join(", ");
}

/** The sale as the receipt and history components use it. */
export interface Sale {
  id: string;
  receiptNo: string;
  /** Blink store id. */
  userId: string;
  cashierId: string | null;
  totalAmount: number;
  discount: number;
  paymentType: PaymentType;
  saleDate: Date;
  customerId: string | null;
  amountPaid: number;
  dueDate: Date | null;
  items: SaleItem[];
  user: { name: string | null; companyProfile: CompanyProfile | null };
  customer: { name: string | null; phone: string | null } | null;
  cashier: { name: string | null } | null;
  /** Value given back by partial returns (absent: none) and the returns themselves. */
  returnedAmount?: number;
  returns?: SaleReturnRecord[];
}

const str = (v: unknown) => (typeof v === "string" && v ? v : null);

export function toCompanyProfile(store: ApiSaleStore): CompanyProfile {
  const s = store.pos_settings ?? {};
  return {
    name: store.name || null,
    logoUrl: store.logo,
    phone: store.phone,
    address: str(s.address),
    email: str(s.email),
    website: str(s.website),
    taxId1Label: str(s.tax_id1_label),
    taxId1Value: str(s.tax_id1_value),
    taxId2Label: str(s.tax_id2_label),
    taxId2Value: str(s.tax_id2_value),
    taxId3Label: str(s.tax_id3_label),
    taxId3Value: str(s.tax_id3_value),
    taxId4Label: str(s.tax_id4_label),
    taxId4Value: str(s.tax_id4_value),
    invoicePrefix: str(s.invoice_prefix),
    invoiceTitle: str(s.invoice_title),
    invoiceFooter: str(s.invoice_footer),
    ...parseVatSettings(s),
    ...parseStampSettings(s),
  };
}

export function toSale(s: ApiSale, store?: ApiSaleStore, storeId = ""): Sale {
  return {
    id: s.id,
    receiptNo: s.receipt_no,
    userId: storeId,
    cashierId: s.staff_id,
    totalAmount: s.total_amount,
    discount: s.discount,
    paymentType: s.payment_type.toUpperCase() as PaymentType,
    saleDate: new Date(s.sale_date),
    customerId: s.customer_id,
    amountPaid: s.amount_paid,
    dueDate: s.due_date ? new Date(s.due_date) : null,
    items: s.items.map((i) => ({
      id: i.id,
      saleId: s.id,
      productId: i.product_id,
      quantity: i.quantity,
      price: i.price,
      discount: i.discount,
      unitCost: i.unit_cost,
      product: { name: i.product_title, unit: i.unit.toUpperCase() },
      packId: i.pack_id ?? null,
      packItems: toPackContents(i.pack_items),
    })),
    user: { name: store?.name ?? null, companyProfile: store ? toCompanyProfile(store) : null },
    customer: s.customer ? { name: s.customer.name, phone: s.customer.phone } : null,
    cashier: s.staff_name ? { name: s.staff_name } : null,
  };
}
