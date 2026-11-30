import { describe, expect, it } from "vitest";

import en from "@/locales/en/backup.json";
import fr from "@/locales/fr/backup.json";
import ar from "@/locales/ar/backup.json";
import { BACKUP_SECTIONS, backupFileName, errorKey, looksLikeBackup, slugify, totalChanges } from "@/lib/backup";

describe("backup helpers", () => {
  it("names the file blink-pos-backup-<slug>-<date>.json", () => {
    expect(backupFileName("Épicerie El Baraka!", new Date(Date.UTC(2026, 10, 30, 9, 5)), true)).toBe(
      "blink-pos-backup-epicerie-el-baraka-2026-11-30-0905.json"
    );
    expect(slugify("")).toBe("store");
    expect(slugify("متجر")).toBe("store");
  });
  it("maps server failures to message keys", () => {
    expect(errorKey(403, { error: "Invalid PIN" })).toBe("error.wrong_pin");
    expect(errorKey(403, { code: "pin_locked" })).toBe("error.pin_locked");
    expect(errorKey(400, { error: "PIN not set up" })).toBe("error.pin_not_set");
    expect(errorKey(400, { code: "wrong_store" })).toBe("error.wrong_store");
    expect(errorKey(400, { code: "checksum_mismatch" })).toBe("error.checksum_mismatch");
    expect(errorKey(413, null)).toBe("error.too_large");
    expect(errorKey(500, null)).toBe("error.generic");
  });
  it("sniffs backup files and totals changes", () => {
    expect(looksLikeBackup('{"format":"blink-pos-backup","version":1}')).toBe(true);
    expect(looksLikeBackup('{"hello":1}')).toBe(false);
    expect(totalChanges({ a: { new: 2, changed: 1, unchanged: 5 } })).toBe(3);
  });
  it("has every message in en, fr and ar", () => {
    const keys = Object.keys(en).sort();
    expect(Object.keys(fr).sort()).toEqual(keys);
    expect(Object.keys(ar).sort()).toEqual(keys);
    for (const s of BACKUP_SECTIONS) expect(en).toHaveProperty([`backup.table.${s}`]);
  });
});
