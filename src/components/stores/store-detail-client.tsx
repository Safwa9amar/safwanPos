"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowLeft, ExternalLink, Loader2, Lock, Mail, MapPin, MessageCircle, Phone, Star } from "lucide-react";

import { StoreAvatar } from "@/components/shell/store-avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import { switchStore } from "@/lib/blink/auth-actions";
import { type ApiOwnedStore, DOC_KEYS, toStoreCard } from "@/lib/blink/types/stores";
import { formatMoney, formatNumber } from "@/lib/money";
import { DAY_ORDER, toWeekHours } from "@/lib/store-hours";
import { cn } from "@/lib/utils";
import { StoreReviewNote } from "./store-review-note";
import { StoreStatusPill } from "./store-status-pill";
import { clearLocalSession } from "@/lib/offline/session";
import { OfflineNote } from "@/components/stores/offline-note";
import { useCanActOnline } from "@/hooks/use-can-act-online";

type Tx = (k: string, o?: Record<string, unknown>) => string;

const DOC_LABEL: Record<(typeof DOC_KEYS)[number], string> = {
  commercial_register_front: "register_front",
  commercial_register_back: "register_back",
  nif: "nif",
  nis: "nis",
};
const DOC_STATUS_KEY = { verified: "verified", pending: "pending", rejected: "rejected", missing: "required" } as const;

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2 text-sm">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-end font-medium" dir="auto">
        {children}
      </dd>
    </div>
  );
}

/** Read-only overview of one store (any store of the owner), with switch / manage actions. */
export function StoreDetailClient({ store, currentId }: { store: ApiOwnedStore; currentId: string }) {
  const { t, language, i18n } = useTranslation();
  const tx = t as unknown as Tx;
  const { toast } = useToast();
  const router = useRouter();
  const [busy, setBusy] = useState<"switch" | "manage" | null>(null);
  const online = useCanActOnline();

  const card = toStoreCard(store);
  const isCurrent = store.id === currentId;
  const hours = toWeekHours(store.hours);
  const hasHours = DAY_ORDER.some((d) => hours[d].enabled && hours[d].shifts.length > 0);
  const deliveryFee = Number(store.delivery_fee ?? 0);
  const minOrder = Number(store.min_order ?? 0);

  /** Switch the till to this store, then optionally open its settings. */
  const run = async (then: "stay" | "manage") => {
    if (!online) return; // the session and the local database change with the store: needs internet
    setBusy(then === "manage" ? "manage" : "switch");
    const res = await switchStore(store.id);
    setBusy(null);
    if (!res.ok) {
      toast({ variant: "destructive", title: tx("stores.switch_failed"), description: res.error });
      return;
    }
    void clearLocalSession();
    toast({ title: tx("stores.switched", { store: store.name }) });
    if (then === "manage") router.push("/store");
    router.refresh();
  };

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6 p-4 md:p-6">
      <Button asChild variant="ghost" size="sm" className="-ms-3">
        <Link href="/stores">
          <ArrowLeft className="me-2 h-4 w-4 rtl:rotate-180" />
          {tx("stores.title")}
        </Link>
      </Button>

      <Card className="overflow-hidden">
        <div className="relative h-36 bg-accent sm:h-48">
          {store.image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={store.image} alt="" className="h-full w-full object-cover" />
          ) : null}
        </div>
        <CardContent className="space-y-4 p-5">
          <div className="flex flex-wrap items-start gap-4">
            <StoreAvatar logo={card.logo} name={card.name} className="-mt-12 h-20 w-20 rounded-2xl border-4 border-card bg-card shadow-sm" />
            <div className="min-w-0 flex-1 space-y-2">
              <h1 className="text-2xl font-bold" dir="auto">
                {card.name}
              </h1>
              <div className="flex flex-wrap items-center gap-1.5">
                <StoreStatusPill state={card.review.state} />
                {card.open !== null && (
                  <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", card.open ? "bg-success/10 text-success" : "bg-muted text-muted-foreground")}>
                    {tx(card.open ? "store.open" : "store.closed")}
                  </span>
                )}
                {isCurrent && <span className="rounded-full bg-primary px-2.5 py-0.5 text-xs font-bold text-primary-foreground">{tx("stores.current")}</span>}
                {card.isPrivate && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-accent px-2.5 py-0.5 text-xs font-semibold text-primary">
                    <Lock className="h-3 w-3" aria-hidden />
                    {tx("stores.private")}
                  </span>
                )}
                {card.isPrimary && <span className="rounded-full bg-secondary px-2.5 py-0.5 text-xs font-semibold">{tx("stores.primary")}</span>}
              </div>
            </div>
          </div>

          <StoreReviewNote review={card.review} />
          {card.review.state === "in_review" && <p className="text-sm text-muted-foreground">{tx("store.review.in_review_body")}</p>}
          {card.review.state === "resubmitted" && <p className="text-sm text-muted-foreground">{tx("store.review.resubmitted_body")}</p>}
          {card.review.state === "on_hold" && <p className="text-sm text-muted-foreground">{tx("store.review.on_hold_body")}</p>}

          {!online && !isCurrent && card.canSwitch && <OfflineNote messageKey="storesArea.switch_offline" />}

          <div className="flex flex-wrap items-center gap-2">
            {isCurrent ? (
              <Button asChild>
                <Link href="/store">{tx("stores.manage")}</Link>
              </Button>
            ) : card.canSwitch ? (
              <>
                <Button onClick={() => void run("stay")} disabled={busy !== null || !online}>
                  {busy === "switch" && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
                  {tx("stores.switch")}
                </Button>
                <Button variant="outline" onClick={() => void run("manage")} disabled={busy !== null || !online}>
                  {busy === "manage" && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
                  {tx("stores.switch_and_manage")}
                </Button>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                {tx(card.review.state === "on_hold" ? "stores.cant_switch.on_hold" : card.review.state === "hidden" ? "stores.cant_switch.hidden" : "stores.cant_switch.in_review")}
              </p>
            )}
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: tx("stores.fig.rating"), value: (
            <span className="inline-flex items-center gap-1">
              <Star className="h-4 w-4 fill-primary text-primary" aria-hidden />
              {formatNumber(card.rating, language, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
              <span className="text-xs font-medium text-muted-foreground">({card.reviewCount})</span>
            </span>
          ) },
          { label: tx("stores.fig.orders"), value: formatNumber(card.ordersCount, language) },
          { label: tx("stores.fig.sales"), value: formatMoney(card.totalSales, language, 0) },
          { label: tx("stores.fig.customers"), value: formatNumber(card.customersCount, language) },
        ].map((f, i) => (
          <Card key={i}>
            <CardContent className="space-y-1 p-4">
              <p className="text-xs font-medium text-muted-foreground">{f.label}</p>
              <p className="truncate text-lg font-extrabold">{f.value}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{tx("stores.detail.contact")}</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="divide-y">
              {store.description && <Row label={tx("store.field.description")}>{store.description}</Row>}
              {store.phone && (
                <Row label={tx("store.field.phone")}>
                  <span className="inline-flex items-center gap-1.5">
                    <Phone className="h-3.5 w-3.5" aria-hidden />
                    <bdi dir="ltr">{store.phone}</bdi>
                  </span>
                </Row>
              )}
              {store.whatsapp && (
                <Row label={tx("store.field.whatsapp")}>
                  <span className="inline-flex items-center gap-1.5">
                    <MessageCircle className="h-3.5 w-3.5" aria-hidden />
                    <bdi dir="ltr">{store.whatsapp}</bdi>
                  </span>
                </Row>
              )}
              {store.email && (
                <Row label={tx("store.field.email")}>
                  <span className="inline-flex items-center gap-1.5">
                    <Mail className="h-3.5 w-3.5" aria-hidden />
                    <bdi dir="ltr">{store.email}</bdi>
                  </span>
                </Row>
              )}
              {store.category_slugs && store.category_slugs.length > 0 && (
                <Row label={tx("stores.detail.categories")}>
                  {store.category_slugs.map((c) => (i18n.exists(`stores.wizard.categories.${c}`) ? tx(`stores.wizard.categories.${c}`) : c)).join(", ")}
                </Row>
              )}
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{tx("stores.detail.location")}</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="divide-y">
              {store.location && <Row label={tx("stores.wizard.location.address1")}>{store.location}</Row>}
              {store.city && <Row label={tx("stores.wizard.location.city")}>{store.city}</Row>}
              {store.wilaya && <Row label={tx("stores.wizard.location.wilaya")}>{store.wilaya}</Row>}
              {store.latitude != null && store.longitude != null && (
                <Row label={tx("stores.detail.coordinates")}>
                  <a
                    className="inline-flex items-center gap-1.5 text-primary hover:underline"
                    href={`https://www.openstreetmap.org/?mlat=${store.latitude}&mlon=${store.longitude}#map=16/${store.latitude}/${store.longitude}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <MapPin className="h-3.5 w-3.5" aria-hidden />
                    <bdi dir="ltr">
                      {store.latitude.toFixed(5)}, {store.longitude.toFixed(5)}
                    </bdi>
                    <ExternalLink className="h-3 w-3" aria-hidden />
                  </a>
                </Row>
              )}
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{tx("store.hours_title")}</CardTitle>
          </CardHeader>
          <CardContent>
            {hasHours ? (
              <dl className="divide-y">
                {DAY_ORDER.map((d) => (
                  <Row key={d} label={tx(`store.days.${d}`)}>
                    {hours[d].enabled && hours[d].shifts.length > 0 ? (
                      <bdi dir="ltr">{hours[d].shifts.map((s) => `${s.open} - ${s.close}`).join(" · ")}</bdi>
                    ) : (
                      <span className="text-muted-foreground">{tx("store.hours.day_closed")}</span>
                    )}
                  </Row>
                ))}
              </dl>
            ) : (
              <p className="text-sm text-muted-foreground">{tx("store.open_sub_no_hours")}</p>
            )}
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{tx("store.delivery")}</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="divide-y">
                <Row label={tx("store.delivery_fee")}>{formatMoney(deliveryFee, language, 0)}</Row>
                <Row label={tx("store.min_order")}>{formatMoney(minOrder, language, 0)}</Row>
                {store.delivery_time && <Row label={tx("store.delivery_time")}>{store.delivery_time}</Row>}
              </dl>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">{tx("store.docs.title")}</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="divide-y">
                {DOC_KEYS.map((k) => {
                  const st = store.documents_status?.[k];
                  const status = st?.status ?? "missing";
                  return (
                    <Row key={k} label={tx(`store.ra.docs.${DOC_LABEL[k]}`)}>
                      <span
                        className={cn(
                          status === "verified" && "text-success",
                          status === "rejected" && "text-destructive",
                          status === "pending" && "text-warning",
                          status === "missing" && "text-muted-foreground"
                        )}
                      >
                        {tx(`store.docsui.status.${DOC_STATUS_KEY[status]}`)}
                      </span>
                      {status === "rejected" && st?.reason && <span className="block text-xs font-normal text-muted-foreground">{st.reason}</span>}
                    </Row>
                  );
                })}
              </dl>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
