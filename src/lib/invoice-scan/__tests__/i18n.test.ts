import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(__dirname, "..", "..", "..");
const load = (l: string) => JSON.parse(readFileSync(join(SRC, "locales", l, "invoice-scan.json"), "utf8")) as Record<string, string>;

describe("invoice-scan i18n", () => {
  const en = load("en");
  it("has the same keys in en, fr and ar", () => {
    expect(Object.keys(load("fr")).sort()).toEqual(Object.keys(en).sort());
    expect(Object.keys(load("ar")).sort()).toEqual(Object.keys(en).sort());
  });
  it("has the same placeholders in every language", () => {
    const ph = (s: string) => (s.match(/{{\w+}}/g) ?? []).sort().join();
    for (const l of ["fr", "ar"]) {
      const o = load(l);
      for (const k of Object.keys(en)) expect(ph(o[k]), `${l}:${k}`).toBe(ph(en[k]));
    }
  });
  it("defines every static key used by the components", () => {
    const files: string[] = [];
    const walk = (d: string) => {
      for (const n of readdirSync(d)) {
        const p = join(d, n);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.tsx?$/.test(n)) files.push(p);
      }
    };
    walk(join(SRC, "components", "invoice-scan"));
    const missing = new Set<string>();
    for (const f of files) {
      for (const m of readFileSync(f, "utf8").matchAll(/["'`](invoice_scan\.[a-z_.]+[a-z_])["'`]/g)) {
        if (!(m[1] in en)) missing.add(m[1]);
      }
    }
    expect([...missing]).toEqual([]);
  });
});
