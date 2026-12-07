"use client";

import { Check, Crosshair, ExternalLink, Plus, Star } from "lucide-react";
import { useEffect, useState } from "react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import { type AlgeriaData, loadAlgeria } from "@/lib/blink/algeria";
import {
  type AdditionalDoc,
  MAX_ADDITIONAL_DOCS,
  MAX_STORE_PHOTOS,
  STORE_CATEGORIES,
  type WizardExtra,
} from "@/lib/blink/types/stores";
import { type HoursError } from "@/lib/store-hours";
import { cn } from "@/lib/utils";
import { HoursEditor } from "./hours-editor";
import { ImageTile, useImagePicker } from "./image-picker";
import { Field, type WizardForm } from "./wizard-fields";

type Tx = (k: string, o?: Record<string, unknown>) => string;

interface ExtraProps {
  extra: WizardExtra;
  patch: (p: Partial<WizardExtra>) => void;
}

const uid = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <div>
        <h3 className="text-sm font-bold">{title}</h3>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

// ─── 1. Basic info ──────────────────────────────────────────────────

export function BasicStep({ form }: { form: WizardForm }) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  const category = form.watch("category");
  const code = form.formState.errors.category?.message;
  return (
    <div className="space-y-5">
      <Section title={tx("stores.wizard.basic.section")}>
        <Field form={form} name="name" label={tx("stores.wizard.basic.name")} placeholder={tx("stores.wizard.basic.name_ph")} maxLength={120} autoComplete="organization" />
        <Field form={form} name="description" label={tx("stores.wizard.basic.description")} placeholder={tx("stores.wizard.basic.description_ph")} multiline />
      </Section>
      <div className="space-y-2">
        <Label id="wiz-category-label">{tx("stores.wizard.basic.category")}</Label>
        <div role="radiogroup" aria-labelledby="wiz-category-label" className="flex flex-wrap gap-2">
          {STORE_CATEGORIES.map((c) => {
            const on = category === c;
            return (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => form.setValue("category", c, { shouldValidate: true, shouldDirty: true })}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  on ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-accent"
                )}
              >
                {on && <Check className="h-3.5 w-3.5" aria-hidden />}
                {tx(`stores.wizard.categories.${c}`)}
              </button>
            );
          })}
        </div>
        {code && (
          <p className="text-sm text-destructive" role="alert">
            {tx(`stores.wizard.errors.${code}`)}
          </p>
        )}
      </div>
    </div>
  );
}

// ─── 2. Contact ─────────────────────────────────────────────────────

export function ContactStep({ form }: { form: WizardForm }) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <Field form={form} name="email" type="email" ltr label={tx("stores.wizard.contact.email")} placeholder="store@example.com" autoComplete="email" />
      </div>
      <Field form={form} name="phone" type="tel" inputMode="tel" ltr label={tx("stores.wizard.contact.phone")} placeholder="+213 555 12 34 56" autoComplete="tel" />
      <Field form={form} name="whatsapp" type="tel" inputMode="tel" ltr label={tx("stores.wizard.contact.whatsapp")} placeholder="+213 555 12 34 56" />
    </div>
  );
}

// ─── 3. Location ────────────────────────────────────────────────────

export function LocationStep({ form, extra, patch }: { form: WizardForm } & ExtraProps) {
  const { t, language } = useTranslation();
  const tx = t as unknown as Tx;
  const { toast } = useToast();
  const [data, setData] = useState<AlgeriaData | null>(null);
  const [locating, setLocating] = useState(false);

  useEffect(() => {
    let alive = true;
    void loadAlgeria().then((d) => alive && setData(d));
    return () => {
      alive = false;
    };
  }, []);

  const ar = language === "ar";
  const communes = extra.wilayaId && data ? (data.communes[String(extra.wilayaId)] ?? []) : [];
  const lat = form.watch("latitude");
  const lng = form.watch("longitude");
  const hasCoords = lat.trim() !== "" && lng.trim() !== "";

  const onWilaya = (idStr: string) => {
    const w = data?.wilayas.find((x) => String(x.id) === idStr);
    if (!w) return;
    // The latin name is what the app stores; picking another wilaya clears the city.
    patch({ wilayaId: w.id, wilayaName: w.name, communeCode: "", city: "" });
  };
  const onCommune = (code: string) => {
    const c = communes.find((x) => x[0] === code);
    if (c) patch({ communeCode: c[0], city: c[1] });
  };

  const locate = () => {
    if (!("geolocation" in navigator)) {
      toast({ variant: "destructive", title: tx("stores.wizard.geo.unsupported") });
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        form.setValue("latitude", pos.coords.latitude.toFixed(6), { shouldValidate: true, shouldDirty: true });
        form.setValue("longitude", pos.coords.longitude.toFixed(6), { shouldValidate: true, shouldDirty: true });
      },
      (err) => {
        setLocating(false);
        toast({
          variant: "destructive",
          title: tx(err.code === err.PERMISSION_DENIED ? "stores.wizard.geo.denied" : "stores.wizard.geo.failed"),
        });
      },
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 }
    );
  };

  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label>{tx("stores.wizard.location.wilaya")}</Label>
          <Select value={extra.wilayaId ? String(extra.wilayaId) : ""} onValueChange={onWilaya} disabled={!data}>
            <SelectTrigger aria-label={tx("stores.wizard.location.wilaya")}>
              <SelectValue placeholder={tx("stores.wizard.location.wilaya_ph")} />
            </SelectTrigger>
            <SelectContent className="max-h-72">
              {data?.wilayas.map((w) => (
                <SelectItem key={w.id} value={String(w.id)}>
                  {String(w.id).padStart(2, "0")} · {ar ? w.ar : w.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label>{tx("stores.wizard.location.city")}</Label>
          <Select value={extra.communeCode} onValueChange={onCommune} disabled={!extra.wilayaId}>
            <SelectTrigger aria-label={tx("stores.wizard.location.city")}>
              <SelectValue placeholder={tx(extra.wilayaId ? "stores.wizard.location.city_ph" : "stores.wizard.location.city_empty")} />
            </SelectTrigger>
            <SelectContent className="max-h-72">
              {communes.map((c) => (
                <SelectItem key={c[0]} value={c[0]}>
                  {ar ? c[2] : c[1]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="sm:col-span-2">
          <Field form={form} name="addressLine1" label={tx("stores.wizard.location.address1")} placeholder={tx("stores.wizard.location.address1_ph")} autoComplete="street-address" />
        </div>
        <div className="sm:col-span-2">
          <Field form={form} name="addressLine2" label={tx("stores.wizard.location.address2")} placeholder={tx("stores.wizard.location.address2_ph")} />
        </div>
      </div>

      <Section title={tx("stores.wizard.location.pin")} hint={tx("stores.wizard.location.pin_hint")}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field form={form} name="latitude" ltr inputMode="decimal" data-numpad="off" label={tx("stores.wizard.location.latitude")} placeholder="36.753768" />
          <Field form={form} name="longitude" ltr inputMode="decimal" data-numpad="off" label={tx("stores.wizard.location.longitude")} placeholder="3.058756" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" onClick={locate} disabled={locating}>
            <Crosshair className={cn("me-2 h-4 w-4", locating && "animate-pulse")} />
            {tx(locating ? "stores.wizard.geo.locating" : "stores.wizard.location.use_current")}
          </Button>
          {hasCoords && (
            <>
              <Button asChild variant="ghost">
                <a
                  href={`https://www.openstreetmap.org/?mlat=${lat.trim().replace(",", ".")}&mlon=${lng.trim().replace(",", ".")}#map=16/${lat.trim().replace(",", ".")}/${lng.trim().replace(",", ".")}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <ExternalLink className="me-2 h-4 w-4" />
                  {tx("stores.wizard.location.check_on_map")}
                </a>
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  form.setValue("latitude", "", { shouldValidate: true, shouldDirty: true });
                  form.setValue("longitude", "", { shouldValidate: true, shouldDirty: true });
                }}
              >
                {tx("stores.wizard.location.clear_pin")}
              </Button>
            </>
          )}
        </div>
      </Section>
    </div>
  );
}

// ─── 4. Media ───────────────────────────────────────────────────────

export function MediaStep({ extra, patch }: ExtraProps) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  const { toast } = useToast();
  const onError = (message: string) => toast({ variant: "destructive", title: tx("stores.wizard.image_failed"), description: message || undefined });
  const cover = useImagePicker(1600, onError);
  const logo = useImagePicker(600, onError);
  const photos = useImagePicker(1600, onError);
  const room = MAX_STORE_PHOTOS - extra.photos.length;

  return (
    <div className="space-y-6">
      <Section title={tx("stores.wizard.media.cover")} hint={tx("stores.wizard.media.cover_hint")}>
        <ImageTile
          className="h-40 sm:h-48"
          value={extra.cover}
          label={tx("stores.wizard.media.upload_cover")}
          hint={tx("stores.wizard.media.cover_size")}
          busy={cover.busy}
          onPick={async (f) => {
            const [url] = await cover.pick(f);
            if (url) patch({ cover: url });
          }}
          onRemove={() => patch({ cover: null })}
        />
      </Section>

      <Section title={tx("stores.wizard.media.logo")}>
        <div className="flex items-center gap-4">
          <ImageTile
            round
            className="h-24 w-24 shrink-0"
            value={extra.logo}
            label={tx("stores.wizard.media.upload_logo")}
            busy={logo.busy}
            onPick={async (f) => {
              const [url] = await logo.pick(f);
              if (url) patch({ logo: url });
            }}
            onRemove={() => patch({ logo: null })}
          />
          <p className="text-sm text-muted-foreground">{tx("stores.wizard.media.logo_size")}</p>
        </div>
      </Section>

      <Section title={`${tx("stores.wizard.media.photos")} (${extra.photos.length}/${MAX_STORE_PHOTOS})`} hint={tx("stores.wizard.media.photos_hint")}>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {extra.photos.map((p, i) => {
            const main = (extra.mainPhotoId ?? extra.photos[0]?.id) === p.id;
            return (
              <div key={p.id} className="space-y-1.5">
                <ImageTile
                  className="aspect-[4/3]"
                  value={p.dataUrl}
                  label=""
                  replace={false}
                  onPick={() => undefined}
                  onRemove={() => {
                    const left = extra.photos.filter((x) => x.id !== p.id);
                    patch({ photos: left, mainPhotoId: main ? (left[0]?.id ?? null) : extra.mainPhotoId });
                  }}
                />
                <Button
                  type="button"
                  size="sm"
                  variant={main ? "default" : "outline"}
                  className="w-full"
                  disabled={main}
                  onClick={() => patch({ mainPhotoId: p.id })}
                  aria-label={`${tx("stores.wizard.media.main")} ${i + 1}`}
                >
                  <Star className={cn("me-1.5 h-3.5 w-3.5", main && "fill-current")} />
                  {main ? tx("stores.wizard.media.main") : tx("stores.wizard.media.set_main")}
                </Button>
              </div>
            );
          })}
          {room > 0 && <AddPhotos busy={photos.busy} room={room} onPick={async (f) => {
            const urls = await photos.pick(Array.from(f ?? []).slice(0, room));
            if (urls.length === 0) return;
            const added = urls.map((dataUrl) => ({ id: uid(), dataUrl }));
            patch({ photos: [...extra.photos, ...added], mainPhotoId: extra.mainPhotoId ?? extra.photos[0]?.id ?? added[0].id });
          }} />}
        </div>
      </Section>
    </div>
  );
}

function AddPhotos({ busy, room, onPick }: { busy: boolean; room: number; onPick: (f: FileList | null) => void }) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  return (
    <label
      className={cn(
        "flex aspect-[4/3] cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-primary/40 bg-accent/40 text-sm font-semibold text-primary hover:bg-accent focus-within:ring-2 focus-within:ring-ring",
        busy && "pointer-events-none opacity-60"
      )}
    >
      <Plus className="h-5 w-5" aria-hidden />
      {tx("stores.wizard.media.add_photos", { count: room })}
      <input
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        className="sr-only"
        onChange={(e) => {
          onPick(e.target.files);
          e.target.value = "";
        }}
      />
    </label>
  );
}

// ─── 5. Documents ───────────────────────────────────────────────────

export function DocsStep({ form, extra, patch }: { form: WizardForm } & ExtraProps) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  const { toast } = useToast();
  const onError = (message: string) => toast({ variant: "destructive", title: tx("stores.wizard.image_failed"), description: message || undefined });
  const front = useImagePicker(1600, onError);
  const back = useImagePicker(1600, onError);
  const more = useImagePicker(1600, onError);
  const uploaded = tx("stores.wizard.documents.uploaded");

  return (
    <div className="space-y-6">
      <Alert>
        <AlertDescription>{tx("stores.wizard.documents.banner")}</AlertDescription>
      </Alert>

      <Section title={tx("stores.wizard.documents.commercial_register")} hint={tx("stores.wizard.documents.commercial_hint")}>
        <div className="grid grid-cols-2 gap-3">
          <ImageTile
            className="aspect-[4/3]"
            value={extra.registerFront}
            label={`${tx("stores.wizard.documents.front")} · ${tx("stores.wizard.documents.upload_photo")}`}
            uploadedLabel={uploaded}
            busy={front.busy}
            onPick={async (f) => {
              const [url] = await front.pick(f);
              if (url) patch({ registerFront: url });
            }}
            onRemove={() => patch({ registerFront: null })}
          />
          <ImageTile
            className="aspect-[4/3]"
            value={extra.registerBack}
            label={`${tx("stores.wizard.documents.back")} · ${tx("stores.wizard.documents.upload_photo")}`}
            uploadedLabel={uploaded}
            busy={back.busy}
            onPick={async (f) => {
              const [url] = await back.pick(f);
              if (url) patch({ registerBack: url });
            }}
            onRemove={() => patch({ registerBack: null })}
          />
        </div>
      </Section>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field form={form} name="nif" ltr inputMode="numeric" data-numpad="off" label={tx("stores.wizard.documents.nif")} placeholder={tx("stores.wizard.documents.nif_ph")} />
        <Field form={form} name="nis" ltr inputMode="numeric" data-numpad="off" label={tx("stores.wizard.documents.nis")} placeholder={tx("stores.wizard.documents.nis_ph")} />
      </div>

      <Section title={tx("stores.wizard.documents.additional")}>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {extra.additionalDocs.map((d: AdditionalDoc) => (
            <ImageTile
              key={d.id}
              className="aspect-[4/3]"
              value={d.dataUrl}
              label={d.name}
              uploadedLabel={d.name}
              replace={false}
              onPick={() => undefined}
              onRemove={() => patch({ additionalDocs: extra.additionalDocs.filter((x) => x.id !== d.id) })}
            />
          ))}
          {extra.additionalDocs.length < MAX_ADDITIONAL_DOCS && (
            <AddDoc
              busy={more.busy}
              onPick={async (f) => {
                const [url] = await more.pick(f);
                if (!url) return;
                patch({
                  additionalDocs: [
                    ...extra.additionalDocs,
                    { id: uid(), dataUrl: url, name: tx("stores.wizard.documents.doc_n", { n: extra.additionalDocs.length + 1 }) },
                  ],
                });
              }}
            />
          )}
        </div>
      </Section>
    </div>
  );
}

function AddDoc({ busy, onPick }: { busy: boolean; onPick: (f: FileList | null) => void }) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  return (
    <label
      className={cn(
        "flex aspect-[4/3] cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-primary/40 bg-accent/40 text-sm font-semibold text-primary hover:bg-accent focus-within:ring-2 focus-within:ring-ring",
        busy && "pointer-events-none opacity-60"
      )}
    >
      <Plus className="h-5 w-5" aria-hidden />
      {tx("stores.wizard.documents.add_document")}
      <input
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        onChange={(e) => {
          onPick(e.target.files);
          e.target.value = "";
        }}
      />
    </label>
  );
}

// ─── 6. Hours ───────────────────────────────────────────────────────

export function HoursStep({ extra, patch, errors }: ExtraProps & { errors: HoursError[] }) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  return (
    <div className="space-y-4">
      <Alert>
        <AlertDescription>{tx("stores.wizard.hours.banner")}</AlertDescription>
      </Alert>
      <HoursEditor hours={extra.hours} onChange={(hours) => patch({ hours })} errors={errors} />
    </div>
  );
}
