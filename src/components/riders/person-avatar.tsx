"use client";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";

const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");

/** Round photo with the person's initials as the fallback. */
export function PersonAvatar({ name, uri, className }: { name: string; uri?: string | null; className?: string }) {
  return (
    <Avatar className={cn("h-11 w-11", className)}>
      {uri ? <AvatarImage src={uri} alt="" /> : null}
      <AvatarFallback className="bg-accent text-sm font-semibold text-primary">{initials(name) || "?"}</AvatarFallback>
    </Avatar>
  );
}
