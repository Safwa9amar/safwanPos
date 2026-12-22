"use client";

import { useSyncExternalStore } from "react";

import { useMediaQuery } from "@/hooks/use-media-query";
import { cameraSupported } from "@/lib/barcode-camera";

/** Camera support never changes while the page is open. */
const noSubscribe = () => () => {};

/**
 * Show a "scan with the camera" button: the device can film and is a touch screen or a phone. A desktop till has a
 * barcode scanner (and at most a webcam facing the cashier), so it gets none.
 */
export function useCanFilm(): boolean {
  const supported = useSyncExternalStore(noSubscribe, cameraSupported, () => false);
  const touch = useMediaQuery("(pointer: coarse)", false);
  const phone = useMediaQuery("(max-width: 767px)", false);
  return supported && (touch || phone);
}
