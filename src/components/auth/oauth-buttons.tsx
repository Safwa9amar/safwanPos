"use client";

import { Loader2 } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { useTranslation } from "@/hooks/use-translation";
import { getSupabaseBrowser, oauthConfigured } from "@/lib/supabase-browser";

type Provider = "google" | "apple";

const GoogleIcon = () => (
  <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden>
    <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5a5.5 5.5 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8z" />
    <path fill="#34A853" d="M12 24c3.2 0 6-1.1 7.9-2.9l-3.9-3c-1.1.7-2.4 1.1-4 1.1-3.1 0-5.7-2.1-6.6-4.9H1.4v3.1A12 12 0 0 0 12 24z" />
    <path fill="#FBBC05" d="M5.4 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.4a12 12 0 0 0 0 10.8l4-3.1z" />
    <path fill="#EA4335" d="M12 4.8c1.7 0 3.3.6 4.5 1.8l3.4-3.4A12 12 0 0 0 1.4 6.6l4 3.1C6.3 6.9 8.9 4.8 12 4.8z" />
  </svg>
);

const AppleIcon = () => (
  <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current" aria-hidden>
    <path d="M17.05 12.04c-.03-2.5 2.04-3.7 2.13-3.76-1.16-1.7-2.97-1.93-3.61-1.96-1.54-.16-3 .9-3.78.9-.79 0-1.99-.88-3.27-.85-1.68.02-3.23.98-4.1 2.48-1.75 3.03-.45 7.53 1.26 9.99.83 1.2 1.83 2.55 3.13 2.5 1.26-.05 1.73-.81 3.25-.81 1.52 0 1.95.81 3.28.78 1.35-.02 2.21-1.22 3.04-2.43.96-1.39 1.35-2.74 1.37-2.81-.03-.01-2.63-1.01-2.66-4.01zM14.56 4.7c.69-.84 1.16-2 1.03-3.16-1 .04-2.2.66-2.92 1.5-.64.74-1.2 1.92-1.05 3.05 1.11.09 2.24-.56 2.94-1.39z" />
  </svg>
);

/** "Continue with Google / Apple". Hidden when the Supabase env vars are missing. */
export function OAuthButtons({ onError }: { onError: (key: string) => void }) {
  const { t } = useTranslation();
  const [pending, setPending] = useState<Provider | null>(null);
  if (!oauthConfigured) return null;

  const start = async (provider: Provider) => {
    setPending(provider);
    try {
      const { error } = await getSupabaseBrowser().auth.signInWithOAuth({
        provider,
        options: { redirectTo: `${window.location.origin}/auth/callback` },
      });
      if (error) throw error;
      // The browser is now navigating to the provider.
    } catch {
      setPending(null);
      onError("oauth_failed");
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        <span className="h-px flex-1 bg-border" />
        {t("login.or")}
        <span className="h-px flex-1 bg-border" />
      </div>
      <div className="grid gap-2">
        {(["google", "apple"] as const).map((p) => (
          <Button
            key={p}
            type="button"
            variant="outline"
            className="w-full"
            disabled={pending !== null}
            onClick={() => void start(p)}
          >
            {pending === p ? <Loader2 className="h-4 w-4 animate-spin" /> : p === "google" ? <GoogleIcon /> : <AppleIcon />}
            {t(p === "google" ? "login.continueGoogle" : "login.continueApple")}
          </Button>
        ))}
      </div>
    </div>
  );
}
