"use client";

import * as React from "react";
import Image from "next/image";

import { cn } from "@/lib/utils";

type Props = React.ComponentProps<typeof Image>;

/**
 * next/image that fades in once it has loaded (opacity only). An image that is already complete when it mounts (cache hit,
 * or the load event fired before hydration) is shown at once, so a cached photo never flashes and a missed `load` event can
 * never leave an image hidden. With motion off the stylesheet keeps it fully visible (`.img-fade`).
 */
export function FadeImage({ className, onLoad, onError, ...props }: Props) {
  const [loaded, setLoaded] = React.useState(false);
  const ref = React.useCallback((img: HTMLImageElement | null) => {
    if (img && img.complete) setLoaded(true);
  }, []);
  return (
    <Image
      {...props}
      ref={ref}
      data-loaded={loaded ? "true" : "false"}
      className={cn("img-fade", className)}
      onLoad={(e) => {
        setLoaded(true);
        onLoad?.(e);
      }}
      onError={(e) => {
        setLoaded(true);
        onError?.(e);
      }}
    />
  );
}
