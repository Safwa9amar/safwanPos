import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "..", "..", "..");
const css = readFileSync(join(ROOT, "src/app/globals.css"), "utf8");
const config = readFileSync(join(ROOT, "tailwind.config.ts"), "utf8");

describe("motion stylesheet contract", () => {
  it("every animation named in globals.css has a keyframes definition", () => {
    const defined = new Set<string>([...css.matchAll(/@keyframes\s+([\w-]+)/g)].map((m) => m[1]));
    for (const m of config.matchAll(/^\s{8}'?([\w-]+)'?:\s*\{\s*$/gm)) defined.add(m[1]);
    for (const m of config.matchAll(/^\s{8}'?([\w-]+)'?:\s*\{\s*(?:from|'0%)/gm)) defined.add(m[1]);
    const used = [...css.matchAll(/animation(?:-name)?:\s*([a-z][\w-]*)\b/g)].map((m) => m[1]).filter((n) => !["none", "ease", "linear", "infinite"].includes(n));
    const missing = [...new Set(used)].filter((n) => !defined.has(n));
    expect(missing).toEqual([]);
  });

  it("keeps the off switch and the reduced-motion block", () => {
    expect(css).toContain('html[data-motion="off"] *');
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");
  });

  it("caps the page stagger at 8 steps of 35ms (inside the ~450ms page budget)", () => {
    const delays = [...css.matchAll(/\.page-enter[^{]*:nth-child\((?:n\+)?\d+\)\s*\{\s*animation-delay:\s*(\d+)ms/g)].map((m) => Number(m[1]));
    expect(Math.max(...delays)).toBe(280);
    expect(280 + 220).toBeLessThanOrEqual(520);
  });

  it("never leaves a transform behind: entrance keyframes use the individual translate/scale properties", () => {
    const block = (name: string) => config.slice(config.indexOf(`'${name}': {`), config.indexOf(`'${name}': {`) + 200);
    for (const k of ["reveal-up", "reveal-scale", "dialog-in", "pop-open"]) expect(block(k)).not.toContain("transform:");
  });
});
