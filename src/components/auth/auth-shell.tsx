import type { ReactNode } from "react";

import { BlinkWordmark } from "@/components/icons";
import { LanguageSwitcher } from "@/components/shell/language-switcher";
import { ThemeToggle } from "@/components/theme-toggle";
import { cn } from "@/lib/utils";

/** Page frame shared by /login, /signup and /auth/callback: wordmark, language + theme switchers. */
export function AuthShell({
  children,
  wide = false,
}: {
  children: ReactNode;
  /** Wider column (the store wizard). */
  wide?: boolean;
}) {
  return (
    <div className="relative flex min-h-dvh justify-center bg-background px-4 pb-8 pt-16 sm:py-12">
      <div className="absolute end-4 top-4 flex items-center gap-1">
        <LanguageSwitcher />
        <ThemeToggle />
      </div>
      <div className={cn("stagger stagger-scale w-full", wide ? "max-w-3xl" : "max-w-md", !wide && "self-center")}>
        <div className="mb-6 flex justify-center">
          <BlinkWordmark className="h-12 w-auto" />
        </div>
        {children}
      </div>
    </div>
  );
}
