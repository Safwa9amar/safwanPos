import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(__dirname, "..", "..", "..");
const load = (l: string) => JSON.parse(readFileSync(join(SRC, "locales", l, "suppliers.json"), "utf8")) as Record<string, string>;
const poKeys = (o: Record<string, string>) => Object.keys(o).filter((k) => k.startsWith("po.")).sort();

describe("purchase-order i18n", () => {
  const en = load("en");
  it("has the same po.* keys in en, fr and ar", () => {
    expect(poKeys(load("fr"))).toEqual(poKeys(en));
    expect(poKeys(load("ar"))).toEqual(poKeys(en));
  });
  it("has the same placeholders in every language", () => {
    const ph = (s: string) => (s.match(/{{\w+}}/g) ?? []).sort().join();
    for (const l of ["fr", "ar"]) {
      const o = load(l);
      for (const k of poKeys(en)) expect(ph(o[k]), `${l}:${k}`).toBe(ph(en[k]));
    }
  });
  it("defines every po.new.* key used by the components", () => {
    const dir = join(SRC, "components", "purchase-order");
    const missing = new Set<string>();
    for (const f of readdirSync(dir)) {
      for (const m of readFileSync(join(dir, f), "utf8").matchAll(/["'`](po\.new\.[a-z_.]+[a-z_])["'`]/g)) {
        if (!(m[1] in en)) missing.add(m[1]);
      }
    }
    expect([...missing]).toEqual([]);
  });
});
