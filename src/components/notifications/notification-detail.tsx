"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  BadgeCheck,
  Banknote,
  ChevronLeft,
  Info,
  Lightbulb,
  PackageMinus,
  ShieldX,
  Store as StoreIcon,
  type LucideIcon,
} from "lucide-react";

import { listPricingProducts } from "@/app/pricing/actions";
import { useNotificationReads } from "@/hooks/use-notification-reads";
import { useAuth } from "@/context/auth-context";
import { useTranslation } from "@/hooks/use-translation";
import type { PricingProduct } from "@/lib/blink/types/pricing";
import type { ApiNotification } from "@/lib/blink/types/store";
import { formatMoney, toLocaleTag } from "@/lib/money";
import {
  notificationCta,
  notificationVariant,
  payloadOf,
  type NotificationVariant,
} from "@/lib/notifications-page";
import { notificationCopy, type NotificationLang } from "@/lib/store-notifications";
import { cn } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";

type Tx = (k: string, o?: Record<string, unknown>) => string;

interface Look {
  icon: LucideIcon;
  tone: string;
  kicker: string;
}

/** Hero icon + colour + small label per variant (the app's detail screens). */
function lookOf(variant: NotificationVariant, kind: string | undefined): Look {
  switch (variant) {
    case "improvement":
      return { icon: Lightbulb, tone: "bg-success/10 text-success", kicker: "account.notif.kicker.improvement" };
    case "pricing_flagged":
    case "product_rejected":
      return { icon: AlertTriangle, tone: "bg-primary/10 text-primary", kicker: "account.notif.kicker.alert" };
    case "catalog_approved":
      return { icon: BadgeCheck, tone: "bg-success/10 text-success", kicker: "account.notif.detail.kicker_approved" };
    case "pack_flagged":
      return {
        icon: ShieldX,
        tone: "bg-destructive/10 text-destructive",
        kicker: kind === "pack_deactivated" ? "account.notif.detail.kicker_deactivated" : "account.notif.detail.kicker_not_approved",
      };
    case "store_review":
      return kind === "store_approved"
        ? { icon: BadgeCheck, tone: "bg-success/10 text-success", kicker: "account.notif.detail.kicker_approved" }
        : {
            icon: ShieldX,
            tone: "bg-destructive/10 text-destructive",
            kicker: kind === "store_deactivated" ? "account.notif.detail.kicker_deactivated" : "account.notif.detail.kicker_not_approved",
          };
    case "store_documents":
      return kind === "store_documents_verified"
        ? { icon: BadgeCheck, tone: "bg-success/10 text-success", kicker: "account.notif.detail.kicker_verified" }
        : { icon: ShieldX, tone: "bg-destructive/10 text-destructive", kicker: "account.notif.detail.kicker_rejected" };
    case "dues_reminder":
      return { icon: Banknote, tone: "bg-warning/15 text-warning", kicker: "account.notif.detail.kicker_dues" };
    case "low_stock":
      return { icon: PackageMinus, tone: "bg-warning/15 text-warning", kicker: "account.notif.detail.low_stock" };
    case "store_driver":
    case "store_access_request":
      return { icon: StoreIcon, tone: "bg-primary/10 text-primary", kicker: "account.notif.kicker.alert" };
    default:
      return { icon: Info, tone: "bg-primary/10 text-primary", kicker: "account.notif.kicker.alert" };
  }
}

const DOC_LABEL: Record<string, string> = {
  commercial_register_front: "store.ra.docs.register_front",
  commercial_register_back: "store.ra.docs.register_back",
  nif: "store.ra.docs.nif",
  nis: "store.ra.docs.nis",
};

const TIP: Partial<Record<NotificationVariant, string>> = {
  improvement: "account.notif.improvement.tip",
  pack_flagged: "account.notif.detail.pack_fix_tip",
  store_review: "account.notif.detail.store_fix_tip",
  store_documents: "account.notif.detail.store_doc_fix_tip",
  low_stock: "account.notif.detail.stock_note",
  pricing_flagged: "account.notif.detail.policy_note",
};

function Info_({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2 text-sm">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span className={cn("min-w-0 break-words text-end font-semibold", tone)}>{value}</span>
    </div>
  );
}

/**
 * One notification, in the layout of its kind (improvement, pricing flagged, product / pack / store
 * decision, store document verdict, dues reminder, low stock, rider / customer requests, generic alert).
 * Opening it marks it read; the main button leads to the POS page it is about.
 */
export function NotificationDetail({
  notification: n,
  initialError,
}: {
  notification: ApiNotification | null;
  initialError: string | null;
}) {
  const { t, language } = useTranslation();
  const tx = t as unknown as Tx;
  const { user } = useAuth();
  const isOwner = user?.posRole === "owner";
  const lang = (["en", "fr", "ar"].includes(language) ? language : "en") as NotificationLang;
  const [products, setProducts] = useState<PricingProduct[] | null>(null);
  const { markRead } = useNotificationReads();

  const variant = n ? notificationVariant(n) : "generic";
  const p = useMemo(() => (n ? payloadOf(n) : {}), [n]);
  const needsProducts = variant === "pricing_flagged" || variant === "improvement" || variant === "low_stock" || variant === "catalog_approved" || variant === "product_rejected";
  const wantedIds = useMemo(() => new Set([...(p.product_ids ?? []), ...(p.product_id ? [p.product_id] : [])]), [p]);

  // Opening an unread notification reads it (like the app).
  const unread = !!n?.is_unread;
  const id = n?.id;
  useEffect(() => {
    // Online it is the same server call as before; offline it is queued (`PATCH /notifications/{id}/read`) and shown read at once.
    if (unread && id) void markRead(id);
  }, [unread, id, markRead]);

  useEffect(() => {
    if (!needsProducts || wantedIds.size === 0) return;
    let live = true;
    // Product names need the internet: offline the page simply shows the notification without them.
    void listPricingProducts()
      .then((res) => {
        if (live && "products" in res) setProducts(res.products.filter((x) => wantedIds.has(x.id)));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [needsProducts, wantedIds]);

  const back = (
    <Link href="/notifications" className="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground">
      <ChevronLeft className="h-4 w-4 rtl:rotate-180" aria-hidden />
      {tx("account.notif.title")}
    </Link>
  );

  if (!n) {
    return (
      <div className="mx-auto w-full max-w-2xl space-y-4 p-4 md:p-6">
        {back}
        <div className="empty-text rounded-2xl border p-10 text-center text-sm text-muted-foreground">
          {initialError && initialError !== "Notification not found" ? initialError : tx("account.notif.detail.not_found")}
        </div>
      </div>
    );
  }

  const { title, description } = notificationCopy(n, lang);
  const look = lookOf(variant, p.kind);
  const Icon = look.icon;
  const cta = notificationCta(n, isOwner);
  const tip = TIP[variant];
  const money = (v: number) => formatMoney(v, language);
  const when = new Date(n.created_at);
  const date = Number.isNaN(when.getTime())
    ? ""
    : `${when.toLocaleDateString(toLocaleTag(language), { month: "short", day: "numeric", year: "numeric" })} • ${when.toLocaleTimeString(toLocaleTag(language), { hour: "2-digit", minute: "2-digit" })}`;
  // The staff note on its own, unless the server copy already ends with it.
  const note = p.note && !description.includes(p.note) ? p.note : null;
  const product = products?.[0];
  const docLabel = p.document ? DOC_LABEL[p.document] : undefined;

  const rows: { label: string; value: string; tone?: string }[] = [];
  if (p.store_name) rows.push({ label: tx("account.notif.detail.store_label"), value: p.store_name });
  if (product && variant !== "improvement") rows.push({ label: tx("account.notif.detail.item_name"), value: product.name });
  if (variant === "pricing_flagged" && p.suggested_price != null) {
    rows.push({ label: tx("account.notif.detail.suggested_price"), value: money(p.suggested_price), tone: "text-primary" });
  }
  if (variant === "pricing_flagged" && product) rows.push({ label: tx("account.notif.detail.current_price"), value: money(product.finalPrice) });
  if (variant === "catalog_approved" && p.kind === "price_accepted" && (p.price ?? p.suggested_price) != null) {
    rows.push({ label: tx("account.notif.detail.new_price"), value: money((p.price ?? p.suggested_price) as number), tone: "text-success" });
  }
  if (variant === "low_stock" && p.stock != null) {
    rows.push({ label: tx("account.notif.detail.current_stock"), value: tx("account.notif.detail.items_remaining", { count: p.stock }), tone: "text-warning" });
  }
  if (variant === "dues_reminder" && p.amount != null) {
    rows.push({ label: tx("account.notif.detail.amount_due"), value: money(p.amount), tone: "text-warning" });
  }
  if (docLabel) rows.push({ label: tx("account.notif.detail.document_label"), value: tx(docLabel) });
  if (variant === "improvement" && p.impact) {
    rows.push({ label: tx("account.notif.improvement.impact"), value: p.impact, tone: "text-success" });
  }
  if (p.action_id) rows.push({ label: tx("account.notif.detail.reference_id"), value: `#${p.action_id.toUpperCase()}` });

  return (
    <div className="mx-auto w-full max-w-2xl space-y-4 p-4 md:p-6">
      {back}

      <div className="flex flex-col items-center gap-2 text-center">
        <span className={cn("flex h-20 w-20 items-center justify-center rounded-full", look.tone)}>
          <Icon className="h-9 w-9" aria-hidden />
        </span>
        <span className={cn("rounded-full px-3 py-1 text-[11px] font-bold uppercase tracking-wide", look.tone)}>{tx(look.kicker)}</span>
        {date && <time className="text-xs text-muted-foreground">{date}</time>}
        <h1 className="text-xl font-bold">{title}</h1>
      </div>

      <div className="space-y-3 rounded-2xl border bg-card p-4">
        <p className="whitespace-pre-line text-sm leading-relaxed">{description}</p>
        {note && (
          <p className="rounded-xl bg-muted/60 px-3 py-2 text-sm">
            <span className="font-semibold">{tx("account.notif.detail.reason_label")}: </span>
            {note}
          </p>
        )}

        {variant === "improvement" && products && products.length > 0 && (
          <div className="space-y-1 rounded-xl border p-3">
            <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">{tx("account.notif.improvement.products")}</p>
            <ul className="space-y-1">
              {products.slice(0, 5).map((x) => (
                <li key={x.id}>
                  <Link href={`/pricing/${x.id}`} className="flex items-center gap-2 text-sm hover:text-primary">
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-success" aria-hidden />
                    <span className="truncate">{x.name}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}

        {rows.length > 0 && (
          <div className="divide-y rounded-xl border px-3">
            {rows.map((r) => (
              <Info_ key={r.label} {...r} />
            ))}
          </div>
        )}

        {tip && (
          <div className="flex items-start gap-2 rounded-xl bg-warning/10 px-3 py-2.5 text-sm">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
            <span>{tx(tip)}</span>
          </div>
        )}
      </div>

      {cta && (
        <Link href={cta.href} className={cn(buttonVariants({ size: "lg" }), "w-full")}>
          {tx(cta.labelKey)}
          <ArrowRight className="rtl:rotate-180" aria-hidden />
        </Link>
      )}
      {variant === "dues_reminder" && !isOwner && (
        <p className="text-center text-sm text-muted-foreground">{tx("account.notif.detail.owner_only")}</p>
      )}
      {variant === "improvement" && cta?.href !== "/strategy" && (
        <Link href="/strategy" className="block text-center text-sm font-semibold text-primary hover:underline">
          {tx("account.notif.improvement.cta.strategy")}
        </Link>
      )}
      {variant === "improvement" && <p className="text-center text-xs text-muted-foreground">{tx("account.notif.improvement.note")}</p>}
    </div>
  );
}
