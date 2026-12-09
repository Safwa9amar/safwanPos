import type { ThinArea } from "@/lib/offline/thin/types";

/**
 * The `reports` area's offline shells: the launchpad, the dashboards, statistics, the sales history, the AI reports, the strategy and zakat.
 * Every page is thin (no shop data in its HTML) and reads its data from saved copies (`reports.*` snapshots). Owned by the reports area agent.
 */
const PAGES = ["/home", "/dashboard", "/stats", "/reports", "/reports/ai-history", "/reports/history", "/invoices", "/strategy", "/zakat"];

export const reports: ThinArea = {
  list: [...PAGES],
  items: [],
  warm: [...PAGES],
};
