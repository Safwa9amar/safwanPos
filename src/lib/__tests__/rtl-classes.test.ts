import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Guards the RTL convention: layout classes are logical (ms-/me-/ps-/pe-,
 * start-/end-, text-start/text-end, border-s/e, rounded-s/e) so the UI mirrors
 * in Arabic for free. Physical utilities are rejected unless allowlisted.
 */
const SRC = join(__dirname, "..", "..");

// Whole files that are physical on purpose.
const ALLOWED_FILES = new Set([
  // shadcn sidebar/sheet/carousel position themselves from an explicit physical
  // side prop (the sidebar derives it from the page direction itself).
  "components/ui/sidebar.tsx",
  "components/ui/sheet.tsx",
  "components/ui/carousel.tsx",
]);

// Line-level exceptions: genuinely physical or direction-neutral.
const ALLOWED_LINE = [
  /data-\[side=(left|right)\]/, // Radix reports the physical side it placed content on
  /left-\[50%\]|-translate-x-\[?50%|translate-x-\[-50%\]|left-1\/2/, // symmetric centring
  /translate-x-0\b/, // reset
  /radix-toast-swipe/, // CSS var already follows the swipe direction
  /rtl:space-x-reverse/, // space-x paired with its RTL mirror
  /rtl:origin-right/, // origin-left paired with its mirror
  /rtl:data-\[state=checked\]:-translate-x-5/, // switch thumb, mirrored
];

const PHYSICAL = [
  /(^|[\s"'`:[>])-?(m|p)[lr]-(\d|\[|px|auto)/,
  /(^|[\s"'`:])-?(left|right)-(\d|\[|px)/,
  /(^|[\s"'`:])text-(left|right)(?![\w-])/,
  /(^|[\s"'`:])border-[lr](?![a-z])/,
  /(^|[\s"'`:])rounded-(l|r|tl|tr|bl|br)-/,
  /(^|[\s"'`:])-?space-x-/,
  /(^|[\s"'`:])divide-x/,
  /(^|[\s"'`:])-?translate-x-/,
  /(^|[\s"'`:])origin-(left|right)/,
  /(^|[\s"'`:])float-(left|right)/,
];

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name === "__tests__" || name === "node_modules") continue;
      walk(p, out);
    } else if (p.endsWith(".tsx")) out.push(p);
  }
  return out;
}

describe("RTL: no physical Tailwind direction utilities", () => {
  it("uses logical utilities across src/**/*.tsx", () => {
    const offenders: string[] = [];
    for (const file of walk(SRC)) {
      const rel = relative(SRC, file).split("\\").join("/");
      if (ALLOWED_FILES.has(rel)) continue;
      readFileSync(file, "utf8")
        .split("\n")
        .forEach((line, i) => {
          if (ALLOWED_LINE.some((re) => re.test(line))) return;
          if (PHYSICAL.some((re) => re.test(line))) offenders.push(`${rel}:${i + 1}: ${line.trim().slice(0, 120)}`);
        });
    }
    expect(offenders).toEqual([]);
  });
});

import { plainText } from "@/lib/i18n";
describe("plainText", () => {
  it("drops the bidi isolates Arabic interpolation adds", () => {
    expect(plainText("المبلغ ⁨1 250,00 دج⁩")).toBe("المبلغ 1 250,00 دج");
  });
});
