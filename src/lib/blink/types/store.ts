/** Wire shapes of the blink-server merchant store, required-actions and notification endpoints. */

export type ApiShift = { open: string; close: string };
export type ApiDayHours = { enabled: boolean; shifts: ApiShift[] };
/** Keyed by sun | mon | tue | wed | thu | fri | sat. */
export type ApiWeekHours = Record<string, ApiDayHours>;

export type DocStatus = "missing" | "pending" | "verified" | "rejected";
export interface ApiDocState {
  status: DocStatus;
  reason: string | null;
}
export type DocKey = "commercial_register_front" | "commercial_register_back" | "nif" | "nis";
export type ApiDocumentsStatus = Record<DocKey, ApiDocState> & { all_verified: boolean };

export type StoreStatus = "active" | "inactive" | "under_review";

/** `GET /merchant/stores/{id}` (only the fields the POS reads). */
export interface ApiMerchantStore {
  id: string;
  name: string;
  description: string | null;
  phone: string | null;
  whatsapp: string | null;
  email: string | null;
  logo: string | null;
  image: string | null;
  location: string | null;
  city: string | null;
  wilaya: string | null;
  status: StoreStatus;
  review_note: string | null;
  is_open: boolean;
  manual_override: boolean;
  hours: ApiWeekHours | null;
  delivery_fee: number | string | null;
  min_order: number | string | null;
  delivery_time: string | null;
  documents: Record<string, unknown> | null;
  documents_status: ApiDocumentsStatus;
  updated_at: string;
}

export type RequiredActionKind =
  | "store_under_review"
  | "store_rejected"
  | "store_documents_missing"
  | "store_documents_rejected"
  | "store_documents_pending"
  | "hours_not_set"
  | "no_products"
  | "products_rejected"
  | "price_suggestions_rejected"
  | "packs_rejected"
  | "pin_not_set"
  | "dues_outstanding";
export type RequiredActionSeverity = "blocking" | "warning" | "info";
export type RequiredActionStatus = "todo" | "in_review" | "rejected";

export interface ApiRequiredAction {
  id: string;
  kind: RequiredActionKind;
  severity: RequiredActionSeverity;
  status: RequiredActionStatus;
  store_id?: string;
  params?: {
    store_name?: string;
    missing?: string[];
    documents?: ({ key: string; reason: string | null } | string)[];
    count?: number;
    note?: string | null;
    amount?: number;
  };
}
export interface ApiRequiredActions {
  actions: ApiRequiredAction[];
  total: number;
  blocking: number;
}

export interface ApiNotificationCopy {
  title: string;
  description: string;
}
export interface ApiNotification {
  id: string;
  type: string;
  title: string;
  description: string;
  payload: Record<string, unknown> | null;
  href: string | null;
  content_eng: ApiNotificationCopy | null;
  content_fr: ApiNotificationCopy | null;
  content_ar: ApiNotificationCopy | null;
  created_at: string;
  is_unread: boolean;
  archived_at: string | null;
}
export interface ApiNotificationList {
  notifications: ApiNotification[];
  unread_count: number;
  pagination: { page: number; limit: number; total: number };
}
