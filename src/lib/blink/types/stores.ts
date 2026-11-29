/**
 * My stores / create-store view models for Blink POS.
 *
 * Wire = blink-server `GET /merchant/stores`, `GET /merchant/stores/{id}`,
 * `POST /merchant/stores` (snake_case). Pure helpers only (no React / server-only) so they are
 * unit-testable; they mirror the Blink app (`hooks/merchant-store-review.ts`,
 * `store/merchant/store-creation-store.ts`, `app/(merchant)/create-store/*`).
 */
import { z } from "zod";

import type { ApiMerchantStore, ApiWeekHours } from "@/lib/blink/types/store";
import { DAY_ORDER, storeOpenState, type WeekHours, validateHours } from "@/lib/store-hours";

// ─── Wire ───────────────────────────────────────────────────────────

/** A store row of `GET /merchant/stores` (the base fields come from {@link ApiMerchantStore}). */
export interface ApiOwnedStore extends ApiMerchantStore {
  rating: number | string | null;
  review_count: number | null;
  is_primary: boolean;
  visibility: "public" | "private";
  gallery: string[] | null;
  latitude: number | null;
  longitude: number | null;
  category_slugs: string[] | null;
  total_sales: number | string | null;
  orders_count: number | null;
  customers_count: number | null;
  requests_count: number | null;
  created_at: string;
}

// ─── Review state (Blink staff's verdict) ───────────────────────────

export type StoreReviewState =
  /** Approved and live. */
  | "live"
  /** New store waiting for Blink. */
  | "in_review"
  /** Sent back for review after a rejection; `note` is the earlier reason. */
  | "resubmitted"
  /** Rejected or taken offline by Blink, with a note: fix + resubmit. */
  | "on_hold"
  /** Inactive for another reason (no note): nothing to fix. */
  | "hidden";

export interface StoreReview {
  state: StoreReviewState;
  note: string | null;
}

/** Same reading as the app's `storeReview()` (and blink-server `store-review.ts`). */
export function storeReview(store: { status?: string | null; review_note?: string | null } | null | undefined): StoreReview {
  const note = store?.review_note?.trim() || null;
  switch (store?.status) {
    case "under_review":
      return note ? { state: "resubmitted", note } : { state: "in_review", note: null };
    case "inactive":
      return note ? { state: "on_hold", note } : { state: "hidden", note: null };
    default:
      // Approval clears the note; a stray one on a live store is ignored.
      return { state: "live", note: null };
  }
}

/** Only an ACTIVE store can hold the till (server: 403 `store_not_active`). */
export const canSwitchTo = (store: { status?: string | null }) => store.status === "active";

// ─── Card view model ────────────────────────────────────────────────

export interface StoreCardModel {
  id: string;
  name: string;
  logo: string | null;
  cover: string | null;
  address: string;
  phone: string;
  rating: number;
  reviewCount: number;
  /** Lifetime sales (delivered orders) in DZD. */
  totalSales: number;
  ordersCount: number;
  customersCount: number;
  requestsCount: number;
  review: StoreReview;
  status: string;
  isPrivate: boolean;
  isPrimary: boolean;
  canSwitch: boolean;
  /** Taking orders right now (weekly hours / manual override); null while the store is not live. */
  open: boolean | null;
  /** The merchant forced the state (manual override), the schedule is paused. */
  openForced: boolean;
}

const num = (v: unknown): number => {
  const n = typeof v === "string" ? Number(v) : typeof v === "number" ? v : 0;
  return Number.isFinite(n) ? n : 0;
};

export function toStoreCard(s: ApiOwnedStore, now: Date = new Date()): StoreCardModel {
  const live = s.status === "active";
  const state = live ? storeOpenState(s, now) : null;
  const address = [s.location, s.city, s.wilaya].map((x) => x?.trim()).filter(Boolean);
  return {
    id: s.id,
    name: s.name,
    logo: s.logo || null,
    cover: s.image || null,
    // The street line already names the city in most stores: don't repeat it.
    address: address.filter((x, i) => address.indexOf(x) === i).join(", "),
    phone: s.phone ?? s.whatsapp ?? "",
    rating: num(s.rating),
    reviewCount: s.review_count ?? 0,
    totalSales: num(s.total_sales),
    ordersCount: s.orders_count ?? 0,
    customersCount: s.customers_count ?? 0,
    requestsCount: s.requests_count ?? 0,
    review: storeReview(s),
    status: s.status,
    isPrivate: s.visibility === "private",
    isPrimary: !!s.is_primary,
    canSwitch: canSwitchTo(s),
    open: state ? state.isOpen : null,
    openForced: state ? state.forced : false,
  };
}

/** The session store first, then the primary one, then the rest by name. */
export function sortStores<T extends { id: string; isPrimary: boolean; name: string }>(rows: T[], currentId: string): T[] {
  return [...rows].sort((a, b) => {
    if (a.id === currentId) return -1;
    if (b.id === currentId) return 1;
    if (a.isPrimary !== b.isPrimary) return a.isPrimary ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

/** The four documents the server verifies, in the app's order. */
export const DOC_KEYS = ["commercial_register_front", "commercial_register_back", "nif", "nis"] as const;

// ─── Create-store wizard ────────────────────────────────────────────

/** The six wizard steps, then the review. */
export const WIZARD_STEPS = ["basic", "contact", "location", "media", "docs", "hours"] as const;
export type WizardStep = (typeof WIZARD_STEPS)[number];

export const STORE_CATEGORIES = [
  "convenience",
  "grocery",
  "supermarket",
  "restaurant",
  "bakery",
  "pharmacy",
  "electronics",
  "clothing",
  "other",
] as const;
export type StoreCategory = (typeof STORE_CATEGORIES)[number];

export const MAX_STORE_PHOTOS = 6;
export const MAX_ADDITIONAL_DOCS = 6;

/** An image held in the browser (a compressed data URL) until the store is created. */
export interface PickedImage {
  id: string;
  dataUrl: string;
}
export interface AdditionalDoc extends PickedImage {
  name: string;
}

export interface CreateStoreDraft {
  // Basic info
  name: string;
  description: string;
  category: StoreCategory | "";
  // Contact
  email: string;
  phone: string;
  whatsapp: string;
  // Location
  addressLine1: string;
  addressLine2: string;
  wilayaId: number | null;
  wilayaName: string;
  communeCode: string;
  city: string;
  latitude: number | null;
  longitude: number | null;
  // Media
  cover: string | null;
  logo: string | null;
  photos: PickedImage[];
  /** Id of the photo used as the cover when there is no cover photo. */
  mainPhotoId: string | null;
  // Documents
  registerFront: string | null;
  registerBack: string | null;
  nif: string;
  nis: string;
  additionalDocs: AdditionalDoc[];
  // Hours
  hours: WeekHours;
}

export function emptyDraft(hours: WeekHours): CreateStoreDraft {
  return {
    name: "",
    description: "",
    category: "",
    email: "",
    phone: "",
    whatsapp: "",
    addressLine1: "",
    addressLine2: "",
    wilayaId: null,
    wilayaName: "",
    communeCode: "",
    city: "",
    latitude: null,
    longitude: null,
    cover: null,
    logo: null,
    photos: [],
    mainPhotoId: null,
    registerFront: null,
    registerBack: null,
    nif: "",
    nis: "",
    additionalDocs: [],
    hours,
  };
}

/**
 * Error codes (translated by the form as `stores.wizard.errors.<code>`), keyed by field.
 * Same rules as the app: the name and the category are required, a contact email must be valid.
 * Beyond the app: length caps the server would otherwise 400 on, a valid coordinate pair and
 * well-formed opening hours.
 */
export type FieldErrors = Partial<Record<string, string>>;

const MAX = { name: 120, description: 1000, phone: 40, address: 200, doc: 40 };
const emailOk = (v: string) => v === "" || z.string().email().safeParse(v).success;

/** `""` or a number within [-limit, limit]. */
const coordOk = (limit: number) => (v: string) => {
  if (v.trim() === "") return true;
  const n = Number(v.trim().replace(",", "."));
  return Number.isFinite(n) && Math.abs(n) <= limit;
};

/** The wizard's text inputs (what react-hook-form holds), all as strings. */
export const WizardTextSchema = z
  .object({
    name: z.string().trim().min(1, "name_required").max(MAX.name, "too_long"),
    description: z.string().max(MAX.description, "too_long"),
    category: z.string().refine((c) => (STORE_CATEGORIES as readonly string[]).includes(c), "category_required"),
    email: z.string().trim().max(160, "too_long").refine(emailOk, "email_invalid"),
    phone: z.string().max(MAX.phone, "too_long"),
    whatsapp: z.string().max(MAX.phone, "too_long"),
    addressLine1: z.string().max(MAX.address, "too_long"),
    addressLine2: z.string().max(MAX.address, "too_long"),
    latitude: z.string().refine(coordOk(90), "coord_invalid"),
    longitude: z.string().refine(coordOk(180), "coord_invalid"),
    nif: z.string().max(MAX.doc, "too_long"),
    nis: z.string().max(MAX.doc, "too_long"),
  })
  // Both or neither: half a coordinate pair places the pin nowhere.
  .superRefine((v, ctx) => {
    if ((v.latitude.trim() === "") !== (v.longitude.trim() === "")) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "coords_pair", path: [v.latitude.trim() === "" ? "latitude" : "longitude"] });
    }
  });
export type WizardText = z.infer<typeof WizardTextSchema>;

/** Which text inputs each step owns (validated together when going to the next step). */
export const STEP_FIELDS: Record<WizardStep, (keyof WizardText)[]> = {
  basic: ["name", "description", "category"],
  contact: ["email", "phone", "whatsapp"],
  location: ["addressLine1", "addressLine2", "latitude", "longitude"],
  media: [],
  docs: ["nif", "nis"],
  hours: [],
};

/** `"36,7538"` / `"36.7538"` -> number; blank or not a number -> null. */
export function parseCoord(v: string): number | null {
  const t = v.trim().replace(",", ".");
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

export function textOf(draft: CreateStoreDraft): WizardText {
  return {
    name: draft.name,
    description: draft.description,
    category: draft.category,
    email: draft.email,
    phone: draft.phone,
    whatsapp: draft.whatsapp,
    addressLine1: draft.addressLine1,
    addressLine2: draft.addressLine2,
    latitude: draft.latitude === null ? "" : String(draft.latitude),
    longitude: draft.longitude === null ? "" : String(draft.longitude),
    nif: draft.nif,
    nis: draft.nis,
  };
}

/** Everything the wizard keeps outside the text form (pickers, images, hours). */
export type WizardExtra = Omit<CreateStoreDraft, keyof WizardText>;

export function toDraft(text: WizardText, extra: WizardExtra): CreateStoreDraft {
  return { ...extra, ...text, category: text.category as StoreCategory | "", latitude: parseCoord(text.latitude), longitude: parseCoord(text.longitude) };
}

export function emptyText(): WizardText {
  return { name: "", description: "", category: "", email: "", phone: "", whatsapp: "", addressLine1: "", addressLine2: "", latitude: "", longitude: "", nif: "", nis: "" };
}

/** Problems on one step (empty = can go on). Media has none; hours use the shared hours rules. */
export function stepErrors(draft: CreateStoreDraft, step: WizardStep): FieldErrors {
  if (step === "hours") {
    const first = validateHours(draft.hours)[0];
    return first ? { hours: first.code, hoursDay: first.day } : {};
  }
  const fields = new Set<string>(STEP_FIELDS[step]);
  const res = WizardTextSchema.safeParse(textOf(draft));
  if (res.success) return {};
  const out: FieldErrors = {};
  for (const issue of res.error.issues) {
    const key = String(issue.path[0] ?? "form");
    if (fields.has(key)) out[key] ??= issue.message;
  }
  return out;
}

/** First step with a problem (the review sends the merchant back to it), or null. */
export function firstInvalidStep(draft: CreateStoreDraft): WizardStep | null {
  return WIZARD_STEPS.find((s) => Object.keys(stepErrors(draft, s)).length > 0) ?? null;
}

/** Files to upload, in a fixed order so the progress counter and the URLs line up. */
export interface UploadPlan {
  /** `kind` of `POST /merchant/uploads`. */
  kind: "image" | "document";
  dataUrl: string;
}
export type UploadSlot = "cover" | "logo" | "front" | "back" | { doc: number } | { photo: number };

/** The cover (else the main photo) becomes the store image; the other photos go to the gallery. */
export function planUploads(draft: CreateStoreDraft): { slot: UploadSlot; file: UploadPlan }[] {
  const main = draft.photos.find((p) => p.id === draft.mainPhotoId) ?? draft.photos[0];
  const cover = draft.cover ?? main?.dataUrl ?? null;
  const out: { slot: UploadSlot; file: UploadPlan }[] = [];
  if (cover) out.push({ slot: "cover", file: { kind: "image", dataUrl: cover } });
  if (draft.logo) out.push({ slot: "logo", file: { kind: "image", dataUrl: draft.logo } });
  if (draft.registerFront) out.push({ slot: "front", file: { kind: "document", dataUrl: draft.registerFront } });
  if (draft.registerBack) out.push({ slot: "back", file: { kind: "document", dataUrl: draft.registerBack } });
  draft.additionalDocs.forEach((d, i) => out.push({ slot: { doc: i }, file: { kind: "document", dataUrl: d.dataUrl } }));
  draft.photos.forEach((p, i) => {
    if (p.dataUrl !== cover) out.push({ slot: { photo: i }, file: { kind: "image", dataUrl: p.dataUrl } });
  });
  return out;
}

export interface CreateStoreBody {
  name: string;
  description: string | null;
  phone: string | null;
  whatsapp: string | null;
  email: string | null;
  image?: string;
  logo: string | null;
  gallery: string[];
  location: string | null;
  city: string | null;
  wilaya: string | null;
  latitude: number | null;
  longitude: number | null;
  category_slugs: string[];
  hours: ApiWeekHours;
  documents: {
    commercial_register_front_url: string | null;
    commercial_register_back_url: string | null;
    nif: string;
    nis: string;
    additional_docs: { id: string; name: string; url: string }[];
  };
}

const orNull = (v: string) => v.trim() || null;

/** The `POST /merchant/stores` body, exactly as the app builds it. `urls` = uploaded URL per slot. */
export function buildCreateBody(
  draft: CreateStoreDraft,
  urls: { cover?: string; logo?: string; front?: string; back?: string; docs: string[]; photos: string[] },
  hours: ApiWeekHours
): CreateStoreBody {
  const address = [draft.addressLine1, draft.addressLine2].map((x) => x.trim()).filter(Boolean).join(", ");
  return {
    name: draft.name.trim(),
    description: orNull(draft.description),
    phone: orNull(draft.phone),
    whatsapp: orNull(draft.whatsapp),
    email: orNull(draft.email),
    ...(urls.cover ? { image: urls.cover } : {}),
    logo: urls.logo ?? null,
    gallery: urls.photos,
    location: address || null,
    city: orNull(draft.city),
    wilaya: orNull(draft.wilayaName),
    latitude: draft.latitude,
    longitude: draft.longitude,
    category_slugs: draft.category ? [draft.category] : [],
    hours,
    documents: {
      commercial_register_front_url: urls.front ?? null,
      commercial_register_back_url: urls.back ?? null,
      nif: draft.nif.trim(),
      nis: draft.nis.trim(),
      additional_docs: draft.additionalDocs.flatMap((d, i) => (urls.docs[i] ? [{ id: d.id, name: d.name, url: urls.docs[i] }] : [])),
    },
  };
}

/** Server-side validation of the create body (the action re-checks what the browser sent). */
/** Uploaded files come back as public https URLs; nothing else is stored on the store row. */
const httpUrl = z.string().url().refine((u) => /^https?:\/\//i.test(u));

export const CreateStoreSchema = z.object({
  name: z.string().trim().min(1).max(MAX.name),
  description: z.string().max(MAX.description).nullable(),
  phone: z.string().max(MAX.phone).nullable(),
  whatsapp: z.string().max(MAX.phone).nullable(),
  email: z.string().email().max(160).nullable(),
  image: httpUrl.optional(),
  logo: httpUrl.nullable(),
  gallery: z.array(httpUrl).max(MAX_STORE_PHOTOS),
  location: z.string().max(400).nullable(),
  city: z.string().max(120).nullable(),
  wilaya: z.string().max(120).nullable(),
  latitude: z.number().min(-90).max(90).nullable(),
  longitude: z.number().min(-180).max(180).nullable(),
  category_slugs: z.array(z.string().max(40)).max(5),
  hours: z.record(
    z.string(),
    z.object({
      enabled: z.boolean(),
      shifts: z.array(z.object({ open: z.string().regex(/^\d{2}:\d{2}$/), close: z.string().regex(/^\d{2}:\d{2}$/) })),
    })
  ),
  documents: z.object({
    commercial_register_front_url: httpUrl.nullable(),
    commercial_register_back_url: httpUrl.nullable(),
    nif: z.string().max(MAX.doc),
    nis: z.string().max(MAX.doc),
    additional_docs: z.array(z.object({ id: z.string().max(80), name: z.string().max(120), url: httpUrl })).max(MAX_ADDITIONAL_DOCS),
  }),
});

/** Day keys in display order (re-exported for the wizard). */
export { DAY_ORDER };
