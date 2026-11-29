/** Wire types for the store's own riders (`/merchant/stores/{id}/drivers`, `/merchant/drivers/{id}`, `/merchant/riders/lookup`). */

export type DriverKind = "blink" | "external";
export type DriverStatus = "invited" | "active" | "inactive" | "declined";

export interface ApiStoreDriver {
  id: string;
  store_id: string;
  kind: DriverKind;
  rider_user_id: string | null;
  full_name: string;
  phone: string | null;
  vehicle_type: string | null;
  plate_number: string | null;
  notes: string | null;
  status: DriverStatus;
  avatar: string | null;
  deliveries: number;
  on_delivery: boolean;
  created_at: string;
}

export interface ApiRiderLookup {
  id: string;
  name: string;
  phone: string | null;
  avatar: string | null;
  vehicle_type: string | null;
  deliveries: number;
}

/** Body of `POST /merchant/stores/{id}/drivers`. */
export type CreateDriverBody =
  | { kind: "blink"; rider_id: string }
  | {
      kind: "external";
      full_name: string;
      phone: string;
      vehicle_type?: string;
      plate_number?: string;
      notes?: string;
    };

/** Body of `PATCH /merchant/drivers/{id}`. */
export interface UpdateDriverBody {
  full_name?: string;
  phone?: string;
  vehicle_type?: string | null;
  plate_number?: string | null;
  notes?: string | null;
  status?: "active" | "inactive";
}
