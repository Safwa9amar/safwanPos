"use client";

import { AlertCircle, CheckCircle2, Clock, ExternalLink, Smartphone, XCircle } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { useTranslation } from "@/hooks/use-translation";
import type { ApiMerchantStore, DocKey, DocStatus } from "@/lib/blink/types/store";
import { cn } from "@/lib/utils";

type Tx = (k: string, o?: Record<string, unknown>) => string;

const DOCS: { key: DocKey; label: string; field: string; scan: boolean }[] = [
  { key: "commercial_register_front", label: "register_front", field: "commercial_register_front_url", scan: true },
  { key: "commercial_register_back", label: "register_back", field: "commercial_register_back_url", scan: true },
  { key: "nif", label: "nif", field: "nif", scan: false },
  { key: "nis", label: "nis", field: "nis", scan: false },
];

const ICON: Record<DocStatus, typeof CheckCircle2> = {
  verified: CheckCircle2,
  pending: Clock,
  rejected: XCircle,
  missing: AlertCircle,
};
const STATUS_KEY: Record<DocStatus, string> = {
  verified: "verified",
  pending: "pending",
  rejected: "rejected",
  missing: "required",
};

/** Blink's verdict on each required document (read-only here: uploads happen in the Blink app). */
export function DocumentsTab({ store }: { store: ApiMerchantStore }) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  const status = store.documents_status;
  const docs = (store.documents ?? {}) as Record<string, unknown>;

  const rejected = DOCS.filter((d) => status[d.key].status === "rejected").length;
  const pending = DOCS.some((d) => status[d.key].status === "pending");
  const banner = status.all_verified
    ? { tone: "ok", title: tx("store.docsui.banner.verified_title"), sub: tx("store.docsui.banner.verified_sub") }
    : rejected > 0
      ? { tone: "bad", title: tx("store.docsui.banner.rejected_title", { count: rejected }), sub: tx("store.docsui.banner.rejected_sub") }
      : pending
        ? { tone: "wait", title: tx("store.docsui.banner.pending_title"), sub: tx("store.docsui.banner.pending_sub") }
        : { tone: "todo", title: tx("store.docs.title"), sub: tx("store.docsui.banner.missing_sub") };

  return (
    <div className="space-y-4">
      <div
        className={cn(
          "rounded-lg border p-4",
          banner.tone === "ok" && "border-success/40 bg-success/10",
          banner.tone === "bad" && "border-destructive/40 bg-destructive/5",
          banner.tone === "wait" && "border-warning/50 bg-warning/10"
        )}
      >
        <p className="font-semibold">{banner.title}</p>
        <p className="text-sm text-muted-foreground">{banner.sub}</p>
      </div>

      <Card>
        <CardContent className="divide-y p-0">
          {DOCS.map((d) => {
            const st = status[d.key];
            const Icon = ICON[st.status];
            const raw = docs[d.field];
            const value = typeof raw === "string" && raw.trim() ? raw.trim() : null;
            return (
              <div key={d.key} className="flex items-start gap-3 p-4">
                <Icon
                  className={cn(
                    "mt-0.5 h-5 w-5 shrink-0",
                    st.status === "verified" && "text-success",
                    st.status === "rejected" && "text-destructive",
                    st.status === "pending" && "text-warning",
                    st.status === "missing" && "text-muted-foreground"
                  )}
                  aria-hidden
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium">{tx(`store.ra.docs.${d.label}`)}</p>
                    <Badge variant={st.status === "rejected" ? "destructive" : "outline"} className="text-[10px]">
                      {tx(`store.docsui.status.${STATUS_KEY[st.status]}`)}
                    </Badge>
                  </div>
                  {value ? (
                    d.scan ? (
                      <a
                        href={value}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-sm text-primary hover:underline"
                      >
                        {tx("store.docs.view_file")}
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                      </a>
                    ) : (
                      <p className="text-sm text-muted-foreground" dir="ltr">
                        <bdi>{value}</bdi>
                      </p>
                    )
                  ) : (
                    <p className="text-sm text-muted-foreground">{tx("store.docs.not_provided")}</p>
                  )}
                  {st.status === "rejected" && st.reason && (
                    <p className="text-sm text-destructive">{tx("store.ra.reason", { note: st.reason })}</p>
                  )}
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>

      <Alert>
        <Smartphone className="h-4 w-4" />
        <AlertDescription>{tx("store.docs.manage_in_app")}</AlertDescription>
      </Alert>
    </div>
  );
}
