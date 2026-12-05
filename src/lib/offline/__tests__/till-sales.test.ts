import { describe, expect, it } from "vitest";

import { saleSyncState } from "@/lib/offline/till-sales";

describe("saleSyncState", () => {
  const op = (kind: string, status: string, error: string | null = null) => ({ kind, status, error }) as never;
  it("follows the sale's own operation", () => {
    expect(saleSyncState(op("sale.create", "pending"), [])).toEqual({ state: "waiting", note: null });
    expect(saleSyncState(op("sale.create", "applied"), [])).toEqual({ state: "sent", note: null });
    expect(saleSyncState(op("sale.create", "review"), [])).toEqual({ state: "review", note: null });
    expect(saleSyncState(op("sale.create", "rejected", "No."), [])).toEqual({ state: "refused", note: "No." });
  });
  it("is waiting again while its cancel has not gone, and refused if the cancel was refused", () => {
    expect(saleSyncState(op("sale.create", "applied"), [op("sale.cancel", "pending")])).toEqual({ state: "waiting", note: null });
    expect(saleSyncState(op("sale.create", "applied"), [op("sale.cancel", "rejected", "Sale not found.")])).toEqual({ state: "refused", note: "Sale not found." });
  });
  it("is sent when its record was already cleaned out of the queue", () => {
    expect(saleSyncState(undefined, [])).toEqual({ state: "sent", note: null });
  });
});
