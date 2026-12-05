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

import { logout as logoutAction } from "@/lib/blink/auth-actions";
import type { AuthUser } from "@/lib/blink/types/core";
import { applyActingStaff, readActingStaff, ACTING_STAFF_EVENT, type ActingStaff } from "@/lib/offline/acting-staff";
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
  checkUser: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  loading: true,
  sessionStaffId: null,
  checkUser: async () => {},
  logout: async () => {},
});

export const AuthProvider = ({
  children,
  initialUser = null,
}: {
  children: ReactNode;
  initialUser?: AuthUser | null;
}) => {
  const [state, setState] = useState({ src: initialUser, user: initialUser });
  const [loading, setLoading] = useState(false);

  // The root layout re-renders (router.refresh) after sign-in, unlock, store
  // switch…; follow its value (state adjusted during render, not in an effect).
  if (state.src !== initialUser) {
    setState({ src: initialUser, user: initialUser });
  }
  const user = state.user;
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
      } else {
        setUser(null);
      }
    } catch {
      setUser(null);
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
    <AuthContext.Provider value={{ user: effectiveUser, loading, sessionStaffId: user?.staff?.id ?? null, checkUser, logout }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
