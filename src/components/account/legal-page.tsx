"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Camera, ChevronLeft, MapPin, Search, Users } from "lucide-react";

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Input } from "@/components/ui/input";
import { useTranslation } from "@/hooks/use-translation";

type Tx = (k: string, o?: Record<string, unknown>) => string;

export type LegalKind = "privacy" | "terms" | "usage";

const POLICY_SECTIONS = ["information_we_collect", "how_we_use_data", "data_sharing", "privacy_choices", "security_measures", "policy_updates"];
const TERMS_SECTIONS = ["user_responsibilities", "payment_terms", "liability", "cancellation_policy", "data_privacy"];
const PERMISSIONS = [
  { id: "location", icon: MapPin },
  { id: "photos", icon: Camera },
  { id: "contacts", icon: Users },
] as const;

/** Privacy policy, terms of service or data usage: the app's static copy, in the user's language. */
export function LegalPage({ kind }: { kind: LegalKind }) {
  const { t, i18n } = useTranslation();
  const tx = t as unknown as Tx;
  const [query, setQuery] = useState("");
  const base = kind === "privacy" ? "account.dp.privacy_policy_details" : kind === "terms" ? "account.dp.terms_of_service_details" : "account.dp.data_usage_details";

  const sections = useMemo(() => {
    const ids = kind === "privacy" ? POLICY_SECTIONS : TERMS_SECTIONS;
    const q = query.trim().toLowerCase();
    return ids
      .map((id) => ({
        id,
        title: tx(`${base}.sections.${id}.title`),
        // Only some sections carry a body in the app; the rest are a title only.
        content: i18n.exists(`${base}.sections.${id}.content`) ? tx(`${base}.sections.${id}.content`) : "",
      }))
      .filter((s) => !q || s.title.toLowerCase().includes(q) || s.content.toLowerCase().includes(q));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, query, base, i18n.language]);

  const back = (
    <Link href="/account" className="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground">
      <ChevronLeft className="h-4 w-4 rtl:rotate-180" aria-hidden />
      {tx("account.dp.title")}
    </Link>
  );

  if (kind === "usage") {
    return (
      <div className="mx-auto w-full max-w-2xl space-y-5 p-4 md:p-6">
        {back}
        <div>
          <h1 className="text-2xl font-bold">{tx(`${base}.title`)}</h1>
          <h2 className="mt-3 text-lg font-semibold">{tx(`${base}.heading`)}</h2>
          <p className="text-sm text-muted-foreground">{tx(`${base}.description`)}</p>
        </div>
        <ul className="space-y-3">
          {PERMISSIONS.map(({ id, icon: Icon }) => (
            <li key={id} className="flex items-start gap-3 rounded-2xl border bg-card p-4">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                <Icon className="h-4 w-4" aria-hidden />
              </span>
              <div className="space-y-0.5">
                <p className="font-semibold">{tx(`${base}.permissions.${id}.title`)}</p>
                <p className="text-sm text-muted-foreground">{tx(`${base}.permissions.${id}.description`)}</p>
              </div>
            </li>
          ))}
        </ul>
        <p className="text-center text-xs font-semibold uppercase tracking-wide text-muted-foreground">{tx(`${base}.security_note`)}</p>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-2xl space-y-5 p-4 md:p-6">
      {back}
      <div>
        <h1 className="text-2xl font-bold">{tx(`${base}.title`)}</h1>
        <p className="text-sm text-muted-foreground">{tx(`${base}.last_updated`)}</p>
      </div>

      {kind === "privacy" && (
        <div className="relative">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tx(`${base}.search_placeholder`)}
            aria-label={tx(`${base}.search_placeholder`)}
            className="rounded-full ps-9"
          />
        </div>
      )}

      {sections.length === 0 ? (
        <p className="empty-text py-8 text-center text-sm text-muted-foreground">{tx("account.dp.no_results")}</p>
      ) : (
        <Accordion type="single" collapsible defaultValue={sections[0]?.id} className="overflow-hidden rounded-2xl border bg-card px-4">
          {sections.map((s, i) => (
            <AccordionItem key={s.id} value={s.id}>
              <AccordionTrigger className="text-start font-semibold">
                {kind === "privacy" ? `${i + 1}. ` : ""}
                {s.title}
              </AccordionTrigger>
              {s.content && <AccordionContent className="whitespace-pre-line text-muted-foreground">{s.content}</AccordionContent>}
            </AccordionItem>
          ))}
        </Accordion>
      )}

      {kind === "terms" && <p className="text-sm text-muted-foreground">{tx(`${base}.acknowledgment`)}</p>}
    </div>
  );
}
