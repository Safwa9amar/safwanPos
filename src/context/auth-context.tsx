"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  ReactNode,
} from "react";

import { chooseEffectiveUser, preferLocalUser, shouldWriteLastUser, type AuthReason } from "@/lib/blink/auth-state";
import { logout as logoutAction } from "@/lib/blink/auth-actions";
import type { AuthUser } from "@/lib/blink/types/core";
import { applyActingStaff, readActingStaff, ACTING_STAFF_EVENT, type ActingStaff } from "@/lib/offline/acting-staff";
import { clearLastUser, readLastUser, writeLastUser } from "@/lib/offline/last-user";
import { clearLocalSession } from "@/lib/offline/session";

/**
 * Client view of the Blink POS session. The server (root layout) resolves the
 * user from the `pos_at` cookie and passes it in; `checkUser` re-reads it from
 * `/api/session`. `user.role` keeps the legacy values (ADMIN | CASHIER |
 * PHONE_REPAIR) for un-ported components; new code should read `user.posRole`.
 */
interface AuthContextType {
  user: AuthUser | null;
  loading: boolean;
  /** The staff member of the SERVER session (not the offline stand-in); null = the owner. */
  sessionStaffId: string | null;
  /** `restoring`: reading the last-known user; `unreachable`: Blink cannot be reached and there is none; else `ok`/`signed_out`. */
  authStatus: "ok" | "restoring" | "unreachable" | "signed_out";
  checkUser: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  loading: true,
  sessionStaffId: null,
  authStatus: "signed_out",
  checkUser: async () => {},
  logout: async () => {},
});

export const AuthProvider = ({
  children,
  initialUser = null,
  reason = null,
  storeId = null,
}: {
  children: ReactNode;
  initialUser?: AuthUser | null;
  /** Why `initialUser` is null: signed out, or Blink could not be reached. */
  reason?: AuthReason | null;
  /** The store of the session cookie (set when `reason` is `unreachable`). */
  storeId?: string | null;
}) => {
  const [state, setState] = useState({ src: initialUser, user: initialUser });
  const [loading, setLoading] = useState(false);

  // The root layout re-renders (router.refresh) after sign-in, unlock, store
  // switch…; follow its value (state adjusted during render, not in an effect).
  if (state.src !== initialUser) {
    setState({ src: initialUser, user: initialUser });
  }
  const serverUser = state.user;
  // Last-known user (localStorage), read after mount to avoid a hydration mismatch; undefined = not read yet.
  const [snapshot, setSnapshot] = useState<AuthUser | null | undefined>(undefined);
  // Offline, the page may be a cached shell (its user is from when it was cached): see `preferLocalUser`.
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const sync = () => setOffline(typeof navigator !== "undefined" && navigator.onLine === false);
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);
  useEffect(() => {
    const last = readLastUser();
    setSnapshot(last);
    if (serverUser) {
      if (shouldWriteLastUser({ offline, snapshot: last })) writeLastUser(serverUser);
    } else if (reason === "signed_out") clearLastUser();
  }, [serverUser, reason, offline]);
  const shownServerUser = useMemo(() => preferLocalUser({ serverUser, snapshot, offline }), [serverUser, snapshot, offline]);
  const chosen = chooseEffectiveUser({ serverUser: shownServerUser, reason: serverUser ? null : reason ?? "signed_out", snapshot, storeId });
  const user = chosen.user;
  const authStatus = chosen.user ? "ok" : chosen.status;
  // An offline staff switch (lock screen, no internet) on top of the cached server session.
  // Read after mount: localStorage does not exist during the server render.
  const [acting, setActing] = useState<ActingStaff | null>(null);
  useEffect(() => {
    const read = () => setActing(readActingStaff(user?.storeId));
    read();
    window.addEventListener(ACTING_STAFF_EVENT, read);
    return () => window.removeEventListener(ACTING_STAFF_EVENT, read);
  }, [user?.storeId]);
  // Signed in through the Blink app handoff (a server redirect, so no client code saw it succeed).
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("signed_in") !== "1") return;
    void clearLocalSession();
    url.searchParams.delete("signed_in");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
  }, []);
  const effectiveUser = useMemo(() => applyActingStaff(user, acting), [user, acting]);
  const setUser = useCallback(
    (next: AuthUser | null) => setState((s) => ({ ...s, user: next })),
    []
  );

  const checkUser = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/session", { cache: "no-store" });
      if (response.ok) {
        const data = (await response.json()) as { user: AuthUser | null };
        setUser(data.user);
      } else if (response.status !== 503) {
        setUser(null);
      } // 503: Blink unreachable, which is not "signed out": keep the current user.
    } catch {
      // Network error: same, keep the current user.
    } finally {
      setLoading(false);
    }
  }, [setUser]);

  const logout = useCallback(async () => {
    setUser(null);
    // The cached till shell carries the signed-in user's name and role.
    await clearLocalSession();
    await logoutAction(); // revokes the session, clears cookies, redirects to /login
  }, [setUser]);

  return (
    <AuthContext.Provider value={{ user: effectiveUser, loading, sessionStaffId: serverUser?.staff?.id ?? null, authStatus, checkUser, logout }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
