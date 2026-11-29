/**
 * Suppliers + purchases view models for Blink POS.
 *
 * blink-server `/pos/suppliers/*` speaks snake_case with lower-case enums; the
 * screens (ported from the Prisma app) use camelCase rows, `Date` objects and
 * UPPER_CASE statuses. The `to*` mappers below convert the former into the latter
 * so components change as little as possible.
 */
// ─── Wire (API) rows ────────────────────────────────────────────────
export interface ApiSupplier {
  id: string;
  name: string;
  contact_name: string | null;
  email: string | null;
  phone: string;
  address: string | null;
  tax_id: string | null;
  balance: number;
  category: string | null;
  payment_terms: string | null;
  delivery_schedule: string | null;
  communication_channel: string | null;
  status: "active" | "inactive";
  logo_url: string | null;
  contract_start_date: string | null;
  contract_end_date: string | null;
  monthly_supply_quota: number | null;
  quality_rating: number | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}
export interface ApiPayment {
  id: string;
  supplier_id: string;
  amount: number;
  payment_date: string;
  notes: string | null;
}
export interface ApiCredit {
  id: string;
  supplier_id: string;
  amount: number;
  reason: string;
  adjustment_date: string;
}
export interface ApiPoItem {
  id: string;
  purchase_order_id: string;
  product_id: string | null;
  product_title: string;
  quantity: number;
  received_quantity: number;
  cost_price: number;
}
export interface ApiPurchaseOrder {
  id: string;
  supplier_id: string;
  order_date: string;
  expected_delivery_date: string | null;
  status: "pending" | "partially_received" | "completed" | "cancelled";
  total_cost: number;
  notes: string | null;
  items: ApiPoItem[];
}
export interface ApiDirectPurchase {
  id: string;
  vendor_name: string | null;
  notes: string | null;
  total_cost: number;
  purchase_date: string;
  items: {
    id: string;
    product_id: string | null;
    product_title: string;
    quantity: number;
    cost_price: number;
  }[];
}
export interface ApiProductOption {
  id: string;
  title: string;
  barcode: string;
  stock: number;
  cost_price: number | null;
  price: number;
  pos_price: number | null;
  sale_unit: string;
  image: string;
}

// ─── View models ────────────────────────────────────────────────────
export type SupplierStatus = "ACTIVE" | "INACTIVE";
export type PurchaseOrderStatus = "PENDING" | "PARTIALLY_RECEIVED" | "COMPLETED" | "CANCELLED";

export interface Supplier {
  id: string;
  name: string;
  contactName: string | null;
  email: string | null;
  phone: string;
  address: string | null;
  taxId: string | null;
  balance: number;
  category: string | null;
  paymentTerms: string | null;
  deliverySchedule: string | null;
  communicationChannel: string | null;
  status: SupplierStatus;
  logoUrl: string | null;
  contractStartDate: Date | null;
  contractEndDate: Date | null;
  monthlySupplyQuota: number | null;
  qualityRating: number | null;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
}
export interface SupplierPayment {
  id: string;
  supplierId: string;
  amount: number;
  paymentDate: Date;
  notes: string | null;
}
export interface SupplierCredit {
  id: string;
  supplierId: string;
  amount: number;
  reason: string;
  adjustmentDate: Date;
}
export interface PurchaseOrderItem {
  id: string;
  purchaseOrderId: string;
  productId: string | null;
  quantity: number;
  receivedQuantity: number;
  costPrice: number;
  /** Name snapshot — survives the merchant deleting the product in the app. */
  product: { id: string | null; name: string };
}
export interface PurchaseOrder {
  id: string;
  supplierId: string;
  orderDate: Date;
  expectedDeliveryDate: Date | null;
  status: PurchaseOrderStatus;
  totalCost: number;
  notes: string | null;
  items: PurchaseOrderItem[];
}
export interface SupplierWithDetails extends Supplier {
  purchaseOrders: PurchaseOrder[];
  payments: SupplierPayment[];
  credits: SupplierCredit[];
}
export interface DirectPurchaseItem {
  id: string;
  productId: string | null;
  quantity: number;
  costPrice: number;
  product: { id: string | null; name: string };
}
export interface DirectPurchase {
  id: string;
  /** The shop the goods were bought from (`vendor_name`). */
  storeName: string | null;
  notes: string | null;
  totalCost: number;
  purchaseDate: Date;
  items: DirectPurchaseItem[];
}
/** A store product as offered by the PO / direct-purchase pickers. */
export interface ProductOption {
  id: string;
  name: string;
  barcode: string;
  stock: number;
  costPrice: number | null;
  /** Till price: `pos_price ?? price`. */
  price: number;
  unit: string;
  image: string;
}

// ─── Mappers ────────────────────────────────────────────────────────
const d = (s: string | null | undefined) => (s ? new Date(s) : null);

export function toSupplier(r: ApiSupplier): Supplier {
  return {
    id: r.id,
    name: r.name,
    contactName: r.contact_name,
    email: r.email,
    phone: r.phone,
    address: r.address,
    taxId: r.tax_id,
    balance: Number(r.balance),
    category: r.category,
    paymentTerms: r.payment_terms,
    deliverySchedule: r.delivery_schedule,
    communicationChannel: r.communication_channel,
    status: r.status === "inactive" ? "INACTIVE" : "ACTIVE",
    logoUrl: r.logo_url,
    contractStartDate: d(r.contract_start_date),
    contractEndDate: d(r.contract_end_date),
    monthlySupplyQuota: r.monthly_supply_quota,
    qualityRating: r.quality_rating,
    notes: r.notes,
    createdAt: new Date(r.created_at),
    updatedAt: new Date(r.updated_at),
  };
}
export const toPayment = (r: ApiPayment): SupplierPayment => ({
  id: r.id,
  supplierId: r.supplier_id,
  amount: Number(r.amount),
  paymentDate: new Date(r.payment_date),
  notes: r.notes,
});
export const toCredit = (r: ApiCredit): SupplierCredit => ({
  id: r.id,
  supplierId: r.supplier_id,
  amount: Number(r.amount),
  reason: r.reason,
  adjustmentDate: new Date(r.adjustment_date),
});
export const toPurchaseOrder = (r: ApiPurchaseOrder): PurchaseOrder => ({
  id: r.id,
  supplierId: r.supplier_id,
  orderDate: new Date(r.order_date),
  expectedDeliveryDate: d(r.expected_delivery_date),
  status: r.status.toUpperCase() as PurchaseOrderStatus,
  totalCost: Number(r.total_cost),
  notes: r.notes,
  items: [...(r.items ?? [])].map((i) => ({
    id: i.id,
    purchaseOrderId: i.purchase_order_id,
    productId: i.product_id,
    quantity: Number(i.quantity),
    receivedQuantity: Number(i.received_quantity),
    costPrice: Number(i.cost_price),
    product: { id: i.product_id, name: i.product_title },
  })),
});
export const toDirectPurchase = (r: ApiDirectPurchase): DirectPurchase => ({
  id: r.id,
  storeName: r.vendor_name,
  notes: r.notes,
  totalCost: Number(r.total_cost),
  purchaseDate: new Date(r.purchase_date),
  items: (r.items ?? []).map((i) => ({
    id: i.id,
    productId: i.product_id,
    quantity: Number(i.quantity),
    costPrice: Number(i.cost_price),
    product: { id: i.product_id, name: i.product_title },
  })),
});
export const toProductOption = (r: ApiProductOption): ProductOption => ({
  id: r.id,
  name: r.title,
  barcode: r.barcode,
  stock: Number(r.stock),
  costPrice: r.cost_price,
  price: Number(r.pos_price ?? r.price),
  unit: r.sale_unit,
  image: r.image,
});
