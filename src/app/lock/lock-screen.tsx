"use client";

import { trackFeature } from "@/lib/usage";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useLiveQuery } from "dexie-react-hooks";
import { ArrowLeft, ArrowRight, Delete, Loader2, LogOut, UserRound } from "lucide-react";

import { BlinkWordmark } from "@/components/icons";
import { LanguageSwitcher } from "@/components/shell/language-switcher";
import { StoreAvatar } from "@/components/shell/store-avatar";
import { ThemeToggle } from "@/components/theme-toggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useAuth } from "@/context/auth-context";
import { useLanguage } from "@/context/language-context";
import { useSync } from "@/context/sync-context";
import { useTranslation } from "@/hooks/use-translation";
import {
  getStaffPick,
  logout,
  lockToOwner,
  unlockStaff,
  type LockOptions,
} from "@/lib/blink/auth-actions";
import { clearActingStaff, writeActingOwner, writeActingStaff } from "@/lib/offline/acting-staff";
import { getMeta, setMeta } from "@/lib/offline/db";
import { setLocallyLocked } from "@/lib/offline/local-lock";
import { offlineOwnerState, ownerCanUnlockOffline } from "@/lib/offline/offline-unlock";
import { afterWrongPin, lockedForSeconds, verifyPinOffline, PIN_TRIES, type PinTries } from "@/lib/offline/pin";
import { cn } from "@/lib/utils";
import { shakeEl } from "@/lib/motion-fx";
import { useValueChange } from "@/hooks/use-value-change";
import { clearLocalSession, refreshShells } from "@/lib/offline/session";

const MIN_PIN = 4;
const MAX_PIN = 6;

type Target = { kind: "owner" } | { kind: "staff"; id: string; name: string; role: string };

/**
 * PIN lock / staff switcher. Pick a staff member + PIN → /pos/staff/unlock;
 * "Back to owner" asks the OWNER's PIN → /pos/staff/lock so a cashier can't
 * elevate. Wrong PINs never leave this screen.
 */
export function LockScreen() {
  const { user } = useAuth();
  const { db, state: syncState } = useSync();
  // Connectivity is "unknown" for the first second or two: do not treat that as offline. After 6 seconds
  // without a heartbeat answer it is treated as offline.
  const [gaveUp, setGaveUp] = useState(false);
  useEffect(() => {
    if (syncState.connectivity !== "unknown") return;
    const id = setTimeout(() => setGaveUp(true), 6000);
    return () => clearTimeout(id);
  }, [syncState.connectivity]);
  const checking = syncState.connectivity === "unknown" && !gaveUp;
  const online = syncState.connectivity === "online";
  const staffRows = useLiveQuery(async () => (db ? db.staff.toArray() : []), [db]) ?? [];
  // Online: the server's list (as before); offline, or if it cannot be fetched: this PC's copy.
  const [serverStaff, setServerStaff] = useState<LockOptions["staff"] | null>(null);
  useEffect(() => {
    if (!online) {
      setServerStaff(null);
      return;
    }
    let cancelled = false;
    getStaffPick()
      .then((list) => !cancelled && setServerStaff(list))
      .catch(() => !cancelled && setServerStaff(null));
    return () => {
      cancelled = true;
    };
  }, [online]);
  const shop = useLiveQuery(async () => (db && user ? db.settings.get(user.storeId) : undefined), [db, user?.storeId]);
  const ownerOffline = offlineOwnerState(shop);
  const showOwner = online || ownerCanUnlockOffline(shop);
  const options: LockOptions = {
    ownerName: user?.ownerName ?? null,
    storeName: shop?.name ?? user?.store.name ?? "",
    storeLogo: shop?.logo ?? user?.store.logo ?? null,
    current: user?.staff ?? null,
    staff: (serverStaff ?? staffRows.filter((s) => s.is_active).map((s) => ({ id: s.id, name: s.name, role: s.role, title: s.title ?? null }))).slice().sort((a, b) => a.name.localeCompare(b.name)),
  };
  const { t } = useTranslation();
  const { dir } = useLanguage();
  const router = useRouter();
  const [target, setTarget] = useState<Target | null>(null);
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [errorVars, setErrorVars] = useState<Record<string, number>>({});
  const [pending, startTransition] = useTransition();

  const Back = dir === "rtl" ? ArrowRight : ArrowLeft;

  // A wrong PIN shakes the dots once: typing the next digit clears the error, so each wrong attempt is a fresh null -> error.
  const dotsRef = useRef<HTMLDivElement>(null);
  useValueChange(error, (_prev, next) => {
    if (next) shakeEl(dotsRef.current);
  });

  const choose = (next: Target | null) => {
    setTarget(next);
    setPin("");
    setError(null);
  };

  const press = (digit: string) => {
    setError(null);
    setPin((p) => (p.length < MAX_PIN ? p + digit : p));
  };

  /** No internet: check the PIN against this PC's copy (staff verifier, or the owner till PIN verifier). */
  const unlockOffline = async () => {
    if (!db || !user || !target) {
      setPin("");
      setError("generic");
      return;
    }
    const key = target.kind === "owner" ? "owner" : target.id;
    const tries = (await getMeta<Record<string, PinTries>>(db, "pinTries")) ?? {};
    const wait = lockedForSeconds(tries[key]);
    if (wait > 0) {
      setPin("");
      setErrorVars({ minutes: Math.max(1, Math.ceil(wait / 60)) });
      setError("pin_locked");
      return;
    }
    const row = target.kind === "staff" ? await db.staff.get(target.id) : null;
    const verifier = target.kind === "owner" ? (await db.settings.get(user.storeId))?.owner_pin_verifier : row?.pin_verifier;
    if (target.kind === "owner" ? !verifier : !row?.is_active || !verifier) {
      setPin("");
      setError(target.kind === "owner" ? "owner_needs_internet" : "staff_needs_internet");
      return;
    }
    if (!(await verifyPinOffline(pin, verifier))) {
      const next = afterWrongPin(tries[key] ?? { count: 0, until: null });
      await setMeta(db, "pinTries", { ...tries, [key]: next });
      setPin("");
      if (next.until) {
        setErrorVars({ minutes: 5 });
        setError("pin_locked");
      } else {
        setErrorVars({ count: PIN_TRIES - next.count });
        setError("attempts_left");
      }
      return;
    }
    await setMeta(db, "pinTries", { ...tries, [key]: { count: 0, until: null } });
    if (target.kind === "owner") writeActingOwner(user.storeId);
    else if (row) writeActingStaff(user.storeId, { id: row.id, name: row.name, role: row.role, title: row.title ?? null, permissions: row.permissions ?? null });
    trackFeature(target.kind === "owner" ? "unlock.offline_owner" : "unlock.offline_staff");
    setLocallyLocked(false);
    // Hard navigation: offline, the till shell is served from the cache by the service worker.
    window.location.assign("/pos");
  };

  const submit = () => {
    if (!target || pin.length < MIN_PIN || pending || checking) return;
    startTransition(async () => {
      if (!online) {
        await unlockOffline();
        return;
      }
      let res: Awaited<ReturnType<typeof unlockStaff>>;
      try {
        res = target.kind === "owner" ? await lockToOwner(pin) : await unlockStaff(target.id, pin);
      } catch {
        // The server action itself could not run (the connection dropped): fall back to the local check.
        await unlockOffline();
        return;
      }
      if (!res.ok) {
        setPin("");
        if (res.status === 401) {
          // session_ended: nothing to unlock any more.
          router.replace("/login");
          return;
        }
        // blink-server could not be reached (BlinkApiError status 0, code "network"): local check.
        if (res.code === "network") {
          await unlockOffline();
          return;
        }
        if (res.code === "pin_locked") {
          setErrorVars({ minutes: Math.max(1, Math.ceil((res.retryAfter ?? 60) / 60)) });
          setError("pin_locked");
        } else if (res.attemptsLeft !== undefined) {
          setErrorVars({ count: res.attemptsLeft });
          setError("attempts_left");
        } else if (res.status === 400 || res.status === 403) {
          // Owner PIN: 400 = "PIN not set up" (no code), 403 = wrong PIN.
          setError(target.kind === "owner" && res.status === 400 ? "no_pin" : "invalid_pin");
        } else {
          setError("generic");
        }
        return;
      }
      // The server session now matches whoever unlocked: the offline stand-in is no longer needed.
      clearActingStaff();
      setLocallyLocked(false);
      // The cached page shells still carry the previous person's name and role.
      await refreshShells();
      router.replace("/pos");
      router.refresh();
    });
  };

  // The PIN screen is showing: remember it on this PC, so a cached till page cannot open offline.
  useEffect(() => {
    setLocallyLocked(true);
  }, []);

  // Physical keyboard entry for tills that have one.
  useEffect(() => {
    if (!target) return;
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === "Backspace") setPin((p) => p.slice(0, -1));
      else if (e.key === "Enter") submit();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, pin, pending, checking]);

  const title =
    target?.kind === "owner"
      ? t("lock.ownerPinTitle")
      : target
        ? target.name
        : t("lock.title");
  const description =
    target?.kind === "owner"
      ? t("lock.ownerPinDescription")
      : target
        ? t("lock.pinLabel")
        : t("lock.description");

  return (
    <div className="relative flex min-h-dvh items-center justify-center bg-background px-4 pb-4 pt-12 sm:py-12">
      <div className="absolute end-2 top-1 flex items-center gap-1 sm:end-4 sm:top-4">
        <LanguageSwitcher />
        <ThemeToggle />
        <Button variant="ghost" size="sm" onClick={() => {
            void clearLocalSession().then(() => logout());
          }}>
          <LogOut className="h-4 w-4 rtl:rotate-180" />
          <span className="hidden sm:inline">{t("lock.signOut")}</span>
        </Button>
      </div>

      <div className="stagger stagger-scale w-full max-w-md">
        <div className="mb-3 flex flex-col items-center gap-2 sm:mb-6 sm:gap-3">
          <BlinkWordmark className="h-8 w-auto sm:h-10" />
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <StoreAvatar logo={options.storeLogo} name={options.storeName} className="h-6 w-6 rounded-md" />
            <span className="font-medium text-foreground">{options.storeName}</span>
          </div>
        </div>

        <Card className="rounded-xl shadow-md">
          <CardHeader className="p-4 pb-2 sm:p-6">
            <CardTitle className="text-xl sm:text-2xl">{title}</CardTitle>
            <CardDescription>{description}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 p-4 pt-2 sm:space-y-4 sm:p-6 sm:pt-0">
            {!target && (
              <div className="space-y-2">
                {!online && !checking && (
                  <p className="px-1 pb-1 text-sm text-muted-foreground">
                    {t(ownerOffline === "ready" ? "lock.offline_hint" : "lock.offline_hint_no_owner_pin")}
                  </p>
                )}
                {showOwner && (
                <button
                  type="button"
                  onClick={() => choose({ kind: "owner" })}
                  className="flex w-full items-center gap-3 rounded-xl border bg-card p-3 text-start transition-colors hover:border-primary hover:bg-accent"
                >
                  <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-accent text-primary">
                    <UserRound className="h-5 w-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">
                      {options.ownerName ?? t("lock.owner")}
                    </span>
                    <span className="block text-xs text-muted-foreground">{t("lock.backToOwner")}</span>
                  </span>
                  <Badge>{t("roles.owner")}</Badge>
                </button>
                )}

                {options.staff.length === 0 && (
                  <p className="px-1 pt-2 text-sm text-muted-foreground">{t("lock.noStaff")}</p>
                )}
                {options.staff.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => choose({ kind: "staff", id: s.id, name: s.name, role: s.role })}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-xl border bg-card p-3 text-start transition-colors hover:border-primary hover:bg-accent",
                      options.current?.id === s.id && "border-primary"
                    )}
                  >
                    <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-secondary text-sm font-semibold">
                      {s.name.slice(0, 2).toUpperCase()}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{s.name}</span>
                      {s.title ? <span className="block truncate text-xs text-muted-foreground">{s.title}</span> : null}
                    </span>
                    <Badge variant="secondary">{t(`roles.${s.role}` as never)}</Badge>
                  </button>
                ))}
              </div>
            )}

            {target && (
              <div className="space-y-3 sm:space-y-4">
                {/* PIN dots */}
                <div ref={dotsRef} className="flex justify-center gap-3 py-2" dir="ltr" aria-label={t("lock.pinLabel")}>
                  {Array.from({ length: MAX_PIN }).map((_, i) => (
                    <span
                      key={i}
                      className={cn(
                        "h-3.5 w-3.5 rounded-full border-2 border-primary transition-colors",
                        i < pin.length ? "bg-primary" : "bg-transparent"
                      )}
                    />
                  ))}
                </div>

                {error && (
                  <p className="text-center text-sm text-destructive" role="alert">
                    {t(`lock.errors.${error}` as never, errorVars)}
                  </p>
                )}

                {/* Numpad: locked LTR so digits keep their order in Arabic. */}
                <div className="mx-auto grid max-w-[16rem] grid-cols-3 gap-2" dir="ltr">
                  {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
                    <Button
                      key={d}
                      type="button"
                      variant="outline"
                      className="h-12 text-xl sm:h-14"
                      disabled={pending}
                      onClick={() => press(d)}
                    >
                      {d}
                    </Button>
                  ))}
                  <Button
                    type="button"
                    variant="ghost"
                    className="h-12 sm:h-14"
                    disabled={pending}
                    onClick={() => choose(null)}
                    aria-label={t("lock.back")}
                  >
                    <Back className="h-5 w-5" />
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="h-12 text-xl sm:h-14"
                    disabled={pending}
                    onClick={() => press("0")}
                  >
                    0
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    className="h-12 sm:h-14"
                    disabled={pending}
                    onClick={() => setPin((p) => p.slice(0, -1))}
                    aria-label="Backspace"
                  >
                    <Delete className="h-5 w-5" />
                  </Button>
                </div>

                <Button className="w-full" disabled={pending || checking || pin.length < MIN_PIN} onClick={submit}>
                  {pending || checking ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  {pending ? t("lock.unlocking") : t("lock.unlock")}
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
