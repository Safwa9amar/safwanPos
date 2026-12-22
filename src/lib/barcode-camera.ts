/**
 * Barcode reading from the camera for the till.
 *
 * The browser's own `BarcodeDetector` is used where it exists (Chrome on Android). Elsewhere (iOS Safari, the iOS app's
 * WebView) the `barcode-detector` ponyfill reads codes with ZXing compiled to WebAssembly. Its `.wasm` is served by the
 * POS itself from `public/vendor` and precached by the service worker (next.config.ts), so scanning works offline.
 */

/** The decoder file in `public/vendor`. Updating `barcode-detector` / `zxing-wasm` means copying the new file there. */
export const ZXING_WASM_FILE = "/vendor/zxing_reader-3.1.9.wasm";

/** Shop products (EAN / UPC), shelf and carton labels (Code 128, Code 39, ITF), and QR codes. */
const FORMATS = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "code_93", "itf", "codabar", "qr_code", "data_matrix"] as const;

export interface CodeDetector {
  detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]>;
}

interface NativeDetectorClass {
  new (options: { formats: string[] }): CodeDetector;
  getSupportedFormats(): Promise<string[]>;
}

let loading: Promise<CodeDetector> | null = null;

/** The detector, loaded once (the WebAssembly decoder is fetched only on first use, and only without a native one). */
export function loadDetector(): Promise<CodeDetector> {
  loading ??= (async () => {
    const Native = (globalThis as { BarcodeDetector?: NativeDetectorClass }).BarcodeDetector;
    if (Native) {
      try {
        const supported = await Native.getSupportedFormats();
        const formats = FORMATS.filter((f) => supported.includes(f));
        if (formats.includes("ean_13")) return new Native({ formats });
      } catch {
        // Fall through to the WebAssembly reader.
      }
    }
    const { BarcodeDetector, prepareZXingModule } = await import("barcode-detector/ponyfill");
    prepareZXingModule({
      overrides: {
        locateFile: (path: string, prefix: string) => (path.endsWith(".wasm") ? ZXING_WASM_FILE : prefix + path),
      },
    });
    return new BarcodeDetector({ formats: [...FORMATS] });
  })();
  // A failed load is retried on the next open instead of staying broken.
  loading.catch(() => {
    loading = null;
  });
  return loading;
}

/** The device can film (a secure page with `getUserMedia`). */
export function cameraSupported(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getUserMedia === "function";
}

export type CameraProblem = "denied" | "unavailable" | "error";

/** What went wrong when opening the camera, from the `getUserMedia` error. */
export function cameraProblem(error: unknown): CameraProblem {
  const name = error instanceof DOMException || error instanceof Error ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return "denied";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "unavailable";
  return "error";
}
