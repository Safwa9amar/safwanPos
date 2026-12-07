"use client";

import { FadeImage as Image } from "@/components/ui/fade-image";
import { Boxes } from "lucide-react";

import { cn } from "@/lib/utils";

/** Cover / product thumbnail with a neutral placeholder. */
export function PackImage({
  src,
  alt,
  className,
}: {
  src: string | null | undefined;
  alt: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "relative flex shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted text-muted-foreground",
        className
      )}
    >
      {src ? (
        <Image src={src} alt={alt} fill unoptimized className="object-cover" />
      ) : (
        <Boxes className="h-1/2 w-1/2" aria-hidden />
      )}
    </div>
  );
}
