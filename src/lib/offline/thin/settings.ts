import type { ThinArea } from "@/lib/offline/thin/types";

/**
 * The `settings` area's offline shells: settings, sync centre, account, notifications. Owned by the settings area agent.
 * Register a route ONLY when its page renders no shop data on the server (it reads a snapshot, or shows static text).
 */
export const settings: ThinArea = {
  list: [
    "/settings",
    "/settings/invoice",
    "/settings/backup",
    "/settings/offline",
    "/settings/till",
    "/settings/shortcuts",
    "/settings/profile",
    "/settings/sync",
    "/settings/sync/review",
    "/settings/users",
    "/account",
    "/account/data-usage",
    "/account/delete",
    "/account/privacy-policy",
    "/account/terms",
    "/notifications",
  ],
  items: [{ test: /^\/notifications\/[^/]+$/, key: "/notifications/[id]" }],
  warm: [
    "/settings",
    "/settings/invoice",
    "/settings/backup",
    "/settings/offline",
    "/settings/till",
    "/settings/shortcuts",
    "/settings/profile",
    "/settings/sync",
    "/settings/sync/review",
    "/settings/users",
    "/account",
    "/account/data-usage",
    "/account/delete",
    "/account/privacy-policy",
    "/account/terms",
    "/notifications",
    "/notifications/shell",
  ],
};
