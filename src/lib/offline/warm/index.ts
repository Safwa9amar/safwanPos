import { repairsWarmers } from "@/lib/offline/warm/repairs";
import { reportsWarmers } from "@/lib/offline/warm/reports";
import { servicesWarmers } from "@/lib/offline/warm/services";
import { settingsWarmers } from "@/lib/offline/warm/settings";
import { storesWarmers } from "@/lib/offline/warm/stores";
import type { SnapshotWarmer, WarmerList } from "@/lib/offline/warm/types";

/**
 * Every area registers its warmers in ITS file under `warm/` and appears here once. Order = what is saved first (the pages a till
 * opens most come first); the runner takes them two at a time.
 */
export const AREA_WARMERS: readonly WarmerList[] = [reportsWarmers, settingsWarmers, storesWarmers, servicesWarmers, repairsWarmers];

export const allWarmers = (now: Date = new Date()): SnapshotWarmer[] => AREA_WARMERS.flatMap((list) => list(now));
