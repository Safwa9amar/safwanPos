# Blink POS Offline — Stage 1C (Staff PIN Without Internet) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A shift change works with no internet: the till can be locked, and a staff member can unlock it with their PIN; every sale made afterwards is recorded under that staff member. When the connection returns, the till asks for the PIN once more so the server session matches.

**Architecture:** The pull sends each active staff member's PIN verifier (the server's own scrypt hash). The lock screen becomes a thin page that lists staff from the local database. Online it behaves exactly as today (server checks the PIN). Offline it checks the PIN in the browser with the same scrypt parameters, with its own attempt limit, and stores a local "acting staff" that `useAuth()` applies on top of the cached session.

**Tech Stack:** as Stage 1A, plus `@noble/hashes` (scrypt in the browser; WebCrypto has none).

**Depends on:** Stage 1A (thin `/pos`, local lock flag, per-operation staff).

**Spec:** `docs/superpowers/specs/2026-12-05-pos-offline-sync-design.md` §6.

---

## Decisions this plan makes (confirm before executing)

1. **The owner cannot unlock offline.** The spec said "the owner's PIN works the same way". It should not: the owner's PIN is their **Blink account PIN** (`users.pin_hash`), the same one that authorises Blink Cash payments and dues. Copying its verifier to a shop PC would let anyone with access to that PC try all 10 000 four-digit PINs offline and learn it. So:
   - Offline, the lock screen offers **staff only**. "Back to owner" needs internet.
   - **A shop with no staff accounts cannot use the lock offline.** If the owner locks the till while offline, it stays locked until the internet returns. The lock button warns before doing that.
   - If owners need offline unlock, the clean answer is a separate "till PIN" for the owner that protects nothing but the till. That is a small follow-up, not built here.
2. **Staff verifiers are on the PC.** A 4–6 digit staff PIN can be brute-forced by someone with full access to the PC's browser storage (a cashier could learn a manager's PIN). The spec accepted this for staff. The local attempt limit stops guessing at the lock screen, not a technical attack.
3. **Server stays the authority online.** With a connection, unlock and lock go through the server as today (its attempt counter, its lockout). The local check is used only when the server cannot be reached.
4. **One PIN again after reconnecting.** An offline switch changes who is acting on the till but not the server session. When the connection returns, the till goes to the PIN screen once; the server then mints the matching session. Sales made offline are already attributed correctly because each operation carries its staff member.

## Scope

In: staff lock / unlock offline, local attempt limit, effective user, reconnect re-check, lock button offline. Out: owner offline PIN (see decision 1), staff management offline, role gates on pages that are not available offline anyway.

## Ground rules

As Stage 1A. **No migration in this plan.**

## File map

**SERVER**
| File | Responsibility |
|---|---|
| `src/lib/pos-sync-pull.ts` (+ test) | `staff` rows carry `pin_verifier`; inactive staff carry none |

**POS**
| File | Responsibility |
|---|---|
| `src/lib/offline/pin.ts` (+ test) | Verify a PIN against a verifier; attempt limit |
| `src/lib/offline/acting-staff.ts` (+ test) | Who is acting on this till while offline |
| `src/lib/offline/types.ts` | `LocalStaff.pin_verifier` |
| `src/context/auth-context.tsx` | `user` reflects the acting staff |
| `src/app/lock/page.tsx`, `src/app/lock/lock-screen.tsx` | Thin lock page; offline unlock |
| `src/hooks/use-lock-till.ts`, `src/components/shell/user-menu.tsx`, `sidebar-footer.tsx`, `src/components/search/search-palette.tsx` | Lock button works offline |
| `src/context/sync-context.tsx` | Back online after an offline switch → PIN screen |
| `src/app/sw.ts` | `/lock` joins the thin pages |
| locales `auth.json` (the `lock.*` keys live there; check with `grep -rn '"lock.lockTill"' src/locales/en`) | Texts |

---

## Task 1: Send staff PIN verifiers to the till (SERVER, test first)

**Files:**
- Modify: `src/lib/pos-sync-pull.ts`, `src/lib/pos-sync-pull.test.ts`

- [ ] **Step 1: Failing test** — add to `src/lib/pos-sync-pull.test.ts`:

```ts
import { tillStaffRow } from "./pos-sync-pull";

  it("gives the till a staff member's PIN verifier only while they are active", () => {
    const row = { id: "s1", name: "Amine", role: "cashier", is_active: true, pin_hash: "scrypt$aa$bb", pin_failed_attempts: 3, updated_at: "u" };
    assert.deepEqual(tillStaffRow(row), { id: "s1", name: "Amine", role: "cashier", is_active: true, pin_verifier: "scrypt$aa$bb", updated_at: "u" });
    assert.equal(tillStaffRow({ ...row, is_active: false }).pin_verifier, null);
  });
```

- [ ] **Step 2: Run, expect failure; implement** — in `src/lib/pos-sync-pull.ts`:

```ts
/**
 * A pos_staff row as the till keeps it. `pin_verifier` is the stored PIN hash (scrypt$salt$key, or a legacy
 * sha256 hex): the till checks a PIN against it when the server cannot be reached. Never the owner's PIN
 * (users.pin_hash also authorises payments) and never for an inactive staff member.
 */
export function tillStaffRow(row: any) {
  return {
    id: row.id as string,
    name: row.name as string,
    role: row.role as string,
    is_active: !!row.is_active,
    pin_verifier: row.is_active ? ((row.pin_hash as string | null) ?? null) : null,
    updated_at: row.updated_at as string,
  };
}
```
and in the `staff` entry: select `"id, name, role, is_active, pin_hash, updated_at"` and `return (data ?? []).map(tillStaffRow);`.

A PIN change updates `pos_staff` (the `updated_at` trigger fires), so the new verifier reaches tills on their next pull. Wrong-PIN counters also update the row; the till simply re-receives the same verifier.

- [ ] **Step 3: Run, commit**

```bash
npx tsx --test src/lib/pos-sync-pull.test.ts && npm run typecheck && npm test
git add -A && git commit -m "feat(pos-sync): staff PIN verifiers in the till's copy (active staff only)"
```

---

## Task 2: Check a PIN in the browser (POS, test first)

**Files:**
- Create: `src/lib/offline/pin.ts`, `src/lib/offline/__tests__/pin.test.ts`
- Modify: `package.json`, `src/lib/offline/types.ts`

- [ ] **Step 1: Install and type**

```bash
cd ~/safwanPos-wt/pos-offline && npm i @noble/hashes@^1
```
`src/lib/offline/types.ts`, in `LocalStaff`: add `/** The server's PIN hash; null for inactive staff. */ pin_verifier: string | null;`.

- [ ] **Step 2: Failing tests** — `src/lib/offline/__tests__/pin.test.ts`. The fixtures are made with Node's own scrypt, exactly as blink-server's `hashPin` does (`crypto.scrypt(pin, salt, 32)`, default N=16384, r=8, p=1).

```ts
import { createHash, scryptSync } from "node:crypto";

import { describe, expect, it } from "vitest";

import { afterWrongPin, lockedForSeconds, verifyPinOffline, PIN_TRIES, PIN_WAIT_MS } from "@/lib/offline/pin";

const serverHash = (pin: string) => {
  const salt = Buffer.from("00112233445566778899aabbccddeeff", "hex");
  return `scrypt$${salt.toString("hex")}$${scryptSync(pin, salt, 32).toString("hex")}`;
};

describe("offline PIN", () => {
  it("accepts the right PIN against a server scrypt hash and refuses a wrong one", async () => {
    const verifier = serverHash("4821");
    expect(await verifyPinOffline("4821", verifier)).toBe(true);
    expect(await verifyPinOffline("4822", verifier)).toBe(false);
  });
  it("still understands the old sha256 hashes", async () => {
    const legacy = createHash("sha256").update("1234").digest("hex");
    expect(await verifyPinOffline("1234", legacy)).toBe(true);
    expect(await verifyPinOffline("1235", legacy)).toBe(false);
  });
  it("refuses a missing or broken verifier, and a PIN that is not 4 to 6 digits", async () => {
    expect(await verifyPinOffline("1234", null)).toBe(false);
    expect(await verifyPinOffline("1234", "scrypt$zz")).toBe(false);
    expect(await verifyPinOffline("12", serverHash("12"))).toBe(false);
    expect(await verifyPinOffline("12a4", serverHash("12a4"))).toBe(false);
  });
  it("after 5 wrong PINs, makes that staff member wait 5 minutes", () => {
    const now = new Date("2026-12-06T10:00:00Z");
    let s = { count: 0, until: null as string | null };
    for (let i = 1; i < PIN_TRIES; i++) {
      s = afterWrongPin(s, now);
      expect(s).toEqual({ count: i, until: null });
    }
    s = afterWrongPin(s, now);
    expect(s).toEqual({ count: 0, until: new Date(now.getTime() + PIN_WAIT_MS).toISOString() });
    expect(lockedForSeconds(s, now)).toBe(300);
    expect(lockedForSeconds(s, new Date(now.getTime() + PIN_WAIT_MS + 1))).toBe(0);
    expect(lockedForSeconds({ count: 2, until: null }, now)).toBe(0);
  });
});
```

- [ ] **Step 3: Run, expect failure; implement** — `src/lib/offline/pin.ts`

```ts
import { scryptAsync } from "@noble/hashes/scrypt";
import { sha256 } from "@noble/hashes/sha256";
import { bytesToHex, hexToBytes, utf8ToBytes } from "@noble/hashes/utils";

/** Same shape the server enforces (blink-server src/validators/pos-auth.ts). */
const PIN_FORMAT = /^\d{4,6}$/;
/** Node's crypto.scrypt defaults, which blink-server's src/lib/pin.ts uses. Change them only together. */
const SCRYPT = { N: 16384, r: 8, p: 1, dkLen: 32 } as const;

export const PIN_TRIES = 5;
export const PIN_WAIT_MS = 5 * 60 * 1000;

function sameHex(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Checks a staff PIN against the verifier from the last sync. Used ONLY when the server cannot be
 * reached; online, the server checks the PIN and keeps its own attempt counter.
 */
export async function verifyPinOffline(pin: string, verifier: string | null | undefined): Promise<boolean> {
  if (!verifier || !PIN_FORMAT.test(pin)) return false;
  try {
    if (!verifier.startsWith("scrypt$")) {
      return sameHex(bytesToHex(sha256(utf8ToBytes(pin))), verifier.toLowerCase());
    }
    const [, saltHex, keyHex] = verifier.split("$");
    if (!saltHex || !keyHex) return false;
    const key = await scryptAsync(utf8ToBytes(pin), hexToBytes(saltHex), SCRYPT);
    return sameHex(bytesToHex(key), keyHex.toLowerCase());
  } catch {
    return false;
  }
}

/** Wrong-PIN counter of one staff member on this till. */
export interface PinTries {
  count: number;
  until: string | null;
}

export function afterWrongPin(state: PinTries, now: Date = new Date()): PinTries {
  const count = state.count + 1;
  return count >= PIN_TRIES ? { count: 0, until: new Date(now.getTime() + PIN_WAIT_MS).toISOString() } : { count, until: null };
}

export function lockedForSeconds(state: PinTries | undefined, now: Date = new Date()): number {
  if (!state?.until) return 0;
  return Math.max(0, Math.ceil((Date.parse(state.until) - now.getTime()) / 1000));
}
```
If the installed `@noble/hashes` major is 2, the import paths end in `.js` (`@noble/hashes/scrypt.js`, `@noble/hashes/sha2.js`); check `node_modules/@noble/hashes/package.json` `exports`.

- [ ] **Step 4: Run, expect pass; commit**

```bash
npx vitest run src/lib/offline/__tests__/pin.test.ts && npm run typecheck
git add -A && git commit -m "feat(offline): verify a staff PIN in the browser, with an attempt limit"
```

---

## Task 3: Who is acting on this till (POS, test first)

Kept in `localStorage` (not IndexedDB) because `useAuth()` must read it synchronously on the first client render.

**Files:**
- Create: `src/lib/offline/acting-staff.ts`, `src/lib/offline/__tests__/acting-staff.test.ts`

- [ ] **Step 1: Failing tests** — `src/lib/offline/__tests__/acting-staff.test.ts`

```ts
import { beforeEach, describe, expect, it } from "vitest";

import { applyActingStaff, clearActingStaff, readActingStaff, writeActingStaff } from "@/lib/offline/acting-staff";

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
});

const owner = { id: "u1", name: "hamza", posRole: "owner", role: "ADMIN", storeId: "store-1", staff: null, ownerName: "hamza" } as never;
const amine = { id: "s1", name: "Amine", role: "cashier" as const };

describe("acting staff", () => {
  it("remembers the offline switch for one store only", () => {
    writeActingStaff("store-1", amine);
    expect(readActingStaff("store-1")).toEqual(amine);
    expect(readActingStaff("store-2")).toBeNull();
    clearActingStaff();
    expect(readActingStaff("store-1")).toBeNull();
  });
  it("makes the session look like that staff member", () => {
    const u = applyActingStaff(owner, amine)!;
    expect(u).toMatchObject({ name: "Amine", posRole: "cashier", role: "CASHIER", staff: amine, ownerName: "hamza", storeId: "store-1" });
    expect(applyActingStaff(owner, { ...amine, role: "manager" })!.role).toBe("ADMIN");
    expect(applyActingStaff(owner, { ...amine, role: "repair" })!.role).toBe("PHONE_REPAIR");
  });
  it("changes nothing without a switch, or when the session already is that staff member", () => {
    expect(applyActingStaff(owner, null)).toBe(owner);
    const asAmine = { ...(owner as object), staff: amine, posRole: "cashier" } as never;
    expect(applyActingStaff(asAmine, amine)).toBe(asAmine);
    expect(applyActingStaff(null, amine)).toBeNull();
  });
});
```

- [ ] **Step 2: Run, expect failure; implement** — `src/lib/offline/acting-staff.ts`

```ts
import type { AuthUser, LegacyRole, StaffRole } from "@/lib/blink/types/core";

/**
 * The staff member who unlocked this till WITHOUT internet. The server session still says whoever was
 * unlocked before the connection dropped; this is applied on top until the till re-authenticates online.
 * It only ever names staff: the owner cannot be reached offline (their PIN is not on this PC).
 */
export interface ActingStaff {
  id: string;
  name: string;
  role: StaffRole;
}

const KEY = "blink-pos:acting-staff";
const LEGACY: Record<StaffRole, LegacyRole> = { manager: "ADMIN", cashier: "CASHIER", repair: "PHONE_REPAIR" };

export function readActingStaff(storeId: string | null | undefined): ActingStaff | null {
  try {
    if (!storeId || typeof localStorage === "undefined") return null;
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as { storeId?: string; staff?: ActingStaff } | null;
    return raw && raw.storeId === storeId && raw.staff?.id ? raw.staff : null;
  } catch {
    return null;
  }
}

export function writeActingStaff(storeId: string, staff: ActingStaff): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ storeId, staff }));
  } catch {
    // Storage blocked: the offline switch cannot be remembered; the caller stays on the PIN screen.
  }
}

export function clearActingStaff(): void {
  try {
    if (typeof localStorage !== "undefined") localStorage.removeItem(KEY);
  } catch {
    // nothing to clear
  }
}

/** The session as the screens should see it. Returns the same object when nothing changes. */
export function applyActingStaff(user: AuthUser | null, acting: ActingStaff | null): AuthUser | null {
  if (!user || !acting || user.staff?.id === acting.id) return user;
  return { ...user, name: acting.name, posRole: acting.role, role: LEGACY[acting.role], staff: acting };
}
```

- [ ] **Step 3: Run, expect pass; commit**

```bash
npx vitest run src/lib/offline && npm run typecheck
git add -A && git commit -m "feat(offline): local acting staff"
```

---

## Task 4: `useAuth()` reflects the acting staff (POS)

**Files:**
- Modify: `src/context/auth-context.tsx`

- [ ] **Step 1: Apply it** — in `AuthProvider`, after `const user = state.user;`:

```tsx
  // An offline staff switch (lock screen, no internet) on top of the cached server session.
  // Read after mount: localStorage does not exist during the server render.
  const [acting, setActing] = useState<ActingStaff | null>(null);
  useEffect(() => {
    const read = () => setActing(readActingStaff(user?.storeId));
    read();
    window.addEventListener("blink-pos:acting-staff", read);
    return () => window.removeEventListener("blink-pos:acting-staff", read);
  }, [user?.storeId]);
  const effectiveUser = useMemo(() => applyActingStaff(user, acting), [user, acting]);
```
Provide `effectiveUser` as `user` in the context value. Imports: `useEffect, useMemo` from React; `applyActingStaff, readActingStaff, clearActingStaff, type ActingStaff` from `@/lib/offline/acting-staff`. In `logout`, call `clearActingStaff()` next to `setLocallyLocked(false)`.

In `src/lib/offline/acting-staff.ts`, make `writeActingStaff` and `clearActingStaff` end with

```ts
    if (typeof window !== "undefined") window.dispatchEvent(new Event("blink-pos:acting-staff"));
```
(inside the `try`, after the storage call) so the provider updates without a reload.

- [ ] **Step 2: Verify and commit**

```bash
npx vitest run src/lib/offline && npm run typecheck && npm run lint && npm test
git add -A && git commit -m "feat(offline): useAuth reflects an offline staff switch"
```
From here, `recordSale` (which takes `cashier: { id: user.staff?.id, name: user.name }`) and the cancel permission in the till's sales sheet follow the acting staff with no further change.

---

## Task 5: The lock screen works offline (POS)

**Files:**
- Modify: `src/app/lock/page.tsx`, `src/app/lock/lock-screen.tsx`, `src/app/sw.ts`, locales

- [ ] **Step 1: Thin page** — `src/app/lock/page.tsx`

```tsx
import { redirect } from "next/navigation";

import { LockScreen } from "@/app/lock/lock-screen";
import { getPosSession } from "@/lib/blink/session";

/**
 * Thin page: who can unlock comes from this PC's copy of the staff list (and the cached session),
 * so the PIN screen also opens with no internet.
 */
export default async function LockPage() {
  if (!(await getPosSession())) redirect("/login");
  return <LockScreen />;
}
```
(`getPosSession` is what `getLockOptions` already uses; import it from where that file imports it.)

- [ ] **Step 2: Lock screen data** — `src/app/lock/lock-screen.tsx`. Replace the `options` prop with local data. At the top of the component:

```tsx
export function LockScreen() {
  const { user } = useAuth();
  const { db, state: syncState } = useSync();
  const online = syncState.connectivity === "online";
  const staffRows = useLiveQuery(async () => (db ? db.staff.toArray() : []), [db]) ?? [];
  const shop = useLiveQuery(async () => (db && user ? db.settings.get(user.storeId) : undefined), [db, user?.storeId]);
  const options: LockOptions = {
    ownerName: user?.ownerName ?? null,
    storeName: shop?.name ?? user?.store.name ?? "",
    storeLogo: shop?.logo ?? user?.store.logo ?? null,
    current: user?.staff ?? null,
    staff: staffRows.filter((s) => s.is_active).map((s) => ({ id: s.id, name: s.name, role: s.role })).sort((a, b) => a.name.localeCompare(b.name)),
  };
```
Imports: `useAuth` from `@/context/auth-context`, `useSync` from `@/context/sync-context`, `useLiveQuery` from `dexie-react-hooks`. Keep `type LockOptions` imported from `@/lib/blink/auth-actions`. `getLockOptions` in `auth-actions.ts` is now unused: delete it if `grep -rn getLockOptions src` finds no other caller.

- [ ] **Step 3: Offline unlock** — in the same file, add the local check and route `submit` through it. Imports:

```tsx
import { clearActingStaff, writeActingStaff } from "@/lib/offline/acting-staff";
import { getMeta, setMeta } from "@/lib/offline/db";
import { setLocallyLocked } from "@/lib/offline/local-lock";
import { afterWrongPin, lockedForSeconds, verifyPinOffline, PIN_TRIES, type PinTries } from "@/lib/offline/pin";
```
Replace the body of `submit` with:

```tsx
  const submit = () => {
    if (!target || pin.length < MIN_PIN || pending) return;
    startTransition(async () => {
      if (!online) {
        await unlockOffline();
        return;
      }
      const res =
        target.kind === "owner"
          ? await lockToOwner(pin)
          : await unlockStaff(target.id, pin);
      if (!res.ok) {
        setPin("");
        if (res.status === 401) {
          // session_ended: nothing to unlock any more.
          router.replace("/login");
          return;
        }
        // The server could not be reached after all: fall back to the local check for staff.
        if (res.code === "network" && target.kind === "staff") {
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
      router.replace("/pos");
      router.refresh();
    });
  };

  /** No internet: check the staff PIN against this PC's copy. The owner cannot unlock offline. */
  const unlockOffline = async () => {
    if (!db || !user || !target || target.kind !== "staff") {
      setPin("");
      setError("owner_needs_internet");
      return;
    }
    const tries = (await getMeta<Record<string, PinTries>>(db, "pinTries")) ?? {};
    const wait = lockedForSeconds(tries[target.id]);
    if (wait > 0) {
      setPin("");
      setErrorVars({ minutes: Math.max(1, Math.ceil(wait / 60)) });
      setError("pin_locked");
      return;
    }
    const row = await db.staff.get(target.id);
    if (!row?.is_active || !row.pin_verifier) {
      setPin("");
      setError("staff_needs_internet");
      return;
    }
    if (!(await verifyPinOffline(pin, row.pin_verifier))) {
      const next = afterWrongPin(tries[target.id] ?? { count: 0, until: null });
      await setMeta(db, "pinTries", { ...tries, [target.id]: next });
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
    await setMeta(db, "pinTries", { ...tries, [target.id]: { count: 0, until: null } });
    writeActingStaff(user.storeId, { id: row.id, name: row.name, role: row.role });
    setLocallyLocked(false);
    // Hard navigation: offline, the till shell is served from the cache by the service worker.
    window.location.assign("/pos");
  };
```
`res.code === "network"`: check what `fail(e)` in `auth-actions.ts` returns for `BlinkApiError` with status 0 (its `code` is `"network"` in `blinkFetch`); use the code it actually passes through.

In the JSX: hide the "Back to owner" choice when `!online` (find where `{ kind: "owner" }` is offered) and show the hint `t("lock.offline_hint")` above the staff list when `!online`. Where the error key is turned into text, add the two new keys `lock.error.owner_needs_internet` and `lock.error.staff_needs_internet` (follow how `invalid_pin` is mapped there).

- [ ] **Step 4: Cache the lock page shell** — `src/app/sw.ts`: `const THIN_PAGES = new Set(["/pos", "/lock"]);`

- [ ] **Step 5: Texts** — in the locale file that holds the `lock.*` keys, add (en / fr / ar):

```json
    "lock.offline_hint": "No internet: staff can unlock with their PIN. Going back to the owner needs internet.",
    "lock.error.owner_needs_internet": "The owner's PIN can only be checked with internet.",
    "lock.error.staff_needs_internet": "This staff member's PIN is not on this PC yet. Connect to the internet once.",
    "lock.offline_owner_warning": "There is no internet. If you lock the till now, only a staff member can unlock it until the connection is back. Lock anyway?"
```
```json
    "lock.offline_hint": "Pas d'internet : le personnel peut déverrouiller avec son code PIN. Revenir au propriétaire nécessite internet.",
    "lock.error.owner_needs_internet": "Le code PIN du propriétaire ne peut être vérifié qu'avec internet.",
    "lock.error.staff_needs_internet": "Le code PIN de cet employé n'est pas encore sur ce PC. Connectez-vous une fois à internet.",
    "lock.offline_owner_warning": "Il n'y a pas d'internet. Si vous verrouillez la caisse maintenant, seul un employé pourra la déverrouiller jusqu'au retour de la connexion. Verrouiller quand même ?"
```
```json
    "lock.offline_hint": "لا يوجد انترنيت: يمكن للموظفين فتح الصندوق برمزهم السري. العودة إلى المالك تحتاج إلى الانترنيت.",
    "lock.error.owner_needs_internet": "لا يمكن التحقق من رمز المالك إلا مع الانترنيت.",
    "lock.error.staff_needs_internet": "رمز هذا الموظف غير موجود على هذا الحاسوب بعد. اتصل بالانترنيت مرة واحدة.",
    "lock.offline_owner_warning": "لا يوجد انترنيت. إذا أقفلت الصندوق الآن، فلن يستطيع فتحه إلا موظف حتى يعود الاتصال. هل تريد الإقفال؟"
```

- [ ] **Step 6: Verify and commit**

```bash
npm run typecheck && npm run lint && npm test && npm run build
git add -A && git commit -m "feat(lock): thin lock screen; staff unlock with no internet"
```

---

## Task 6: The lock button works offline (POS)

**Files:**
- Create: `src/hooks/use-lock-till.ts`
- Modify: `src/components/shell/user-menu.tsx`, `src/components/shell/sidebar-footer.tsx`, `src/components/search/search-palette.tsx`

- [ ] **Step 1: The hook** — `src/hooks/use-lock-till.ts`

```ts
"use client";

import { useCallback, useTransition } from "react";
import { useTranslation } from "react-i18next";

import { useAuth } from "@/context/auth-context";
import { useSync } from "@/context/sync-context";
import { lockTill as lockTillOnServer } from "@/lib/blink/auth-actions";
import { setLocallyLocked } from "@/lib/offline/local-lock";

/**
 * "Lock till". Online: the server locks the session (as before). Offline: this PC goes to the PIN
 * screen by itself; staff can unlock with their PIN, the owner only once the internet is back.
 */
export function useLockTill(): { lock: () => void; pending: boolean } {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { db, state } = useSync();
  const [pending, startTransition] = useTransition();

  const lock = useCallback(() => {
    if (state.connectivity === "online") {
      setLocallyLocked(true);
      startTransition(() => lockTillOnServer());
      return;
    }
    void (async () => {
      const staff = db ? await db.staff.filter((s) => s.is_active && !!s.pin_verifier).count() : 0;
      // Nobody could unlock it: say so before locking the shop out of its own till.
      if (staff === 0 || !user?.staff) {
        if (!window.confirm(t("lock.offline_owner_warning"))) return;
      }
      setLocallyLocked(true);
      window.location.assign("/lock");
    })();
  }, [state.connectivity, db, user?.staff, t]);

  return { lock, pending };
}
```
`window.confirm` is a deliberate, blocking browser dialog here: the question must not be missable, and it works with no network. If the repo has an `AlertDialog`-based confirm helper already used for destructive actions, use that instead.

- [ ] **Step 2: Use it** — in the three components, replace the `lockTill` import and each `onClick={() => startTransition(() => lockTill())}` with `const { lock, pending: locking } = useLockTill();` and `onClick={lock}`; keep each component's own `pending` for its other actions (`disabled={pending || locking}`). In `search-palette.tsx` the lock command's handler calls `lock()`.

- [ ] **Step 3: Verify and commit**

```bash
npm run typecheck && npm run lint && npm test && npm run build
git add -A && git commit -m "feat(lock): lock the till with no internet"
```

---

## Task 7: Back online after an offline switch (POS, test first)

**Files:**
- Create: `src/lib/offline/reconcile.ts`, `src/lib/offline/__tests__/reconcile.test.ts`
- Modify: `src/context/sync-context.tsx`, `src/context/auth-context.tsx`

- [ ] **Step 1: Failing tests** — `src/lib/offline/__tests__/reconcile.test.ts`

```ts
import { describe, expect, it } from "vitest";

import { mustReauthenticate } from "@/lib/offline/reconcile";

const amine = { id: "s1", name: "Amine", role: "cashier" as const };

describe("mustReauthenticate", () => {
  it("asks for the PIN again when the till is online and someone else unlocked it offline", () => {
    expect(mustReauthenticate({ connectivity: "online", sessionStaffId: null, acting: amine })).toBe(true);
    expect(mustReauthenticate({ connectivity: "online", sessionStaffId: "s2", acting: amine })).toBe(true);
  });
  it("does nothing while offline, without a switch, or when the session already is that person", () => {
    expect(mustReauthenticate({ connectivity: "offline", sessionStaffId: null, acting: amine })).toBe(false);
    expect(mustReauthenticate({ connectivity: "unknown", sessionStaffId: null, acting: amine })).toBe(false);
    expect(mustReauthenticate({ connectivity: "online", sessionStaffId: null, acting: null })).toBe(false);
    expect(mustReauthenticate({ connectivity: "online", sessionStaffId: "s1", acting: amine })).toBe(false);
  });
});
```

- [ ] **Step 2: Implement** — `src/lib/offline/reconcile.ts`

```ts
import type { ActingStaff } from "@/lib/offline/acting-staff";

/**
 * After an offline staff switch the server session still belongs to whoever was unlocked before.
 * Once the server is reachable, the till must show the PIN screen so the server mints the right session
 * (online requests would otherwise run with the previous person's rights).
 */
export function mustReauthenticate(input: { connectivity: "unknown" | "online" | "offline"; sessionStaffId: string | null; acting: ActingStaff | null }): boolean {
  return input.connectivity === "online" && !!input.acting && input.acting.id !== input.sessionStaffId;
}
```

- [ ] **Step 3: Wire it** — the provider needs the **server** session's staff, not the effective one. In `src/context/auth-context.tsx`, add `sessionStaffId: string | null` to the context value (`user?.staff?.id ?? null` computed from the un-overridden `user`). In `src/context/sync-context.tsx`, inside `SyncProvider`:

```tsx
  const { sessionStaffId } = useAuth();
  // Back online after someone unlocked the till offline: one PIN, so the server session matches.
  useEffect(() => {
    if (!storeId) return;
    if (!mustReauthenticate({ connectivity: state.connectivity, sessionStaffId, acting: readActingStaff(storeId) })) return;
    setLocallyLocked(true);
    if (window.location.pathname !== "/lock") window.location.assign("/lock");
  }, [state.connectivity, sessionStaffId, storeId]);
```
Imports: `mustReauthenticate`, `readActingStaff`, `setLocallyLocked`. The lock screen's online success path (Task 5) clears the acting staff and the flag. If the acting staff member unlocks online with their own PIN, the session becomes theirs and nothing changes for them; if the owner unlocks instead, the stand-in is cleared.

While the till waits on the PIN screen, the queue keeps syncing (Stage 0: sync is allowed on a locked till, and operations carry their own staff).

- [ ] **Step 4: Verify and commit**

```bash
npx vitest run src/lib/offline && npm run typecheck && npm run lint && npm test && npm run build
git add -A && git commit -m "feat(offline): re-check the PIN online after an offline staff switch"
```

---

## Task 8: Review, then end-to-end check

- [ ] **Step 1: One review pass** over both branches since the 1B head. Questions: is `users.pin_hash` or any owner secret ever sent to the till? Can a deactivated staff member unlock offline after the next sync (verifier is null)? Before it (yes, until the till syncs: state it)? Can the local attempt limit be bypassed at the lock screen (reload, second tab)? Can the acting staff of store A apply after switching to store B? Does a `repair` staff member acting offline get refused by the server when selling (yes, `sale.create` rejects it: is that visible to the till as "Refused")?

- [ ] **Step 2: Checklist** (production build; "offline" = both local servers stopped; a store with two staff accounts, e.g. a cashier and a manager)

| # | Do | See |
|---|---|---|
| 1 | Online: sync, then lock and unlock as the cashier | As today (server check). |
| 2 | Offline: press "Lock till" as the cashier | PIN screen from the cache, staff list, the offline hint, no "Back to owner". |
| 3 | Offline: wrong PIN for the manager 5 times | "4 tries left" … then locked for 5 minutes; the cashier can still unlock. |
| 4 | Offline: unlock as the manager with the right PIN | Till opens; header shows the manager. |
| 5 | Offline: sell | Receipt shows the manager as cashier. |
| 6 | Online again | Till goes to the PIN screen once. Enter the manager's PIN: back to the till, pill "Synced". |
| 7 | `select s.receipt_no, st.name from pos_sales s left join pos_staff st on st.id = s.staff_id order by s.created_at desc limit 1` (user runs it) | The manager's name. |
| 8 | As the owner with no staff unlocked, offline, press "Lock till" | The warning; cancel keeps the till open. |
| 9 | Deactivate the cashier in another browser, let the till sync, go offline, try the cashier's PIN | "This staff member's PIN is not on this PC yet…" (they are no longer listed, or cannot unlock). |
| 10 | Sign out online | `localStorage` has no `blink-pos:acting-staff` and no `blink-pos:locked`. |

- [ ] **Step 3: Spec and wiki** — in the spec §6 "Staff PIN", replace "The owner's PIN works the same way" with decision 1 of this plan, and record the three decisions in `entities/blink-pos.md` and `log.md`.

---

## Self-review (done while writing)

- **Spec coverage:** offline unlock with a local verifier, 5 tries then a 5-minute wait, each operation carries the unlocked `staff_id` (1A), "a staff PIN changed online stops working offline at the next sync" → Tasks 1–5. The owner's PIN is deliberately **not** covered (decision 1), which changes one sentence of the spec.
- **Names checked:** `pin_verifier` (server row, `LocalStaff`, lock screen); `PinTries { count, until }` and meta key `pinTries`; `ActingStaff { id, name, role }`, storage key `blink-pos:acting-staff`, event of the same name; `applyActingStaff(user, acting)`; `mustReauthenticate({ connectivity, sessionStaffId, acting })`; `useLockTill()` → `{ lock, pending }`; `THIN_PAGES` from 1A Task 12.
- **Known limits, stated:** a deactivated staff member can still unlock offline until the till's next sync; an owner-only shop cannot unlock offline; the local attempt limit is a courtesy against guessing at the screen, not protection against someone reading the PC's storage.
