import { describe, expect, it } from "vitest";

import { RescueError, sendRescueSlice } from "@/lib/offline/rescue-transport";
import type { RescueBody } from "@/lib/offline/rescue-format";

const body = { ops: [] } as unknown as RescueBody;
const reply = (status: number, json: unknown, type = "application/json") => (async () => new Response(JSON.stringify(json), { status, headers: { "content-type": type } })) as unknown as typeof fetch;
const reason = async (f: typeof fetch) => sendRescueSlice(body, f).then(() => "ok", (e) => (e as RescueError).reason);

describe("sendRescueSlice", () => {
  it("returns the results of a 200", async () => {
    expect(await sendRescueSlice(body, reply(200, { results: [{ op_id: "a", status: "applied", duplicate: false }] }))).toEqual({ results: [{ op_id: "a", status: "applied", duplicate: false }] });
  });
  it("maps the server's refusals", async () => {
    expect(await reason(reply(403, { code: "pos_role_denied" }))).toBe("denied");
    expect(await reason(reply(413, { code: "too_large" }))).toBe("too_large");
    expect(await reason(reply(400, { code: "wrong_store" }))).toBe("wrong_store");
    expect(await reason(reply(400, { code: "unknown_device" }))).toBe("unknown_device");
    expect(await reason(reply(401, {}))).toBe("auth");
    expect(await reason(reply(500, {}))).toBe("server");
  });
  it("treats no answer, a bridge failure and a captive portal as offline", async () => {
    expect(await reason((async () => { throw new TypeError("x"); }) as unknown as typeof fetch)).toBe("offline");
    expect(await reason(reply(502, { code: "network" }))).toBe("offline");
    expect(await reason(reply(200, "<html>", "text/html"))).toBe("offline");
  });
});
