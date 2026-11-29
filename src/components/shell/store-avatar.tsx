import { Store } from "lucide-react";

import { cn } from "@/lib/utils";

/** Store logo, falling back to a pink tint tile with a store glyph. */
export function StoreAvatar({
  logo,
  name,
  className,
}: {
  logo?: string | null;
  name?: string | null;
  className?: string;
}) {
  if (logo) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={logo}
        alt={name ?? ""}
        className={cn("h-9 w-9 shrink-0 rounded-xl border bg-card object-cover", className)}
      />
    );
  }
  return (
    <span
      className={cn(
        "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent text-primary",
        className
      )}
    >
      <Store className="h-4 w-4" />
    </span>
  );
}
