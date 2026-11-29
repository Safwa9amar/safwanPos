/** Wire types for a private store's customers (`/merchant/stores/{id}/customers`, `/merchant/store-customers/{id}`, invite link). */

export type StoreVisibility = "public" | "private";
export type StoreCustomerStatus = "member" | "pending" | "declined" | "blocked";
export type StoreCustomerAction = "approve" | "decline" | "block" | "unblock";

export interface ApiStoreCustomer {
  id: string;
  user_id: string | null;
  name: string | null;
  avatar: string | null;
  phone_masked: string;
  status: StoreCustomerStatus;
  source: "phone" | "request" | "link";
  orders_count: number;
  /** false = added by phone, no Blink account yet. */
  on_blink: boolean;
  created_at: string;
  updated_at: string;
}

export interface ApiStoreCustomerList {
  requests: ApiStoreCustomer[];
  customers: ApiStoreCustomer[];
  counts: { members: number; requests: number; blocked: number };
  pagination: { page: number; limit: number; total: number };
}

export interface ApiInviteLink {
  code: string;
  url: string;
}
