"use client";

import { ExternalLink, Phone, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { fieldLabel, formatPeekValue } from "@/components/search/search-format";
import { secondaryFor } from "@/components/search/palette-model";
import { peekRecord } from "@/app/search/actions";
import { useTranslation } from "@/hooks/use-translation";
import type { PeekResponse, SearchKind } from "@/lib/blink/types/search";
import { cn } from "@/lib/utils";

type Loaded = { key: string; data: PeekResponse | null };

/** Side panel (end side, so it mirrors in RTL; below the list on phones) with a record's key fields. */
export function RecordPeek({
  kind,
  id,
  onClose,
  onOpen,
}: {
  kind: SearchKind;
  id: string;
  onClose: () => void;
  /** Navigate to a route (records the visit and closes the palette). */
  onOpen: (href: string) => void;
}) {
  const { t, i18n, language } = useTranslation();
  const key = `${kind}:${id}`;
  const cache = useRef(new Map<string, PeekResponse | null>());
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    if (cache.current.has(key)) {
      setLoaded({ key, data: cache.current.get(key) ?? null });
      return;
    }
    let live = true;
    peekRecord(kind, id).then((data) => {
      cache.current.set(key, data);
      if (live) setLoaded({ key, data });
    });
    return () => {
      live = false;
    };
  }, [kind, id, key]);

  const tt = t as unknown as (k: string, o?: Record<string, unknown>) => string;
  const has = (k: string) => i18n.exists(k);
  const loading = loaded?.key !== key;
  const data = loading ? null : loaded.data;
  const secondary = data ? secondaryFor({ kind, id, actions: data.actions, href: data.href }) : undefined;

  return (
    <aside
      role="complementary"
      aria-label={tt(`search.kind.${kind}`)}
      className="flex min-h-0 max-h-[48%] flex-col border-t bg-card md:max-h-none md:w-[22rem] md:shrink-0 md:border-s md:border-t-0"
    >
      <header className="flex items-start justify-between gap-3 border-b px-4 py-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{tt(`search.kind.${kind}`)}</p>
          <h2 className="truncate text-sm font-semibold" dir="auto">
            {data?.title ?? "…"}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={tt("search.close")}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {loading ? (
          <div className="space-y-2.5" aria-busy="true" aria-label={tt("search.peek_loading")}>
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-8 animate-pulse rounded-xl bg-muted" />
            ))}
          </div>
        ) : !data ? (
          <p className="empty-text py-8 text-center text-sm text-muted-foreground">{tt("search.peek_unavailable")}</p>
        ) : (
          <dl className="divide-y">
            {data.image && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={data.image} alt="" className="mb-3 h-24 w-24 rounded-2xl border object-cover" />
            )}
            {data.fields.map((f, i) => {
              const v = formatPeekValue(f, language, tt, has);
              return (
                <div key={`${f.label_key}-${i}`} className="flex items-start justify-between gap-4 py-2 text-[13px]">
                  <dt className="shrink-0 text-muted-foreground">{fieldLabel(tt, has, f.label_key)}</dt>
                  <dd className="min-w-0 break-words text-end font-medium" dir={v.ltr ? "ltr" : "auto"}>
                    {v.tel ? (
                      <a href={v.tel} className="inline-flex items-center gap-1 text-primary hover:underline">
                        <Phone className="h-3 w-3" />
                        {v.text}
                      </a>
                    ) : v.chip ? (
                      <span className="inline-flex rounded-full bg-accent px-2.5 py-0.5 text-xs font-semibold text-accent-foreground">
                        {v.text}
                      </span>
                    ) : (
                      v.text
                    )}
                  </dd>
                </div>
              );
            })}
          </dl>
        )}
      </div>

      {data && (
        <footer className="flex flex-wrap items-center gap-2 border-t px-4 py-3">
          <button
            type="button"
            onClick={() => onOpen(data.href)}
            className="inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-2 text-[13px] font-semibold text-primary-foreground transition hover:bg-primary-hover"
          >
            {tt("search.open")}
            <ExternalLink className="h-3.5 w-3.5 rtl:-scale-x-100" />
          </button>
          {secondary && (
            <button
              type="button"
              onClick={() => onOpen(secondary.href)}
              className={cn(
                "inline-flex items-center rounded-full border bg-card px-4 py-2 text-[13px] font-semibold transition",
                "hover:border-primary/40 hover:text-primary"
              )}
            >
              {tt(`search.secondary.${secondary.id}`)}
            </button>
          )}
        </footer>
      )}
    </aside>
  );
}
