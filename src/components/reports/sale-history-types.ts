import type { Prisma } from "@prisma/client";

/**
 * One row of the sales history, exactly as `getSalesHistory` returns it.
 *
 * It is deliberately wider than `SaleWithItemsAndCustomer`: it also carries the
 * cashier who rang the sale up, the customer's phone, and the shop's invoice
 * header. Those extras are what let a past sale be reprinted through the same
 * `<Receipt>` the POS prints, so this type is structurally assignable to the
 * `Sale` type that component takes.
 *
 * Derived from the query rather than hand-written, so widening the `include`
 * and forgetting to update a component is a type error rather than a runtime
 * `undefined`.
 */
export type SaleHistoryRow = Prisma.SaleGetPayload<{
  include: {
    items: { include: { product: { select: { name: true; unit: true } } } };
    customer: { select: { name: true; phone: true } };
    cashier: { select: { name: true } };
    user: { select: { name: true; companyProfile: true } };
  };
}>;
