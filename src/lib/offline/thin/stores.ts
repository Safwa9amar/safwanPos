import type { ThinArea } from "@/lib/offline/thin/types";

/**
 * The `stores` area's offline shells: stores, store settings, orders, pricing, product discovery, invoice scan review. Owned by the stores
 * area agent. All of them are "open and read offline, act online". `/stores/new` is a static page beside `/stores/[id]`: it is in `list`,
 * which is matched before any item pattern, so it never takes the item shell.
 */
export const stores: ThinArea = {
  list: ["/stores", "/stores/new", "/store", "/store/customers", "/store/riders", "/orders", "/online", "/pricing", "/product-discovery"],
  items: [
    { test: /^\/stores\/[^/]+$/, key: "/stores/[id]" },
    { test: /^\/pricing\/[^/]+$/, key: "/pricing/[id]" },
    { test: /^\/purchases\/scan\/[^/]+$/, key: "/purchases/scan/[id]" },
  ],
  warm: ["/stores", "/stores/new", "/stores/shell", "/store", "/store/customers", "/store/riders", "/orders", "/online", "/pricing", "/pricing/shell", "/product-discovery", "/purchases/scan/shell"],
};
