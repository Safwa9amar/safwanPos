/** Local tables that hold buy prices and margins. Pulled only for the owner / a manager (plan decision 1). */
export const COST_TABLES = ["product_costs", "stock_batches", "stock_movements"] as const;
export type CostTable = (typeof COST_TABLES)[number];
/** Meta key of the cost tables' own pull cursor. */
export const COSTS_CURSOR_KEY = "costsCursor";
/** The first `after` of a keyset page: every uuid is greater. */
export const ZERO_ID = "00000000-0000-0000-0000-000000000000";

/** Only the owner and managers hold costs on this PC. */
export const canHoldCosts = (posRole: string | null | undefined) => posRole === "owner" || posRole === "manager";
