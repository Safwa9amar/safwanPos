/**
 * The controls of the stock screens that need internet even after Stage 3A, as data. Each is wrapped in
 * `<OnlineOnly>` (plan Task A11), which shows `ONLINE_ONLY_KEY` instead of the control while offline. The
 * list is the single place that says why, so a new offline screen can check it (and a test can assert that
 * every wrapped control is here).
 */
import { coreControls } from "@/lib/offline/online-only/core";
import { repairsControls } from "@/lib/offline/online-only/repairs";
import { reportsControls } from "@/lib/offline/online-only/reports";
import { servicesControls } from "@/lib/offline/online-only/services";
import { settingsControls } from "@/lib/offline/online-only/settings";
import { storesControls } from "@/lib/offline/online-only/stores";

export const ONLINE_ONLY_KEY = "sync.needsInternet";

export type OnlineOnlyReason =
  /** The record it needs exists only on the server (a batch id, the library). */
  | "server_ids"
  /** It moves a file, or reads one from the network. */
  | "file_or_network"
  /** The server computes or hosts the answer (price review, discovery, scan). */
  | "server_service"
  /** Out of the scope of this stage; the same pattern as the offline operations can cover it later. */
  | "out_of_scope"
  /** Money moves through a payment provider (Blink Cash pay, Flexy top-up). */
  | "payment"
  /** An AI service answers. */
  | "ai"
  /** Account-level action that must be confirmed by the server now (sign-in, backup, account deletion). */
  | "account";

export interface OnlineOnlyControl {
  id: string;
  /** English name, for logs and review notes (the screen shows ONLINE_ONLY_KEY). */
  label: string;
  /** The component that wraps it in `<OnlineOnly>`. */
  component: string;
  /** The server action or service it calls. */
  calls: string;
  reason: OnlineOnlyReason;
  /** Which stage / area registered it ("3A" / "3B" = the first offline stages, otherwise the area name). */
  part: "3A" | "3B" | "reports" | "settings" | "stores" | "services" | "repairs";
}

/**
 * The list is the AGGREGATE of one file per area under `online-only/` (core, reports, settings, stores, services, repairs): an area
 * registers the controls of ITS pages in its own file, so nobody edits the same list. To add one: append an entry to your
 * area's array (`online-only/<area>.ts`) and wrap the control in `<OnlineOnly>`; the unit test checks ids are unique.
 */
export const ONLINE_ONLY_CONTROLS: readonly OnlineOnlyControl[] = [...coreControls, ...reportsControls, ...settingsControls, ...storesControls, ...servicesControls, ...repairsControls];

export const onlineOnlyControl = (id: string): OnlineOnlyControl | undefined => ONLINE_ONLY_CONTROLS.find((c) => c.id === id);
export const onlineOnlyFor = (component: string): OnlineOnlyControl[] => ONLINE_ONLY_CONTROLS.filter((c) => c.component === component);

/** Online-only controls work only once Blink was reached: before the first check ("unknown") they count as offline. */
export const canUseOnlineOnly = (connectivity: "unknown" | "online" | "offline"): boolean => connectivity === "online";

/**
 * What a screen should SHOW about the connection, as opposed to whether it may ACT:
 *  - "ready"   Blink was reached: show the control.
 *  - "pending" the first check after the page loaded has not answered yet: show a neutral "checking" state (control disabled,
 *              NO "needs internet" wording; the till may well be online).
 *  - "offline" Blink could not be reached: explain.
 * Acting stays strict: `canUseOnlineOnly` is false for "unknown", so no online-only action runs before the check answered.
 */
export type ConnectivityGate = "ready" | "pending" | "offline";
export const connectivityGate = (connectivity: "unknown" | "online" | "offline"): ConnectivityGate => (connectivity === "online" ? "ready" : connectivity === "unknown" ? "pending" : "offline");
