import { describe, expect, it } from "vitest";

import { TransportError, httpTransport } from "@/lib/offline/transport";

const reply = (status: number, body: unknown, type = "application/json") =>
  (async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": type } })) as typeof fetch;

const kindOf = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return e instanceof TransportError ? e.kind : "other";
  }
};

describe("transport", () => {
  it("returns the body on success", async () => {
    const t = httpTransport(reply(200, { server_now: "x", cursor: "c", tables: {} }));
    expect(await t.pull(null)).toEqual({ server_now: "x", cursor: "c", tables: {} });
  });
  it("sends the cursor", async () => {
    let seen = "";
    const t = httpTransport((async (url: RequestInfo | URL) => {
      seen = String(url);
      return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch);
    await t.pull("2026-12-06T10:00:00.000Z");
    expect(seen).toBe("/sync-api/pull?cursor=2026-12-06T10%3A00%3A00.000Z");
  });
  it("calls a failed request 'offline'", async () => {
    const t = httpTransport((async () => {
      throw new TypeError("Failed to fetch");
    }) as typeof fetch);
    expect(await kindOf(t.pull(null))).toBe("offline");
  });
  it("calls a timed-out request 'offline'", async () => {
    const t = httpTransport((async () => {
      throw new DOMException("The operation timed out.", "TimeoutError");
    }) as typeof fetch);
    expect(await kindOf(t.pull(null))).toBe("offline");
  });
  it("calls a timeout while reading the body 'offline'", async () => {
    const res = new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
    res.json = async () => {
      throw new DOMException("The operation timed out.", "TimeoutError");
    };
    expect(await kindOf(httpTransport((async () => res) as typeof fetch).pull(null))).toBe("offline");
  });
  it("calls a Wi-Fi login page 'offline'", async () => {
    expect(await kindOf(httpTransport(reply(200, "<html>login</html>", "text/html")).pull(null))).toBe("offline");
  });
  it("calls 'our server cannot reach Blink' offline", async () => {
    expect(await kindOf(httpTransport(reply(502, { code: "network" })).pull(null))).toBe("offline");
    expect(await kindOf(httpTransport(reply(503, {})).pull(null))).toBe("offline");
  });
  it("tells sign-in, lock, retired and server problems apart", async () => {
    expect(await kindOf(httpTransport(reply(401, { code: "unauthorized" })).pull(null))).toBe("auth");
    expect(await kindOf(httpTransport(reply(423, { code: "till_locked" })).pull(null))).toBe("locked");
    expect(await kindOf(httpTransport(reply(403, { code: "device_retired" })).pull(null))).toBe("device_retired");
    expect(await kindOf(httpTransport(reply(400, { code: "bad_request" })).pull(null))).toBe("server");
  });
  it("treats the server's own upstream trouble (400 pull_failed) as transient, like 502/503", async () => {
    expect(await kindOf(httpTransport(reply(400, { code: "pull_failed" })).pull(null))).toBe("offline");
  });

  it("asks for one table's next page", async () => {
    let seen = "";
    const t = httpTransport((async (url: RequestInfo | URL) => {
      seen = String(url);
      return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch);
    await t.pull("2026-12-06T10:00:00.000Z", { table: "products", after: "abc" });
    expect(seen).toBe("/sync-api/pull?cursor=2026-12-06T10%3A00%3A00.000Z&table=products&after=abc");
  });
});
