import { describe, expect, it } from "vitest";

import { calculateCartTotals } from "../cart-math";
import { packContentsLabel, toSale, toSellablePack, type ApiSale } from "../blink/types/sales";

describe("pack lines at the till", () => {
  it("totals a pack line like any other line (price x packs)", () => {
    expect(calculateCartTotals([{ price: 220, quantity: 2 }, { price: 50, quantity: 1 }]).totalAmount).toBe(490);
  });

  it("describes pack contents incl. free units", () => {
    expect(
      packContentsLabel([{ name: "Milk", quantity: 2, freeQty: 1 }, { name: "Bread", quantity: 1, freeQty: 0 }])
    ).toBe("2x Milk +1 free, 1x Bread");
  });

  it("maps a sellable pack and a sale's pack line", () => {
    const pack = toSellablePack({
      id: "p", name: "Break", description: null, image: null, price: 220, original_price: 250, savings: 30,
      discount_percent: 12, item_count: 3, max_sellable: 4,
      items: [{ product_id: "m", name: "Milk", image: null, unit_price: 100, quantity: 2, free_qty: 1, stock: 20 }],
    });
    expect(pack.maxSellable).toBe(4);
    expect(pack.items).toEqual([{ productId: "m", name: "Milk", quantity: 2, freeQty: 1 }]);

    const sale = toSale({
      id: "s", receipt_no: "R", sale_date: "2026-11-29T10:00:00Z", total_amount: 440, discount: 0, final_amount: 440,
      payment_type: "cash", amount_paid: 440, debt: 0, due_date: null, customer_id: null, customer: null, staff_id: null,
      staff_name: null,
      items: [{
        id: "i", product_id: null, pack_id: "p", pack_items: [{ product_id: "m", name: "Milk", quantity: 2, free_qty: 1 }],
        product_title: "Break", unit: "pack", quantity: 2, price: 220, discount: 0, unit_cost: null,
      }],
    } as ApiSale);
    expect(sale.items[0].packId).toBe("p");
    expect(sale.items[0].packItems).toEqual([{ name: "Milk", quantity: 2, freeQty: 1 }]);
  });
});
