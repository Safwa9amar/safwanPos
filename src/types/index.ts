import { Sale as PrismaSale, SaleItem as PrismaSaleItem, Supplier as PrismaSupplier, PurchaseOrder as PrismaPurchaseOrder, PurchaseOrderItem as PrismaPurchaseOrderItem, Product as PrismaProduct, Category as PrismaCategory, Customer as PrismaCustomer, Payment as PrismaPayment, User as PrismaUser, Report as PrismaReport, Barcode as PrismaBarcode, SupplierPayment, SupplierCredit, DirectPurchase as PrismaDirectPurchase, DirectPurchaseItem as PrismaDirectPurchaseItem, CapitalEntry as PrismaCapitalEntry, PurchasePriceHistory, CompanyProfile } from '@prisma/client';

export type Product = PrismaProduct;
export type Category = PrismaCategory;
export type User = Omit<PrismaUser, 'password'>;
export type Report = PrismaReport;
export type Barcode = PrismaBarcode;
export type CapitalEntry = PrismaCapitalEntry;

export interface ProductWithCategory extends PrismaProduct {
    category: PrismaCategory | null;
}

export interface ProductWithCategoryAndBarcodes extends ProductWithCategory {
    barcodes: Barcode[];
    priceHistory: PurchasePriceHistory[];
}

export type CartItem = {
  productId: string;
  name: string;
  price: number;
  quantity: number;
  stock: number;
  unit: 'EACH' | 'KG' | 'G' | 'L' | 'ML';
  discount?: number;
};

export interface SaleItem extends PrismaSaleItem {
    product: {
        name: string;
        unit: string;
    };
}

export interface SaleWithItemsAndCustomer extends PrismaSale {
    items: SaleItem[];
    customer: { name: string } | null;
}

export interface Sale extends PrismaSale {
    items: SaleItem[];
    user: { name: string | null; companyProfile: CompanyProfile | null; };
    customer: { name: string | null; phone: string | null } | null;
    /**
     * The staff member who rang the sale up, when one was recorded.
     *
     * `user` is the tenant that owns the row — the shop — so it names the owner
     * on every sale, including ones a cashier made. Optional because sales
     * predating cashier attribution have no `cashierId`, and because not every
     * query selects the relation.
     */
    cashier?: { name: string | null } | null;
}

export type Supplier = PrismaSupplier;

export interface PurchaseOrderItem extends PrismaPurchaseOrderItem {
    product: Product;
}

export interface PurchaseOrder extends PrismaPurchaseOrder {
    items: PurchaseOrderItem[];
    supplier: Supplier;
}

export interface SupplierWithDetails extends Supplier {
    purchaseOrders: PurchaseOrder[];
    payments: SupplierPayment[];
    credits: SupplierCredit[];
}

export type Customer = PrismaCustomer;
export type Payment = PrismaPayment;

/** A payment together with the staff member who recorded it, when known. */
export interface PaymentWithCashier extends PrismaPayment {
    cashier?: { name: string | null } | null;
    /** Who voided the entry, when it has been voided. */
    voidedBy?: { name: string | null } | null;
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
    sales: SaleWithItemsAndCustomer[];
    payments: PaymentWithCashier[];
    repairJobs: CustomerRepairSummary[];
}

export interface DirectPurchaseItem extends PrismaDirectPurchaseItem {
    product: Product;
}
export interface DirectPurchase extends PrismaDirectPurchase {
    items: DirectPurchaseItem[];
}

/**
 * A user as it is safe to send to the browser.
 *
 * `password` (a bcrypt hash) and the verification / reset tokens are stripped.
 * Components that display or edit users should take this, never the raw Prisma
 * `User`, so that requiring the password hash in a prop type can never again be
 * the reason a query returns it.
 */
export type SafeUser = Omit<
  PrismaUser,
  "password" | "emailVerificationToken" | "passwordResetToken" | "passwordResetTokenExpires"
>;
