"use client";

import Link from "next/link";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, ArrowRight, Check, CheckCircle2, Clock, Loader2, Pencil } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";

import { createStore, uploadMerchantFile } from "@/app/stores/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import {
  buildCreateBody,
  DAY_ORDER,
  emptyDraft,
  emptyText,
  firstInvalidStep,
  planUploads,
  STEP_FIELDS,
  stepErrors,
  toDraft,
  WIZARD_STEPS,
  type WizardExtra,
  type WizardStep,
  WizardTextSchema,
  type WizardText,
} from "@/lib/blink/types/stores";
import { createDefaultHours, normalizeHours, validateHours } from "@/lib/store-hours";
import { cn } from "@/lib/utils";
import { BasicStep, ContactStep, DocsStep, HoursStep, LocationStep, MediaStep } from "./wizard-steps";

type Tx = (k: string, o?: Record<string, unknown>) => string;

const REVIEW = WIZARD_STEPS.length; // index after the last step
const NEXT_LABEL: Record<WizardStep, string> = {
  basic: "stores.wizard.next.contact",
  contact: "stores.wizard.next.location",
  location: "stores.wizard.next.media",
  media: "stores.wizard.next.documents",
  docs: "stores.wizard.next.hours",
  hours: "stores.wizard.next.review",
};
const STEP_LABEL: Record<WizardStep, string> = {
  basic: "stores.wizard.steps.basic",
  contact: "stores.wizard.steps.contact",
  location: "stores.wizard.steps.location",
  media: "stores.wizard.steps.media",
  docs: "stores.wizard.steps.docs",
  hours: "stores.wizard.steps.hours",
};

type Progress = { phase: "uploading"; done: number; total: number } | { phase: "creating" } | null;
interface Created {
  id: string;
  name: string;
}

const initialExtra = (): WizardExtra => {
  const { name: _n, description: _d, category: _c, email: _e, phone: _p, whatsapp: _w, addressLine1: _a, addressLine2: _a2, latitude: _la, longitude: _lo, nif: _nif, nis: _nis, ...rest } =
    emptyDraft(createDefaultHours());
  return rest;
};

export type WizardUploadResult = { url: string } | { error: string; code?: string };
export type WizardCreateResult = { store: { id: string; name: string } } | { error: string; code?: string };

export interface CreateStoreWizardProps {
  /** Defaults to the owner's `createStore`; the sign-up flow injects the onboarding one. */
  createStore?: (input: unknown) => Promise<WizardCreateResult>;
  uploadFile?: (dataUrl: string, kind: "image" | "document") => Promise<WizardUploadResult>;
  /** Called after the store is created. When set, the built-in success card is not shown. */
  onCreated?: (store: { id: string; name: string }) => void;
  /** Hide the page title row + cancel link (the host page has its own shell). */
  embedded?: boolean;
}

/** The app's create-store flow: six steps, a review, then the store lands under Blink's review. */
export function CreateStoreWizard({
  createStore: createStoreAction = createStore,
  uploadFile = uploadMerchantFile,
  onCreated,
  embedded = false,
}: CreateStoreWizardProps = {}) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  const { toast } = useToast();

  const form = useForm<WizardText>({
    resolver: zodResolver(WizardTextSchema),
    defaultValues: emptyText(),
    mode: "onTouched",
  });
  const [extra, setExtra] = useState<WizardExtra>(initialExtra);
  const patch = useCallback((p: Partial<WizardExtra>) => setExtra((s) => ({ ...s, ...p })), []);
  const [step, setStep] = useState(0);
  const [reached, setReached] = useState(0);
  const [showHoursErrors, setShowHoursErrors] = useState(false);
  const [progress, setProgress] = useState<Progress>(null);
  const [created, setCreated] = useState<Created | null>(null);
  // URLs already uploaded for a file (by its data URL): a retry after a failure does not upload twice.
  const uploaded = useRef(new Map<string, string>());
  const topRef = useRef<HTMLDivElement>(null);

  const dirty = form.formState.isDirty || extra.cover !== null || extra.logo !== null || extra.photos.length > 0;
  useEffect(() => {
    if (!dirty || created) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, created]);

  const goTo = (i: number) => {
    setStep(i);
    setReached((r) => Math.max(r, i));
    topRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  };

  const hoursErrors = validateHours(extra.hours);

  const onNext = async () => {
    const key = WIZARD_STEPS[step];
    const ok = STEP_FIELDS[key].length === 0 || (await form.trigger(STEP_FIELDS[key]));
    if (key === "hours") {
      if (hoursErrors.length > 0) {
        setShowHoursErrors(true);
        return;
      }
      setShowHoursErrors(false);
    }
    if (ok) goTo(step + 1);
  };

  const onCreate = async () => {
    if (progress) return;
    const draft = toDraft(form.getValues(), extra);
    const bad = firstInvalidStep(draft);
    if (bad) {
      // Re-run the step's validation so its errors show, and send the merchant back to it.
      goTo(WIZARD_STEPS.indexOf(bad));
      if (bad === "hours") setShowHoursErrors(true);
      else void form.trigger(STEP_FIELDS[bad]);
      return;
    }
    const plan = planUploads(draft);
    const urls: { cover?: string; logo?: string; front?: string; back?: string; docs: string[]; photos: string[] } = { docs: [], photos: [] };
    let done = 0;
    setProgress({ phase: "uploading", done, total: plan.length });
    // Sequentially: the counter means something and base64 bodies don't flood the endpoint.
    for (const { slot, file } of plan) {
      let url = uploaded.current.get(file.dataUrl);
      if (!url) {
        const res = await uploadFile(file.dataUrl, file.kind);
        if ("error" in res) {
          setProgress(null);
          toast({ variant: "destructive", title: tx("stores.wizard.upload_failed"), description: res.error });
          return;
        }
        url = res.url;
        uploaded.current.set(file.dataUrl, url);
      }
      if (slot === "cover") urls.cover = url;
      else if (slot === "logo") urls.logo = url;
      else if (slot === "front") urls.front = url;
      else if (slot === "back") urls.back = url;
      else if ("doc" in slot) urls.docs[slot.doc] = url;
      else urls.photos.push(url);
      done += 1;
      setProgress({ phase: "uploading", done, total: plan.length });
    }

    setProgress({ phase: "creating" });
    const res = await createStoreAction(buildCreateBody(draft, urls, normalizeHours(draft.hours)));
    setProgress(null);
    if ("error" in res) {
      toast({ variant: "destructive", title: tx("stores.wizard.create_failed"), description: res.error });
      return;
    }
    if (onCreated) {
      onCreated({ id: res.store.id, name: res.store.name });
      return;
    }
    setCreated({ id: res.store.id, name: res.store.name });
    topRef.current?.scrollIntoView({ block: "start" });
  };

  const another = () => {
    form.reset(emptyText());
    setExtra(initialExtra());
    uploaded.current.clear();
    setCreated(null);
    setStep(0);
    setReached(0);
  };

  if (created) {
    return (
      <div ref={topRef} className="mx-auto w-full max-w-xl p-4 md:p-6">
        <Card>
          <CardContent className="flex flex-col items-center gap-5 p-8 text-center">
            <span className="flex h-24 w-24 items-center justify-center rounded-full bg-success/15">
              <span className="flex h-16 w-16 items-center justify-center rounded-full bg-success text-success-foreground">
                <Check className="h-9 w-9" aria-hidden />
              </span>
            </span>
            <div className="space-y-1">
              <h1 className="text-2xl font-bold">{tx("stores.wizard.success.title")}</h1>
              <p className="text-sm text-muted-foreground">{tx("stores.wizard.success.subtitle")}</p>
            </div>
            <div className="w-full space-y-3 rounded-2xl bg-muted/60 p-4 text-start">
              <p className="truncate font-bold" dir="auto">
                {created.name || tx("stores.wizard.success.your_store")}
              </p>
              <div className="flex flex-wrap items-center gap-3 border-t pt-3">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-warning/15 px-2.5 py-0.5 text-xs font-semibold text-warning">
                  <span className="h-1.5 w-1.5 rounded-full bg-warning" aria-hidden />
                  {tx("stores.wizard.success.under_review")}
                </span>
                <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                  <Clock className="h-3.5 w-3.5" aria-hidden />
                  {tx("stores.wizard.success.review_time")}
                </span>
              </div>
            </div>
            <p className="rounded-xl bg-accent p-3 text-sm" role="note">
              {tx("stores.wizard.success.till_note")}
            </p>
            <div className="flex w-full flex-col gap-2 sm:flex-row sm:justify-center">
              <Button asChild size="lg">
                <Link href="/stores">{tx("stores.wizard.success.go_to_stores")}</Link>
              </Button>
              <Button asChild variant="outline" size="lg">
                <Link href={`/stores/${created.id}`}>{tx("stores.wizard.success.view_store")}</Link>
              </Button>
            </div>
            <Button variant="ghost" onClick={another}>
              {tx("stores.wizard.success.create_another")}
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const onReview = step === REVIEW;
  const key = WIZARD_STEPS[step];
  const uploadLabel =
    progress?.phase === "uploading"
      ? tx("stores.wizard.review.uploading", { done: progress.done, total: progress.total })
      : progress?.phase === "creating"
        ? tx("stores.wizard.review.creating")
        : tx("stores.wizard.review.create");

  return (
    <div ref={topRef} className="mx-auto w-full max-w-3xl space-y-6 p-4 md:p-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{onReview ? tx("stores.wizard.review.title") : tx("stores.wizard.title")}</h1>
          <p className="text-sm text-muted-foreground">{tx("stores.wizard.subtitle")}</p>
        </div>
        {!embedded && (
          <Button asChild variant="ghost">
            <Link href="/stores">{tx("stores.wizard.cancel")}</Link>
          </Button>
        )}
      </div>

      <ol className="flex items-start" aria-label={tx("stores.wizard.title")}>
        {WIZARD_STEPS.map((k, i) => {
          const done = i < step;
          const active = i === step;
          const canGo = i <= reached && !progress;
          return (
            <li key={k} className="flex flex-1 flex-col items-center gap-1.5" aria-current={active ? "step" : undefined}>
              <div className="flex w-full items-center">
                <span className={cn("h-0.5 flex-1", i === 0 ? "bg-transparent" : step >= i ? "bg-success" : "bg-border")} />
                <button
                  type="button"
                  onClick={() => canGo && goTo(i)}
                  disabled={!canGo}
                  className={cn(
                    "flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default",
                    done && "border-success bg-success text-success-foreground",
                    active && "border-primary bg-primary text-primary-foreground shadow-brand",
                    !done && !active && "border-border bg-card text-muted-foreground"
                  )}
                  aria-label={tx(STEP_LABEL[k])}
                >
                  {done ? <Check className="h-4 w-4" aria-hidden /> : i + 1}
                </button>
                <span className={cn("h-0.5 flex-1", i === WIZARD_STEPS.length - 1 ? "bg-transparent" : step > i ? "bg-success" : "bg-border")} />
              </div>
              <span className={cn("hidden text-xs font-medium sm:block", active ? "text-foreground" : "text-muted-foreground")}>{tx(STEP_LABEL[k])}</span>
            </li>
          );
        })}
      </ol>

      <Card>
        <CardContent className="p-5 sm:p-6">
          {onReview ? (
            <Review form={form} extra={extra} onEdit={goTo} />
          ) : (
            <form
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                void onNext();
              }}
            >
              {key === "basic" && <BasicStep form={form} />}
              {key === "contact" && <ContactStep form={form} />}
              {key === "location" && <LocationStep form={form} extra={extra} patch={patch} />}
              {key === "media" && <MediaStep extra={extra} patch={patch} />}
              {key === "docs" && <DocsStep form={form} extra={extra} patch={patch} />}
              {key === "hours" && <HoursStep extra={extra} patch={patch} errors={showHoursErrors ? hoursErrors : []} />}
              {/* Enter submits the step (Next) without a visible duplicate button. */}
              <button type="submit" className="sr-only" tabIndex={-1} aria-hidden>
                {tx("stores.wizard.next_generic")}
              </button>
            </form>
          )}
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="outline" size="lg" disabled={step === 0 || !!progress} onClick={() => goTo(step - 1)}>
          <ArrowLeft className="me-2 h-4 w-4 rtl:rotate-180" />
          {tx("stores.wizard.back")}
        </Button>
        {onReview ? (
          <Button size="lg" onClick={() => void onCreate()} disabled={!!progress}>
            {progress ? <Loader2 className="me-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="me-2 h-4 w-4" />}
            {uploadLabel}
          </Button>
        ) : (
          <Button size="lg" onClick={() => void onNext()}>
            {tx(NEXT_LABEL[key])}
            <ArrowRight className="ms-2 h-4 w-4 rtl:rotate-180" />
          </Button>
        )}
      </div>
    </div>
  );
}

// ─── Review ─────────────────────────────────────────────────────────

function Review({ form, extra, onEdit }: { form: ReturnType<typeof useForm<WizardText>>; extra: WizardExtra; onEdit: (i: number) => void }) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  const v = form.getValues();
  const draft = toDraft(v, extra);
  const problems = WIZARD_STEPS.filter((s) => Object.keys(stepErrors(draft, s)).length > 0);
  const dash = "-";
  const yes = tx("stores.wizard.documents.uploaded");

  const sections: { step: WizardStep; title: string; rows: [string, string][] }[] = [
    {
      step: "basic",
      title: tx("stores.wizard.review.basic"),
      rows: [
        [tx("stores.wizard.basic.name"), v.name],
        [tx("stores.wizard.basic.category"), v.category ? tx(`stores.wizard.categories.${v.category}`) : dash],
        [tx("stores.wizard.basic.description"), v.description],
      ],
    },
    {
      step: "contact",
      title: tx("stores.wizard.review.contact"),
      rows: [
        [tx("stores.wizard.contact.phone"), v.phone],
        [tx("stores.wizard.contact.email"), v.email],
        [tx("stores.wizard.contact.whatsapp"), v.whatsapp],
      ],
    },
    {
      step: "location",
      title: tx("stores.wizard.review.location"),
      rows: [
        [tx("stores.wizard.location.address1"), [v.addressLine1, v.addressLine2].filter((x) => x.trim()).join(", ")],
        [tx("stores.wizard.location.city"), extra.city],
        [tx("stores.wizard.location.wilaya"), extra.wilayaName],
        [tx("stores.wizard.location.pin"), draft.latitude !== null && draft.longitude !== null ? `${draft.latitude}, ${draft.longitude}` : ""],
      ],
    },
    {
      step: "media",
      title: tx("stores.wizard.review.media"),
      rows: [
        [tx("stores.wizard.media.cover"), extra.cover ? yes : ""],
        [tx("stores.wizard.media.logo"), extra.logo ? yes : ""],
        [tx("stores.wizard.media.photos"), tx("stores.wizard.review.photos_count", { n: extra.photos.length })],
      ],
    },
    {
      step: "docs",
      title: tx("stores.wizard.review.documents"),
      rows: [
        [`${tx("stores.wizard.documents.commercial_register")} (${tx("stores.wizard.documents.front")})`, extra.registerFront ? yes : ""],
        [`${tx("stores.wizard.documents.commercial_register")} (${tx("stores.wizard.documents.back")})`, extra.registerBack ? yes : ""],
        [tx("stores.wizard.documents.nif"), v.nif],
        [tx("stores.wizard.documents.nis"), v.nis],
        [tx("stores.wizard.documents.additional"), String(extra.additionalDocs.length)],
      ],
    },
    {
      step: "hours",
      title: tx("stores.wizard.review.hours"),
      rows: DAY_ORDER.map((d): [string, string] => [
        tx(`store.days.${d}`),
        extra.hours[d].enabled && extra.hours[d].shifts.length > 0
          ? extra.hours[d].shifts.map((s) => `${s.open} - ${s.close}`).join(", ")
          : tx("store.hours.day_closed"),
      ]),
    },
  ];

  return (
    <div className="space-y-6">
      {problems.length === 0 ? (
        <p className="flex items-center gap-2 rounded-xl bg-success/10 p-3 text-sm font-medium text-success">
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
          {tx("stores.wizard.review.completed")}
        </p>
      ) : (
        <p className="rounded-xl bg-destructive/10 p-3 text-sm font-medium text-destructive" role="alert">
          {tx("stores.wizard.review.fix_first", { steps: problems.map((s) => tx(STEP_LABEL[s])).join(", ") })}
        </p>
      )}
      {sections.map((s) => (
        <section key={s.step} className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold">{s.title}</h2>
            <Button type="button" variant="ghost" size="sm" onClick={() => onEdit(WIZARD_STEPS.indexOf(s.step))}>
              <Pencil className="me-1.5 h-3.5 w-3.5" />
              {tx("stores.wizard.review.edit")}
            </Button>
          </div>
          <dl className="divide-y rounded-xl border">
            {s.rows.map(([label, value]) => (
              <div key={label} className="flex items-start justify-between gap-4 px-3 py-2 text-sm">
                <dt className="shrink-0 text-muted-foreground">{label}</dt>
                <dd className="min-w-0 break-words text-end font-medium" dir="auto">
                  {value.trim() || dash}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}
