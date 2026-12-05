"use client";

import { Loader2 } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { AuthShell } from "@/components/auth/auth-shell";
import { authErrorKey } from "@/components/auth/auth-errors";
import { StorePicker } from "@/components/auth/store-picker";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { getNavigationPreference } from "@/context/navigation-context";
import { useTranslation } from "@/hooks/use-translation";
import { oauthSignIn, selectStore } from "@/lib/blink/auth-actions";
import type { PosStoreDto } from "@/lib/blink/types/core";
import { getSupabaseBrowser, oauthConfigured } from "@/lib/supabase-browser";
import { clearLocalSession } from "@/lib/offline/session";

/** Lands here after Google/Apple: PKCE code → Supabase session → POS outcome. */
export function CallbackClient() {
  const { t } = useTranslation();
  const router = useRouter();
  const params = useSearchParams();
  const started = useRef(false);

  const [stores, setStores] = useState<PosStoreDto[] | null>(null);
  const [pickToken, setPickToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const done = useCallback(() => {
    // A fresh sign-in: forget the previous session's cached pages, acting staff and lock flag.
    void clearLocalSession();
    const preferred = getNavigationPreference();
    router.replace(preferred === "launchpad" ? "/home" : "/pos");
    router.refresh();
  }, [router]);

  const fail = useCallback(() => router.replace("/login?error=oauth"), [router]);

  useEffect(() => {
    // The code is single-use: guard against React strict-mode double effects.
    if (started.current) return;
    started.current = true;

    const code = params.get("code");
    if (!oauthConfigured || !code || params.get("error") || params.get("error_description")) {
      fail();
      return;
    }
    (async () => {
      const supabase = getSupabaseBrowser();
      try {
        const { data, error: exErr } = await supabase.auth.exchangeCodeForSession(code);
        const accessToken = data.session?.access_token;
        if (exErr || !accessToken) return fail();
        const res = await oauthSignIn(accessToken);
        // The Supabase session was only needed for this exchange.
        await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
        if (!res.ok) return fail();
        if (res.status === "signed_in") return done();
        if (res.status === "onboarding") return router.replace("/signup");
        setStores(res.stores);
        setPickToken(res.pickToken);
      } catch {
        fail();
      }
    })();
  }, [params, fail, done, router]);

  const onPick = async (storeId: string) => {
    setBusy(true);
    setError(null);
    const res = await selectStore(pickToken, storeId);
    if (!res.ok) {
      setBusy(false);
      setError(authErrorKey(res, "store"));
      if (res.code === "pick_expired") router.replace("/login");
      return;
    }
    done();
  };

  return (
    <AuthShell>
      <Card className="rounded-xl shadow-md">
        {stores ? (
          <>
            <StorePicker stores={stores} busy={busy} error={error} onPick={onPick} />
            <CardContent className="pt-0">
              <Button variant="ghost" size="sm" onClick={() => router.replace("/login")}>
                {t("login.backToLogin")}
              </Button>
            </CardContent>
          </>
        ) : (
          <CardContent className="flex items-center justify-center gap-2 p-8 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            {t("login.oauthFinishing")}
          </CardContent>
        )}
      </Card>
    </AuthShell>
  );
}
