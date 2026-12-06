import arRepairs from "@/locales/ar/area-repairs.json";
import arSync from "@/locales/ar/sync.json";
import enRepairs from "@/locales/en/area-repairs.json";
import enSync from "@/locales/en/sync.json";
import frRepairs from "@/locales/fr/area-repairs.json";
import frSync from "@/locales/fr/sync.json";
import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  apiCallReasonKey,
  dismissApiCall,
  getPath,
  isTempId,
  labelText,
  newTempId,
  opIdsIn,
  opRef,
  queueApiCall,
  relatedPending,
  retryApiCall,
  settleApiCalls,
  type ApiCallEnv,
  type QueueApiCallInput,
} from "@/lib/offline/api-call";
import { PosLocalDb } from "@/lib/offline/db";
import { SyncEngine } from "@/lib/offline/engine";
import { fxKey } from "@/lib/offline/effects";
import { putSnapshot, readSnapshotView } from "@/lib/offline/snapshots";
import type { SyncTransport } from "@/lib/offline/transport";
import type { OutboxOp, PullResponse, PushBody, WireResult } from "@/lib/offline/types";

let n = 0;
let db: PosLocalDb;
beforeEach(() => {
  db = new PosLocalDb(`apicall-${++n}`);
});

const env = (over: Partial<ApiCallEnv> = {}): ApiCallEnv => ({ db, online: true, staffId: null, ...over });
const base: Pick<QueueApiCallInput, "method" | "path" | "label"> = { method: "PUT", path: "/pos/settings", label: "Invoice settings changed" };
const rows = async (key: string) => ((await readSnapshotView<{ rows: { id: string }[] }>(db, key, "owner"))?.data.rows ?? []).map((r) => r.id);
const op = async (id: string) => (await db.outbox.get(id)) as OutboxOp;

describe("opRef", () => {
  it("builds exactly {{op:<op_id>:<field>}}", () => {
    expect(opRef("a1b2", "id")).toBe("{{op:a1b2:id}}");
    expect(opRef("a1b2", "repair.id")).toBe("{{op:a1b2:repair.id}}");
  });
  it("finds the op ids named by tokens anywhere in a call", () => {
    expect(opIdsIn({ path: "/pos/repairs/{{op:o1:id}}/status", body: { a: ["{{op:o2:x}}", "plain"], b: { c: "{{op:o1:id}}" } } }).sort()).toEqual(["o1", "o2"]);
    expect(opIdsIn({ a: 1 })).toEqual([]);
  });
  it("makes temp ids and reads dot paths", () => {
    expect(isTempId(newTempId())).toBe(true);
    expect(isTempId("abc")).toBe(false);
    expect(getPath({ a: { b: 7 } }, "a.b")).toBe(7);
    expect(getPath({ a: 1 }, "a.b")).toBeUndefined();
  });
  it("shows a label as text or as its translation", () => {
    const t = (k: string, o?: Record<string, unknown>) => `${k}|${JSON.stringify(o)}`;
    expect(labelText("Plain", t)).toBe("Plain");
    expect(labelText({ key: "k.x", params: { name: "Ahmed" } }, t)).toBe('k.x|{"name":"Ahmed"}');
    expect(labelText(undefined, t, "fallback")).toBe("fallback");
  });
  it("knows the friendly reason keys", () => {
    expect(apiCallReasonKey("api_call_not_allowed")).toBe("sync.apiCall.reason.not_allowed");
    expect(apiCallReasonKey("dependency_failed")).toBe("sync.apiCall.reason.dependency_failed");
    expect(apiCallReasonKey("http_422")).toBeNull();
    expect(apiCallReasonKey("something_new")).toBeNull(); // unknown codes keep the server's own text
    expect(apiCallReasonKey("repair_credit_exceeded")).toBe("sync.apiCall.reason.repair_credit_exceeded");
  });
  it("has the sentence of every friendly reason in en, fr and ar", () => {
    const langs = { en: { ...enSync, ...enRepairs }, fr: { ...frSync, ...frRepairs }, ar: { ...arSync, ...arRepairs } } as Record<string, Record<string, string>>;
    for (const code of ["api_call_not_allowed", "dependency_failed", "repair_credit_exceeded"]) {
      const key = apiCallReasonKey(code)!;
      for (const [lang, strings] of Object.entries(langs)) expect(strings[key], `${lang} ${key}`).toBeTruthy();
    }
  });
});

describe("queueApiCall — online, direct path", () => {
  it("calls the real action, returns its answer, queues nothing, writes the change into the snapshot and refreshes the key", async () => {
    await putSnapshot(db, "settings.invoice", { address: "Old" }, { minRole: "admin_repair" });
    const direct = vi.fn(async () => ({ success: true, profile: { address: "New" } }));
    const r = await queueApiCall(env(), { ...base, body: { address: "New" }, direct, optimistic: [{ key: "settings.invoice", op: "merge", fields: { address: "New" } }] });
    expect(direct).toHaveBeenCalledTimes(1);
    expect(r).toMatchObject({ status: "done", result: { success: true } });
    expect(await db.outbox.count()).toBe(0);
    const view = await readSnapshotView<{ address: string }>(db, "settings.invoice", "owner");
    expect(view).toMatchObject({ data: { address: "New" }, stale: true });
  });
  it("gives the real value through ref() when done", async () => {
    const r = await queueApiCall(env(), { ...base, method: "POST", direct: async () => ({ id: "real-1" }) });
    expect(r.status === "done" && r.ref("id")).toBe("real-1");
  });
  it("returns a server refusal as failed and queues nothing", async () => {
    const r = await queueApiCall(env(), { ...base, direct: async () => ({ error: "Not allowed", code: "forbidden" }) });
    expect(r).toEqual({ status: "failed", error: "Not allowed", code: "forbidden" });
    expect(await db.outbox.count()).toBe(0);
  });
  it("queues instead when the direct call fails for a network reason", async () => {
    const r1 = await queueApiCall(env(), { ...base, direct: async () => { throw new TypeError("Failed to fetch"); } });
    expect(r1.status).toBe("queued");
    const r2 = await queueApiCall(env(), { ...base, path: "/pos/other", direct: async () => ({ error: "Blink unreachable", code: "network" }) });
    expect(r2.status).toBe("queued");
    expect(await db.outbox.count()).toBe(2);
  });
  it("returns a thrown non-network error as failed", async () => {
    const r = await queueApiCall(env(), { ...base, direct: async () => { throw new Error("boom"); } });
    expect(r).toMatchObject({ status: "failed", error: "boom" });
  });
  it("queues behind related waiting work to keep the order, but not behind unrelated work", async () => {
    await queueApiCall(env({ online: false }), { ...base, path: "/pos/settings" });
    const direct = vi.fn(async () => ({ ok: true }));
    expect((await queueApiCall(env(), { ...base, path: "/pos/settings/extra", direct })).status).toBe("queued");
    expect(direct).not.toHaveBeenCalled();
    expect((await queueApiCall(env(), { ...base, path: "/pos/repairs", direct })).status).toBe("done");
    expect(direct).toHaveBeenCalledTimes(1);
    expect((await relatedPending(db, "/pos/settings")).length).toBe(2);
  });
  it("without `direct`, online still queues (and asks the engine to send now)", async () => {
    const syncNow = vi.fn();
    expect((await queueApiCall(env({ syncNow }), base)).status).toBe("queued");
    expect(syncNow).toHaveBeenCalledTimes(1);
  });
});

describe("queueApiCall — offline, enqueue", () => {
  it("stores one api.call op with the contract payload, the label, the staff and the saved patches", async () => {
    const direct = vi.fn();
    const r = await queueApiCall(env({ online: false, staffId: "s9" }), {
      ...base,
      body: { address: "X" },
      label: { key: "settings.invoice.sync_label", params: { name: "Ahmed" } },
      direct,
      optimistic: [{ key: "k", op: "merge", fields: { a: 1 } }],
      invalidates: ["k"],
      minRole: "admin",
    });
    expect(direct).not.toHaveBeenCalled();
    if (r.status !== "queued") throw new Error("expected queued");
    expect(r.ref("id")).toBe(`{{op:${r.opId}:id}}`);
    const saved = await op(r.opId);
    expect(saved).toMatchObject({
      kind: "api.call",
      status: "pending",
      staffId: "s9",
      payload: { method: "PUT", path: "/pos/settings", body: { address: "X" } },
      label: { key: "settings.invoice.sync_label", params: { name: "Ahmed" } },
    });
    expect((await db.meta.get(fxKey(r.opId)))!.value).toEqual({ snap: { patches: [{ key: "k", op: "merge", fields: { a: 1 } }], invalidates: ["k"], minRole: "admin" } });
  });
  it("omits body when none is given", async () => {
    const r = await queueApiCall(env({ online: false }), { ...base, method: "DELETE", path: "/pos/x/1" });
    if (r.status !== "queued") throw new Error("queued");
    expect((await op(r.opId)).payload).toEqual({ method: "DELETE", path: "/pos/x/1" });
  });
  it("fails clearly when this browser cannot keep data", async () => {
    expect(await queueApiCall(env({ db: null, online: false }), base)).toMatchObject({ status: "failed", code: "no_storage" });
  });
  it("a follow-up call that uses opRef waits for the earlier one (needs)", async () => {
    const first = await queueApiCall(env({ online: false }), { ...base, method: "POST", path: "/pos/repairs" });
    if (first.status !== "queued") throw new Error("queued");
    const second = await queueApiCall(env({ online: false }), { ...base, method: "PATCH", path: `/pos/repairs/${first.ref("id")}/status`, body: { note: first.ref("code") } });
    if (second.status !== "queued") throw new Error("queued");
    expect((await op(second.opId)).needs).toEqual([first.opId]);
    expect((await op(second.opId)).payload).toMatchObject({ path: `/pos/repairs/{{op:${first.opId}:id}}/status` });
  });
  it("refuses cleanly, saving nothing, when the till has been offline too long", async () => {
    await db.meta.bulkPut([
      { key: "lastSyncAt", value: "2026-12-01T00:00:00.000Z" },
      { key: "limits", value: { warn_h: 12, block_h: 72 } },
    ]);
    const r = await queueApiCall(env({ online: false, now: () => new Date("2026-12-06T00:00:00.000Z") }), base);
    expect(r).toMatchObject({ status: "failed", code: "offline_blocked" });
    expect(await db.outbox.count()).toBe(0);
  });
});

describe("optimistic changes", () => {
  it("show at once, survive a fresh server answer, and vanish when the call is refused", async () => {
    await putSnapshot(db, "repairs.list", { rows: [{ id: "r1" }] }, { minRole: "admin_repair" });
    const tmp = newTempId();
    const r = await queueApiCall(env({ online: false }), { ...base, method: "POST", path: "/pos/repairs", optimistic: [{ key: "repairs.list*", at: "rows", op: "append", row: { id: tmp } }], tempIds: { [tmp]: "id" }, minRole: "admin_repair" });
    if (r.status !== "queued") throw new Error("queued");
    expect(await rows("repairs.list")).toEqual(["r1", tmp]);
    await putSnapshot(db, "repairs.list", { rows: [{ id: "r1" }, { id: "r2" }] }, { minRole: "admin_repair" });
    expect(await rows("repairs.list")).toEqual(["r1", "r2", tmp]);
    // refused: undo
    await db.outbox.update(r.opId, { status: "rejected", code: "http_422", error: "bad" });
    expect(await rows("repairs.list")).toEqual(["r1", "r2"]);
  });
});

// ─── The engine: applied / rejected answers ───

const beatOk = { server_now: "2026-12-06T10:00:00.000Z", limits: { warn_h: 12, block_h: 72 }, device: { id: "d", code: 2, name: "Till 2", retired: false } };
const emptyPull: PullResponse = { server_now: "2026-12-06T10:00:00.000Z", cursor: "c", tables: {} };
function transport(answer: (o: PushBody["ops"][number]) => Partial<WireResult>): SyncTransport & { pushed: PushBody[] } {
  const pushed: PushBody[] = [];
  return {
    pushed,
    beat: async () => beatOk,
    push: async (body) => {
      pushed.push(body);
      return { server_now: beatOk.server_now, results: body.ops.map((o): WireResult => ({ op_id: o.op_id, status: "applied", duplicate: false, ...answer(o) })) };
    },
    pull: async () => emptyPull,
  };
}

describe("after the server answers (engine)", () => {
  it("sends api.call ops as plain ops with their payload and needs", async () => {
    const a = await queueApiCall(env({ online: false }), { ...base, method: "POST", path: "/pos/repairs" });
    if (a.status !== "queued") throw new Error("q");
    await queueApiCall(env({ online: false }), { ...base, method: "PATCH", path: `/pos/repairs/${a.ref("id")}`, body: { x: 1 } });
    const t = transport(() => ({ result: { id: "real" } }));
    await new SyncEngine(db, t).syncOnce();
    expect(t.pushed[0].ops.map((o) => o.kind)).toEqual(["api.call", "api.call"]);
    expect(t.pushed[0].ops[0].payload).toEqual({ method: "POST", path: "/pos/repairs" });
    expect(t.pushed[0].ops[1].needs).toEqual([a.opId]);
  });

  it("an applied create: keeps the row visible, swaps the temp id for the real one everywhere, refreshes the keys, forgets the patches", async () => {
    await putSnapshot(db, "repairs.list", { rows: [{ id: "r1" }] }, { minRole: "admin_repair" });
    const tmp = newTempId();
    const create = await queueApiCall(env({ online: false }), {
      ...base,
      method: "POST",
      path: "/pos/repairs",
      optimistic: [
        { key: "repairs.list*", at: "rows", op: "append", row: { id: tmp, title: "Phone" } },
        { key: `repairs.item.${tmp}`, op: "set", value: { id: tmp, title: "Phone" } },
      ],
      tempIds: { [tmp]: "id" },
      invalidates: ["repairs."],
      minRole: "admin_repair",
    });
    if (create.status !== "queued") throw new Error("q");
    // a follow-up change to the new row, queued with the temp id in its patch (and the opRef in its call)
    const follow = await queueApiCall(env({ online: false }), {
      ...base,
      method: "PATCH",
      path: `/pos/repairs/${create.ref("id")}`,
      optimistic: [{ key: "repairs.list*", at: "rows", op: "update", id: tmp, fields: { status: "ready" } }],
      invalidates: ["repairs."],
      minRole: "admin_repair",
    });
    if (follow.status !== "queued") throw new Error("q");
    await putSnapshot(db, `repairs.item.${tmp}`, { id: tmp, title: "Phone" }, { minRole: "admin_repair" });
    // the server answers only the first op this round (the engine sends all; answer "retry" for the follow-up)
    const t = transport((o) => (o.op_id === create.opId ? { result: { id: "real-9" } } : { status: "retry" }));
    await new SyncEngine(db, t).syncOnce();

    expect((await op(create.opId)).status).toBe("applied");
    expect(await db.meta.get(fxKey(create.opId))).toBeUndefined();
    // the real id replaced the temp one in the list, the item key was renamed, and the waiting follow-up now points at the real id
    const list = (await readSnapshotView<{ rows: { id: string; status?: string }[] }>(db, "repairs.list", "owner"))!;
    expect(list.data.rows.map((r) => r.id)).toEqual(["r1", "real-9"]);
    expect(list.data.rows[1]).toMatchObject({ title: "Phone", status: "ready" });
    expect(await db.snapshots.get(`repairs.item.${tmp}`)).toBeUndefined();
    expect((await db.snapshots.get("repairs.item.real-9"))!.data).toMatchObject({ id: "real-9" });
    expect((await db.snapshots.get("repairs.list"))!.staleAt).toBeTruthy();
    expect(JSON.stringify((await db.meta.get(fxKey(follow.opId)))!.value)).not.toContain("tmp_");
  });

  it("an applied call without temp ids bakes its patch and marks the keys stale", async () => {
    await putSnapshot(db, "settings.invoice", { address: "Old" }, { minRole: "admin_repair" });
    await queueApiCall(env({ online: false }), { ...base, optimistic: [{ key: "settings.invoice", op: "merge", fields: { address: "New" } }], invalidates: ["settings.invoice"] });
    await new SyncEngine(db, transport(() => ({ result: { ok: true } }))).syncOnce();
    const row = await db.snapshots.get("settings.invoice");
    expect(row!.data).toEqual({ address: "New" });
    expect(row!.staleAt).toBeTruthy();
  });

  it("a refused call undoes its optimistic change, refreshes the key, shows in the queue with the server's reason, and keeps the patches for Try again", async () => {
    await putSnapshot(db, "settings.invoice", { address: "Old" }, { minRole: "admin_repair" });
    const r = await queueApiCall(env({ online: false }), { ...base, label: "Invoice settings changed", optimistic: [{ key: "settings.invoice", op: "merge", fields: { address: "New" } }], minRole: "admin_repair" });
    if (r.status !== "queued") throw new Error("q");
    expect((await readSnapshotView<{ address: string }>(db, "settings.invoice", "owner"))!.data.address).toBe("New");
    const state = await new SyncEngine(db, transport(() => ({ status: "rejected", code: "validation_failed", error: "Email is not valid." }))).syncOnce();
    const saved = await op(r.opId);
    expect(saved).toMatchObject({ status: "rejected", code: "validation_failed", error: "Email is not valid.", label: "Invoice settings changed" });
    expect(state.refusedTotal).toBe(1);
    const view = (await readSnapshotView<{ address: string }>(db, "settings.invoice", "owner"))!;
    expect(view.data.address).toBe("Old");
    expect(view.stale).toBe(true);
    expect(await db.meta.get(fxKey(r.opId))).toBeDefined();
  });

  it("settleApiCalls ignores other kinds", async () => {
    await settleApiCalls(db, [{ kind: "sync.ping" } as OutboxOp], [{ kind: "expense.create" } as OutboxOp]);
    expect(await db.snapshots.count()).toBe(0);
  });
});

describe("Try again and Dismiss on refused calls", () => {
  async function refused() {
    const tmp = newTempId();
    const a = await queueApiCall(env({ online: false }), { ...base, method: "POST", path: "/pos/repairs", optimistic: [{ key: "l", at: "rows", op: "append", row: { id: tmp } }], tempIds: { [tmp]: "id" }, minRole: "owner" });
    if (a.status !== "queued") throw new Error("q");
    const b = await queueApiCall(env({ online: false }), { ...base, method: "PATCH", path: `/pos/repairs/${a.ref("id")}`, body: { s: 1 } });
    if (b.status !== "queued") throw new Error("q");
    await db.outbox.update(a.opId, { status: "rejected", code: "http_500", error: "server" });
    await db.outbox.update(b.opId, { status: "rejected", code: "dependency_failed", error: "depends" });
    return { a, b, tmp };
  }
  it("Try again queues the call under a new op id, with the dependent one re-pointed at it, and re-applies the optimistic change", async () => {
    await putSnapshot(db, "l", { rows: [] }, { minRole: "owner" });
    const { a, b, tmp } = await refused();
    const ids = await retryApiCall(db, a.opId);
    expect(ids).toHaveLength(2);
    expect(ids).not.toContain(a.opId);
    expect(await db.outbox.get(a.opId)).toBeUndefined();
    expect(await db.outbox.get(b.opId)).toBeUndefined();
    const [newA, newB] = await Promise.all(ids.map(op));
    expect(newA).toMatchObject({ status: "pending", payload: { method: "POST", path: "/pos/repairs" } });
    expect(newB.payload).toMatchObject({ path: `/pos/repairs/{{op:${newA.opId}:id}}` });
    expect(newB.needs).toEqual([newA.opId]);
    expect(await rows("l")).toEqual([tmp]);
  });
  it("Try again on a call that is not refused does nothing", async () => {
    const r = await queueApiCall(env({ online: false }), base);
    if (r.status !== "queued") throw new Error("q");
    expect(await retryApiCall(db, r.opId)).toEqual([]);
    expect(await op(r.opId)).toBeDefined();
  });
  it("Dismiss forgets a refused call and its saved patches, and only those", async () => {
    const { a } = await refused();
    expect(await dismissApiCall(db, a.opId)).toBe(true);
    expect(await db.outbox.get(a.opId)).toBeUndefined();
    expect(await db.meta.get(fxKey(a.opId))).toBeUndefined();
    const waiting = await queueApiCall(env({ online: false }), base);
    if (waiting.status !== "queued") throw new Error("q");
    expect(await dismissApiCall(db, waiting.opId)).toBe(false);
  });
});
