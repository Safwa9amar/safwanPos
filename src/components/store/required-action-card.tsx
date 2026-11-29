"use client";

import Link from "next/link";
import { AlertCircle, ArrowUpRight, Clock, Smartphone, XCircle } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { useCurrency } from "@/hooks/use-currency";
import { useTranslation } from "@/hooks/use-translation";
import { cn } from "@/lib/utils";
import {
  DOC_LABEL_KEY,
  type RequiredActionGroup,
  type RequiredActionView,
  requiredActionTarget,
} from "@/lib/store-required-actions";

type Tx = (key: string, options?: Record<string, unknown>) => string;

const KNOWN_KINDS = new Set([
  "store_under_review",
  "store_rejected",
  "store_documents_missing",
  "store_documents_rejected",
  "store_documents_pending",
  "hours_not_set",
  "no_products",
  "products_rejected",
  "price_suggestions_rejected",
  "packs_rejected",
  "pin_not_set",
  "dues_outstanding",
]);

/** The app's title / body / cta for one action (unknown kinds get the generic copy). */
export function useActionCopy() {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const tx = t as unknown as Tx;

  const docLabel = (key: string) => tx(`store.ra.docs.${DOC_LABEL_KEY[key] ?? key}`);

  return {
    docLabel,
    copy(a: RequiredActionView) {
      if (!KNOWN_KINDS.has(a.kind)) {
        return { title: tx("store.ra.kinds.unknown.title"), body: tx("store.ra.kinds.unknown.body"), cta: null };
      }
      const base = `store.ra.kinds.${a.kind}`;
      const store = a.storeName ?? tx("store.ra.your_store");
      const resubmitted = a.kind === "store_under_review" && !!a.note;
      const body = tx(resubmitted ? `${base}.body_resubmitted` : `${base}.body`, {
        store,
        count: a.count,
        missing: a.missing.map(docLabel).join(", "),
        documents: a.documents.map((d) => docLabel(d.key)).join(", "),
        amount: formatCurrency(a.amount),
      });
      const cta = tx(`${base}.cta`);
      return { title: tx(`${base}.title`), body, cta };
    },
  };
}

const SEVERITY_STYLE = {
  blocking: "border-destructive/40 bg-destructive/5",
  warning: "border-warning/50 bg-warning/5",
  info: "border-border bg-card",
} as const;

const STATUS_ICON = { todo: AlertCircle, in_review: Clock, rejected: XCircle } as const;

export function RequiredActionCard({
  action,
  onNavigate,
}: {
  action: RequiredActionView;
  onNavigate?: () => void;
}) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  const { copy, docLabel } = useActionCopy();
  const { title, body, cta } = copy(action);
  const target = requiredActionTarget(action);
  const Icon = STATUS_ICON[action.status];

  return (
    <div className={cn("rounded-lg border p-3", SEVERITY_STYLE[action.severity])}>
      <div className="flex items-start gap-3">
        <Icon
          className={cn(
            "mt-0.5 h-5 w-5 shrink-0",
            action.severity === "blocking" ? "text-destructive" : action.severity === "warning" ? "text-warning" : "text-muted-foreground"
          )}
          aria-hidden
        />
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-semibold">{title}</p>
            <Badge variant="outline" className="text-[10px]">
              {tx(`store.ra.status.${action.status}`)}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">{body}</p>
          {action.kind === "store_documents_rejected" && action.documents.length > 0 && (
            <ul className="space-y-1 text-sm">
              {action.documents.map((d) => (
                <li key={d.key} className="text-destructive">
                  {d.reason
                    ? tx("store.ra.doc_reason", { doc: docLabel(d.key), reason: d.reason })
                    : docLabel(d.key)}
                </li>
              ))}
            </ul>
          )}
          {action.note && action.kind === "store_rejected" && (
            <p className="text-sm text-destructive">{tx("store.ra.reason", { note: action.note })}</p>
          )}
          {action.note && action.kind === "store_under_review" && (
            <p className="text-xs text-muted-foreground">{tx("store.ra.previous_reason", { note: action.note })}</p>
          )}
          {action.note && action.kind !== "store_rejected" && action.kind !== "store_under_review" && (
            <p className="text-xs text-muted-foreground">{tx("store.ra.reason", { note: action.note })}</p>
          )}
          {target && "href" in target && cta && (
            <Link
              href={target.href}
              onClick={onNavigate}
              className="inline-flex items-center gap-1 pt-1 text-sm font-medium text-primary hover:underline"
            >
              {cta}
              <ArrowUpRight className="h-4 w-4 rtl:-scale-x-100" aria-hidden />
            </Link>
          )}
          {target && "app" in target && (
            <p className="inline-flex items-center gap-1.5 pt-1 text-xs font-medium text-muted-foreground">
              <Smartphone className="h-3.5 w-3.5" aria-hidden />
              {tx("store.ra.open_in_app")}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

export function RequiredActionGroups({
  groups,
  onNavigate,
}: {
  groups: RequiredActionGroup[];
  onNavigate?: () => void;
}) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  return (
    <div className="space-y-5">
      {groups.map((g) => (
        <section key={g.severity} className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground rtl:tracking-normal">
            {tx(`store.ra.groups.${g.severity}`)}
          </h3>
          <div className="space-y-2">
            {g.actions.map((a) => (
              <RequiredActionCard key={a.id} action={a} onNavigate={onNavigate} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
