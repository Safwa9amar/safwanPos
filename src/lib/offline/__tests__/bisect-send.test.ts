import { describe, expect, it } from "vitest";

import { sendBisecting } from "@/lib/offline/bisect-send";

class Bad extends Error {}
const isBad = (e: unknown) => e instanceof Bad;
const ok = async (xs: number[]) => xs.map((x) => ({ x, status: "applied" }));

describe("sendBisecting", () => {
  it("finds the one op that makes the batch 400 and sends the rest", async () => {
    const sent: number[][] = [];
    const out = await sendBisecting([1, 2, 3, 4, 5], async (xs) => {
      sent.push(xs);
      if (xs.includes(3)) throw new Bad();
      return ok(xs);
    }, isBad);
    expect(out.poisoned).toEqual([3]);
    expect(out.results.map((r) => r.x)).toEqual([1, 2, 4, 5]);
  });

  it("a lone op that gets a 400 is poisoned", async () => {
    const out = await sendBisecting([9], async () => { throw new Bad(); }, isBad);
    expect(out).toEqual({ results: [], poisoned: [9] });
  });

  it("rethrows when every op of a multi-op batch fails (the request itself is wrong)", async () => {
    await expect(sendBisecting([1, 2, 3], async () => { throw new Bad(); }, isBad)).rejects.toBeInstanceOf(Bad);
  });

  it("other errors pass through untouched", async () => {
    await expect(sendBisecting([1, 2], async () => { throw new Error("offline"); }, isBad)).rejects.toThrow("offline");
  });

  it("stops after a retry answer so later ops are not sent out of order", async () => {
    const sent: number[][] = [];
    const out = await sendBisecting([1, 2, 3, 4], async (xs) => {
      sent.push(xs);
      if (xs.length === 4) throw new Bad();
      return xs.map((x) => ({ x, status: x === 1 ? "retry" : "applied" }));
    }, isBad);
    expect(sent).toEqual([[1, 2, 3, 4], [1, 2]]);
    expect(out.results.map((r) => r.status)).toEqual(["retry", "applied"]);
  });
});
