import type { ThinArea } from "@/lib/offline/thin/types";

/** The `settings` area's offline shells (settings, notifications). Owned by the settings area agent. */
export const settings: ThinArea = {
  list: ["/settings/invoice", "/notifications"],
  items: [{ test: /^\/notifications\/[^/]+$/, key: "/notifications/[id]" }],
  warm: ["/settings/invoice", "/notifications", "/notifications/shell"],
};
