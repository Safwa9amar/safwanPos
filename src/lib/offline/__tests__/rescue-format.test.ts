import { describe, expect, it } from "vitest";

import { RESCUE_FORMAT, RESCUE_MAX_FILE_BYTES, buildRescueFile, chunkOps, parseRescueFile, rescueFileName, sumSlices, uploadRescue, buildRescueBody, type RescueSlice } from "@/lib/offline/rescue-format";
import type { WireOp } from "@/lib/offline/types";

const op = (seq: number, pad = 0): WireOp => ({ op_id: `op-${seq}`, seq, kind: "sync.ping", occurred_at: "2026-12-10T10:00:00.000Z", payload: "x".repeat(pad), staff_id: null, attempts: 0 });
const NOW = new Date("2026-12-10T10:00:00.000Z");
const make = (ops: WireOp[], over = {}) => buildRescueFile({ deviceId: "dev-1", storeId: "store-1", ops, clockSkewMs: 125_000.4, now: NOW, ...over });

describe("buildRescueFile", () => {
  it("is versioned, sorted by seq, counts its operations and rounds the skew", () => {
    const f = make([op(3), op(1), op(2)], { deviceCode: 2, deviceName: "Counter 2" });
    expect(f).toMatchObject({ format: RESCUE_FORMAT, version: 1, store_id: "store-1", device_id: "dev-1", device_code: 2, device_name: "Counter 2", clock_skew_ms: 125_000, ops_count: 3, created_at: NOW.toISOString() });
    expect(f.ops.map((o) => o.seq)).toEqual([1, 2, 3]);
  });
  it("keeps a null skew null, and drops a non-finite one", () => {
    expect(make([op(1)], { clockSkewMs: null }).clock_skew_ms).toBeNull();
    expect(make([op(1)], { clockSkewMs: Number.NaN }).clock_skew_ms).toBeNull();
  });
  it("names the file after the till and the minute", () => {
    expect(rescueFileName(make([op(1)], { deviceCode: 2 }))).toBe("blink-rescue-till2-20261210-1000.json");
    expect(rescueFileName(make([op(1)]))).toBe("blink-rescue-tillx-20261210-1000.json");
  });
});

describe("parseRescueFile", () => {
  const text = () => JSON.stringify(make([op(1), op(2)]));
  it("round trips a file", () => {
    const r = parseRescueFile(text(), "store-1");
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.file).toEqual(make([op(1), op(2)]));
  });
  it("does not check the store when none is given", () => {
    expect(parseRescueFile(text()).ok).toBe(true);
  });
  it("refuses a file of another store", () => {
    expect(parseRescueFile(text(), "store-2")).toEqual({ ok: false, reason: "wrong_store" });
  });
  it("refuses garbage, other formats and newer versions", () => {
    expect(parseRescueFile("{nope")).toEqual({ ok: false, reason: "not_json" });
    expect(parseRescueFile("")).toEqual({ ok: false, reason: "not_json" });
    expect(parseRescueFile("[]")).toEqual({ ok: false, reason: "wrong_format" });
    expect(parseRescueFile(JSON.stringify({ format: "other" }))).toEqual({ ok: false, reason: "wrong_format" });
    expect(parseRescueFile(text().replace('"version":1', '"version":2'))).toEqual({ ok: false, reason: "newer_version" });
  });
  it("refuses a corrupted or truncated file", () => {
    const obj = JSON.parse(text());
    expect(parseRescueFile(text().slice(0, 80))).toEqual({ ok: false, reason: "not_json" });
    expect(parseRescueFile(JSON.stringify({ ...obj, ops: [], ops_count: 0 }))).toEqual({ ok: false, reason: "empty" });
    expect(parseRescueFile(JSON.stringify({ ...obj, ops_count: 9 }))).toEqual({ ok: false, reason: "damaged" });
    expect(parseRescueFile(JSON.stringify({ ...obj, ops: [{ seq: 1 }], ops_count: 1 }))).toEqual({ ok: false, reason: "damaged" });
    expect(parseRescueFile(JSON.stringify({ ...obj, device_id: 5 }))).toEqual({ ok: false, reason: "damaged" });
    expect(parseRescueFile(JSON.stringify({ ...obj, ops: [op(1), op(1)], ops_count: 2 }))).toEqual({ ok: false, reason: "damaged" });
    expect(parseRescueFile(JSON.stringify({ ...obj, ops: [op(1), { ...op(2), op_id: "op-1" }], ops_count: 2 }))).toEqual({ ok: false, reason: "damaged" });
  });
  it("sorts operations by seq and refuses an oversized file before parsing it", () => {
    const shuffled = JSON.stringify({ ...JSON.parse(text()), ops: [op(2), op(1)] });
    const r = parseRescueFile(shuffled);
    expect(r.ok && r.file.ops.map((o) => o.seq)).toEqual([1, 2]);
    expect(parseRescueFile("x".repeat(RESCUE_MAX_FILE_BYTES + 1))).toEqual({ ok: false, reason: "too_large" });
  });
  it("counts bytes, not characters, for the size limit", () => {
    // 3 bytes per character: fewer characters than the limit, more bytes.
    expect(parseRescueFile("€".repeat(Math.ceil(RESCUE_MAX_FILE_BYTES / 3) + 1))).toEqual({ ok: false, reason: "too_large" });
  });
});

describe("chunkOps", () => {
  it("cuts by count, keeping the order", () => {
    const ops = Array.from({ length: 7 }, (_, i) => op(i + 1));
    expect(chunkOps(ops, 3).map((c) => c.map((o) => o.seq))).toEqual([[1, 2, 3], [4, 5, 6], [7]]);
  });
  it("defaults to at most 200 operations per slice", () => {
    const ops = Array.from({ length: 450 }, (_, i) => op(i + 1));
    expect(chunkOps(ops).map((c) => c.length)).toEqual([200, 200, 50]);
  });
  it("cuts by size (2 MB by default), and an oversized single operation travels alone", () => {
    expect(chunkOps([op(1, 600), op(2, 600), op(3, 600)], 100, 1000).map((c) => c.length)).toEqual([1, 1, 1]);
    const big = [op(1, 1_200_000), op(2, 1_200_000), op(3, 10)];
    expect(chunkOps(big).map((c) => c.map((o) => o.seq))).toEqual([[1], [2, 3]]);
    expect(chunkOps([op(1, 5000)], 10, 100).map((c) => c.length)).toEqual([1]);
  });
  it("orders by seq and returns nothing for nothing", () => {
    expect(chunkOps([op(3), op(1), op(2)]).flat().map((o) => o.seq)).toEqual([1, 2, 3]);
    expect(chunkOps([])).toEqual([]);
  });
});

describe("uploadRescue", () => {
  const file = (count: number) => ({ ops: Array.from({ length: count }, (_, i) => op(i + 1)) });
  const slice = (ops: WireOp[], over: Record<string, "applied" | "review" | "rejected" | "retry"> = {}, dup: string[] = []): RescueSlice => ({
    results: ops.map((o) => ({ op_id: o.op_id, status: over[o.op_id] ?? "applied", duplicate: dup.includes(o.op_id) })),
  });

  it("sends the slices in order and adds up the answers", async () => {
    const seen: number[][] = [];
    const totals = await uploadRescue(file(5), async (ops) => (seen.push(ops.map((o) => o.seq)), slice(ops, { "op-4": "review" }, ["op-1"])), undefined, 2);
    expect(seen).toEqual([[1, 2], [3, 4], [5]]);
    expect(totals).toEqual({ applied: 3, duplicate: 1, review: 1, rejected: 0, retry: 0, complete: true });
  });
  it("stops at the first slice the server asks to retry, so order is never broken", async () => {
    const seen: number[][] = [];
    const totals = await uploadRescue(file(6), async (ops) => (seen.push(ops.map((o) => o.seq)), slice(ops, { "op-3": "retry" })), undefined, 2);
    expect(seen).toEqual([[1, 2], [3, 4]]);
    expect(totals.complete).toBe(false);
    expect(totals.retry).toBe(1);
  });
  it("uploading the same file twice leaves the second run with nothing new", async () => {
    const done = new Set<string>();
    const send = async (ops: WireOp[]) => ({ results: ops.map((o) => { const dup = done.has(o.op_id); done.add(o.op_id); return { op_id: o.op_id, status: "applied" as const, duplicate: dup }; }) });
    const first = await uploadRescue(file(4), send, undefined, 2);
    const second = await uploadRescue(file(4), send, undefined, 2);
    expect([first.applied, second.applied, second.duplicate]).toEqual([4, 0, 4]);
  });
  it("reports progress", async () => {
    const seen: [number, number][] = [];
    await uploadRescue(file(3), async (ops) => slice(ops), (d, t) => seen.push([d, t]), 2);
    expect(seen.at(-1)).toEqual([3, 3]);
  });
  it("sumSlices adds nothing for an empty answer", () => {
    expect(sumSlices({ results: [] })).toEqual({ applied: 0, duplicate: 0, review: 0, rejected: 0, retry: 0 });
  });
});

describe("buildRescueBody", () => {
  const file = make([op(1), op(2)]);
  it("is the body the server's /pos/sync/rescue expects", () => {
    const b = buildRescueBody(file, file.ops, { fileId: "f-1", uploaderDeviceId: "dev-9" });
    expect(b).toEqual({ format: RESCUE_FORMAT, version: 1, file_id: "f-1", store_id: "store-1", device_id: "dev-1", uploader_device_id: "dev-9", clock_skew_ms: 125_000, ops: file.ops });
  });
  it("leaves out the uploader when unknown and nulls a skew the server would refuse", () => {
    const wild = { ...file, clock_skew_ms: 99 * 86_400_000 };
    const b = buildRescueBody(wild, wild.ops, { fileId: "f-1" });
    expect(b).not.toHaveProperty("uploader_device_id");
    expect(b.clock_skew_ms).toBeNull();
  });
});

describe("uploadRescue with an unreadable operation", () => {
  it("cuts a slice the server answers 400 until the bad op is alone, counts it rejected, and sends the rest", async () => {
    const ops = Array.from({ length: 5 }, (_, i) => op(i + 1));
    const bad = new Error("400") as Error & { status: number };
    bad.status = 400;
    const totals = await uploadRescue({ ops }, async (part) => {
      if (part.some((o) => o.seq === 3)) throw bad;
      return { results: part.map((o) => ({ op_id: o.op_id, status: "applied" as const, duplicate: false })) };
    });
    expect(totals).toEqual({ applied: 4, duplicate: 0, review: 0, rejected: 1, retry: 0, complete: true });
  });
});
