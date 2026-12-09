import { describe, expect, it } from "vitest";

import { lineStep, steppedQuantity, targetLine, touchedKey } from "../cart-step";

const line = (over: Partial<Parameters<typeof lineStep>[0]> = {}) => ({ quantity: 2, unit: "EACH", stock: 10, ...over });

describe("cart step (+ / - keys)", () => {
  it("steps by 1, by 0.1 for a weighed product, by a carton for a carton line", () => {
    expect(steppedQuantity(line(), 1)).toBe(3);
    expect(steppedQuantity(line(), -1)).toBe(1);
    expect(steppedQuantity(line({ unit: "KG", quantity: 0.5 }), 1)).toBe(0.6);
    expect(steppedQuantity(line({ unit: "KG", quantity: 0.5 }), -1)).toBe(0.4);
    expect(steppedQuantity(line({ quantity: 12, carton: { qty: 12 } }), 1)).toBe(24);
  });
  it("going to zero removes the line (zero or less), a pack stops at its stock", () => {
    expect(steppedQuantity(line({ quantity: 1 }), -1)).toBe(0);
    expect(steppedQuantity(line({ quantity: 12, carton: { qty: 12 } }), -1)).toBe(0);
    expect(steppedQuantity(line({ packId: "p", quantity: 10, stock: 10 }), 1)).toBeNull();
    expect(steppedQuantity(line({ packId: "p", quantity: 9, stock: 10 }), 1)).toBe(10);
    expect(steppedQuantity(line({ quantity: 999999 }), 1)).toBe(999999);
  });
  it("acts on the last line added or increased, else the last line", () => {
    const items = [{ k: "a" }, { k: "b" }, { k: "c" }];
    expect(targetLine(items, "b", (i) => i.k)?.k).toBe("b");
    expect(targetLine(items, "gone", (i) => i.k)?.k).toBe("c");
    expect(targetLine(items, null, (i) => i.k)?.k).toBe("c");
    expect(targetLine([], "a", (i: { k: string }) => i.k)).toBeNull();
  });
  it("finds the line just added or increased", () => {
    const before = new Map([["a", 1], ["b", 2]]);
    expect(touchedKey(before, [{ key: "a", quantity: 2 }, { key: "b", quantity: 2 }])).toBe("a");
    expect(touchedKey(before, [{ key: "a", quantity: 1 }, { key: "b", quantity: 2 }, { key: "c", quantity: 1 }])).toBe("c");
    expect(touchedKey(before, [{ key: "a", quantity: 1 }, { key: "b", quantity: 1 }])).toBeNull();
  });
});
