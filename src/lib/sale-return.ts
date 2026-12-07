import { roundMoney } from "@/lib/money";

/**
 * Partial returns of a sale: the maths the return dialog shows BEFORE the server answers. The server
 * (`POST /pos/sales/{id}/returns`, SQL `pos_return_sale_items`) is the truth; these figures only inform
 * the cashier, and use the same rules so they normally match to the cent.
 *
 * A sale's stored `totalAmount` is the subtotal BEFORE the whole-sale discount (what the shop took is
 * `totalAmount - discount`, see the history page and the receipt). So a returned line is refunded at its
 * share of the discount: `qty × price × (1 − discount / totalAmount)`.
 */

/** Weighed products carry 3 decimals. */
export const QTY_DECIMALS = 3;
const QTY_FACTOR = 10 ** QTY_DECIMALS;

/** Rounds a quantity to 3 decimals (kills 0.1 + 0.2 style residues). */
export const roundQty = (n: number): number => (Number.isFinite(n) ? Math.round((n + Number.EPSILON) * QTY_FACTOR) / QTY_FACTOR : 0);

/** What is left to return of a line: sold − already returned, never below 0. */
export function returnableQty(sold: number, alreadyReturned: number | null | undefined): number {
  return Math.max(0, roundQty(sold - (alreadyReturned ?? 0)));
}

/** The share of the whole-sale discount (0 … 1); 0 when there is no discount or the subtotal is 0. */
export function discountRatio(totalAmount: number, discount: number): number {
  if (!(discount > 0) || !(totalAmount > 0)) return 0;
  return Math.min(1, discount / totalAmount);
}

/** Refund of `quantity` of a line: rounded line value, then reduced by the sale's discount in proportion. */
export function lineReturnAmount(quantity: number, price: number, totalAmount: number, discount: number): number {
  if (!(quantity > 0) || !(price >= 0)) return 0;
  const gross = roundMoney(quantity * price);
  const ratio = discountRatio(totalAmount, discount);
  return ratio === 0 ? gross : roundMoney(gross * (1 - ratio));
}

/** Clamps what the cashier typed to 0 … returnable (3 decimals, or whole numbers for a unit sold by the piece). */
export function clampReturnQty(value: number, returnable: number, weighed: boolean): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  const v = weighed ? roundQty(value) : Math.floor(value + 1e-9);
  return Math.min(v, returnable);
}

/** The line as the dialog needs it. */
export interface ReturnLineInput {
  id: string;
  quantity: number;
  returnedQuantity?: number | null;
  price: number;
  /** A pack line: packs cannot be partly returned in this version. */
  isPack?: boolean;
}

export interface ReturnLineState {
  id: string;
  returnable: number;
  /** Listed but not selectable: a pack line, or a fully returned one. */
  disabled: "pack" | "done" | null;
}

/** Every line with what is left to return; a fully returned line is `done` (the dialog leaves it out of the choices). */
export function returnLineStates(lines: readonly ReturnLineInput[]): ReturnLineState[] {
  return lines.map((l) => {
    const returnable = returnableQty(l.quantity, l.returnedQuantity);
    return { id: l.id, returnable, disabled: l.isPack ? "pack" : returnable <= 0 ? "done" : null };
  });
}

/** The lines the cashier can still pick from (not a pack, not fully returned). */
export const selectableLines = <T extends ReturnLineInput>(lines: readonly T[]): T[] =>
  lines.filter((l) => !l.isPack && returnableQty(l.quantity, l.returnedQuantity) > 0);

/** Value of the picked quantities (`picked`: line id → quantity). */
export function returnValue(lines: readonly ReturnLineInput[], picked: Readonly<Record<string, number>>, totalAmount: number, discount: number): number {
  let sum = 0;
  for (const l of lines) {
    const q = picked[l.id] ?? 0;
    if (q > 0) sum = roundMoney(sum + lineReturnAmount(q, l.price, totalAmount, discount));
  }
  return sum;
}

export interface ReturnSaleFacts {
  totalAmount: number;
  discount: number;
  paymentType: "CASH" | "CARD" | "CREDIT";
  amountPaid: number;
  /** A credit sale has a customer to take debt off. */
  hasCustomer: boolean;
  /** Earlier returns of this sale: cash already handed back, debt already removed. */
  priorRefundCash?: number;
  priorRefundCredit?: number;
}

/**
 * Preview of the split of `amount`. A credit sale first removes what is still owed for THIS sale from the
 * customer's debt, the rest is cash back; cash back never exceeds what was paid minus cash already refunded.
 * (The server also keeps the customer's balance from going below 0; the till does not know the balance.)
 */
export function refundSplit(amount: number, sale: ReturnSaleFacts): { cash: number; credit: number } {
  const value = Math.max(0, roundMoney(amount));
  const priorCash = sale.priorRefundCash ?? 0;
  const priorCredit = sale.priorRefundCredit ?? 0;
  let credit = 0;
  if (sale.paymentType === "CREDIT" && sale.hasCustomer) {
    const net = roundMoney(sale.totalAmount - sale.discount);
    const owed = Math.max(0, roundMoney(net - sale.amountPaid - priorCredit));
    credit = Math.min(value, owed);
  }
  const room = Math.max(0, roundMoney(sale.amountPaid - priorCash));
  const cash = Math.min(roundMoney(value - credit), room);
  return { cash: roundMoney(cash), credit: roundMoney(credit) };
}

/** Net of a sale after its returns. */
export const netAfterReturns = (totalAmount: number, discount: number, returnedAmount: number | null | undefined): number =>
  roundMoney(totalAmount - discount - (returnedAmount ?? 0));

/** Money of a sale's earlier returns (cash given back, debt removed). */
export function priorRefunds(returns: readonly { refundCash: number; refundCredit: number }[] | null | undefined): { cash: number; credit: number } {
  let cash = 0;
  let credit = 0;
  for (const r of returns ?? []) {
    cash = roundMoney(cash + r.refundCash);
    credit = roundMoney(credit + r.refundCredit);
  }
  return { cash, credit };
}
