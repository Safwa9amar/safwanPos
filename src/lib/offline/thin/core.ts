import type { ThinArea } from "@/lib/offline/thin/types";

/** The first offline pages (POS, customers, debts, money, inventory, packs, suppliers, purchases). Moved here unchanged. */
export const core: ThinArea = {
  list: ["/pos", "/lock", "/customers", "/debts", "/expenses", "/income", "/cash-sessions", "/inventory", "/inventory/categories", "/inventory/count", "/packs", "/packs/till", "/suppliers", "/suppliers/new-purchase-order", "/purchases", "/display"],
  items: [
    { test: /^\/customers\/[^/]+$/, key: "/customers/[id]" },
    { test: /^\/customers\/[^/]+\/statement$/, key: "/customers/[id]/statement" },
    { test: /^\/suppliers\/[^/]+$/, key: "/suppliers/[id]" },
  ],
  warm: ["/pos", "/customers", "/customers/shell", "/customers/shell/statement", "/debts", "/expenses", "/income", "/cash-sessions", "/inventory", "/inventory/categories", "/inventory/count", "/packs", "/packs/till", "/suppliers", "/suppliers/shell", "/suppliers/new-purchase-order", "/purchases", "/display"],
};
