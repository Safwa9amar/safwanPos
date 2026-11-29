import type { StoreCustomerAction, StoreCustomerStatus } from "@/lib/blink/types/private-customers";

/** Which actions a row offers, by its status (mirrors blink-server `nextStatusForAction` + delete). */
export type RowAction = StoreCustomerAction | "remove";

export function rowActions(status: StoreCustomerStatus): RowAction[] {
  switch (status) {
    case "pending":
      return ["approve", "decline"];
    case "blocked":
      return ["unblock", "remove"];
    case "member":
      return ["remove", "block"];
    default:
      return [];
  }
}

/** Server error code -> the copy key under `private_customers.` (stale / invalid_state both mean "the list moved"). */
export function customerErrorKey(code: string | undefined): "err_own_phone" | "err_already_member" | "err_stale" | null {
  switch (code) {
    case "own_phone":
      return "err_own_phone";
    case "already_member":
      return "err_already_member";
    case "stale":
    case "invalid_state":
      return "err_stale";
    default:
      return null;
  }
}

/** True for the 409s that mean "the list moved under you: refetch". */
export const isCustomerConflict = (code: string | undefined) => code === "stale" || code === "invalid_state";
