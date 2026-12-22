import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { cameraProblem, ZXING_WASM_FILE } from "../barcode-camera";

describe("camera barcode decoder", () => {
  it("serves the decoder of the installed zxing-wasm from public/", () => {
    // Updating barcode-detector / zxing-wasm without copying the new .wasm would break camera scans on iOS.
    const { version } = JSON.parse(readFileSync(join(process.cwd(), "node_modules/zxing-wasm/package.json"), "utf8"));
    expect(ZXING_WASM_FILE).toBe(`/vendor/zxing_reader-${version}.wasm`);
    expect(existsSync(join(process.cwd(), "public", ZXING_WASM_FILE))).toBe(true);
    const config = readFileSync(join(process.cwd(), "next.config.ts"), "utf8");
    expect(config).toContain(ZXING_WASM_FILE);
  });

  it("tells a refusal from a missing camera", () => {
    expect(cameraProblem(new DOMException("no", "NotAllowedError"))).toBe("denied");
    expect(cameraProblem(new DOMException("none", "NotFoundError"))).toBe("unavailable");
    expect(cameraProblem(new DOMException("busy", "NotReadableError"))).toBe("error");
    expect(cameraProblem("odd")).toBe("error");
  });
});
