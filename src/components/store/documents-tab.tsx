"use client";

import { useRef, useState } from "react";
import { AlertCircle, CheckCircle2, Clock, ExternalLink, FileUp, Loader2, XCircle } from "lucide-react";

import { saveStoreDocuments, uploadStoreDocument, type DocumentChanges } from "@/app/account/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import { compressImage } from "@/lib/compress-image";
import type { ApiMerchantStore, DocKey, DocStatus } from "@/lib/blink/types/store";
import { cn } from "@/lib/utils";

type Tx = (k: string, o?: Record<string, unknown>) => string;

const DOCS: { key: DocKey; label: string; field: "commercial_register_front_url" | "commercial_register_back_url" | "nif" | "nis"; scan: boolean }[] = [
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

/** The server's cap is 8 MB; server actions here carry 5 MB of base64, so a PDF may be about 3 MB. */
const MAX_PDF_BYTES = 3 * 1024 * 1024;

const readDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error("The file could not be read."));
    r.readAsDataURL(file);
  });

/** A scan chosen but not saved yet. */
interface PickedScan {
  name: string;
  dataUrl: string;
}

const textOf = (docs: Record<string, unknown>, field: string): string => {
  const v = docs[field];
  return typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "";
};

/**
 * Blink's verdict on each required document (commercial register front / back, NIF, NIS), with the
 * app's upload flow: pick a scan or type the number, save, and the new value waits for Blink's check
 * again (verified only ever comes from Blink staff).
 */
export function DocumentsTab({ store: storeProp }: { store: ApiMerchantStore }) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  const { toast } = useToast();
  const [store, setStore] = useState(storeProp);
  const [seenProp, setSeenProp] = useState(storeProp);
  const docs = (store.documents ?? {}) as Record<string, unknown>;
  const [numbers, setNumbers] = useState({ nif: textOf(docs, "nif"), nis: textOf(docs, "nis") });
  const [picked, setPicked] = useState<Partial<Record<DocKey, PickedScan>>>({});
  const [busy, setBusy] = useState<DocKey | "save" | null>(null);
  const refs = useRef<Partial<Record<DocKey, HTMLInputElement | null>>>({});

  // The page reloaded the store (retry / resubmit): follow it.
  if (seenProp !== storeProp) {
    setSeenProp(storeProp);
    setStore(storeProp);
    const d = (storeProp.documents ?? {}) as Record<string, unknown>;
    setNumbers({ nif: textOf(d, "nif"), nis: textOf(d, "nis") });
    setPicked({});
  }

  const status = store.documents_status;
  const savedNumber = (k: "nif" | "nis") => textOf(docs, k);
  const numberChanged = (k: "nif" | "nis") => numbers[k].trim() !== savedNumber(k);
  const dirty = Object.keys(picked).length > 0 || numberChanged("nif") || numberChanged("nis");

  const rejected = DOCS.filter((d) => status[d.key].status === "rejected").length;
  const pending = DOCS.some((d) => status[d.key].status === "pending");
  const banner = status.all_verified
    ? { tone: "ok", title: tx("store.docsui.banner.verified_title"), sub: tx("store.docsui.banner.verified_sub") }
    : rejected > 0
      ? { tone: "bad", title: tx("store.docsui.banner.rejected_title", { count: rejected }), sub: tx("store.docsui.banner.rejected_sub") }
      : pending
        ? { tone: "wait", title: tx("store.docsui.banner.pending_title"), sub: tx("store.docsui.banner.pending_sub") }
        : { tone: "todo", title: tx("store.docs.title"), sub: tx("store.docsui.banner.missing_sub") };

  const onPick = async (key: DocKey, file: File | undefined) => {
    if (!file) return;
    setBusy(key);
    try {
      const isPdf = file.type === "application/pdf";
      if (isPdf && file.size > MAX_PDF_BYTES) throw new Error(tx("account.docs.too_large"));
      if (!isPdf && !file.type.startsWith("image/")) throw new Error(tx("account.docs.unsupported"));
      const dataUrl = isPdf ? await readDataUrl(file) : await compressImage(file, 1800, 0.85);
      setPicked((p) => ({ ...p, [key]: { name: file.name, dataUrl } }));
    } catch (e) {
      toast({ variant: "destructive", title: tx("account.docs.pick_failed"), description: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy(null);
      const input = refs.current[key];
      if (input) input.value = "";
    }
  };

  const onSave = async () => {
    setBusy("save");
    try {
      const changes: DocumentChanges = {};
      for (const d of DOCS) {
        if (d.scan) {
          const scan = picked[d.key];
          if (!scan) continue;
          const up = await uploadStoreDocument(scan.dataUrl);
          if ("error" in up) throw new Error(up.error);
          if (d.field === "commercial_register_front_url" || d.field === "commercial_register_back_url") changes[d.field] = up.url;
        } else if (d.field === "nif" || d.field === "nis") {
          if (numberChanged(d.field) && numbers[d.field].trim()) changes[d.field] = numbers[d.field].trim();
        }
      }
      if (Object.keys(changes).length === 0) return;
      const res = await saveStoreDocuments(changes);
      if ("error" in res) throw new Error(res.error);
      const d = (res.store.documents ?? {}) as Record<string, unknown>;
      setStore(res.store);
      setNumbers({ nif: textOf(d, "nif"), nis: textOf(d, "nis") });
      setPicked({});
      toast({ title: tx("account.docs.saved_title"), description: tx("account.docs.saved_body") });
    } catch (e) {
      toast({ variant: "destructive", title: tx("account.docs.save_failed"), description: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy(null);
    }
  };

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
            const unsaved = d.scan ? !!picked[d.key] : numberChanged(d.field as "nif" | "nis");
            const Icon = unsaved ? FileUp : ICON[st.status];
            const saved = textOf(docs, d.field);
            const uploading = busy === d.key;
            const ctaKey = st.status === "rejected" ? (d.scan ? "store.docsui.cta.upload_new" : "store.docsui.cta.correct") : null;
            return (
              <div key={d.key} className="flex items-start gap-3 p-4">
                <Icon
                  className={cn(
                    "mt-0.5 h-5 w-5 shrink-0",
                    unsaved && "text-primary",
                    !unsaved && st.status === "verified" && "text-success",
                    !unsaved && st.status === "rejected" && "text-destructive",
                    !unsaved && st.status === "pending" && "text-warning",
                    !unsaved && st.status === "missing" && "text-muted-foreground"
                  )}
                  aria-hidden
                />
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium">{tx(`store.ra.docs.${d.label}`)}</p>
                    <Badge variant={!unsaved && st.status === "rejected" ? "destructive" : "outline"} className="text-[10px]">
                      {unsaved ? tx("store.docsui.status.unsaved") : tx(`store.docsui.status.${STATUS_KEY[st.status]}`)}
                    </Badge>
                  </div>

                  {st.status === "rejected" && st.reason && (
                    <p className="text-sm text-destructive">{tx("store.ra.reason", { note: st.reason })}</p>
                  )}

                  {d.scan ? (
                    <div className="flex flex-wrap items-center gap-3">
                      {saved ? (
                        <a
                          href={saved}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-sm text-primary hover:underline"
                        >
                          {tx("store.docs.view_file")}
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                        </a>
                      ) : (
                        !picked[d.key] && <p className="text-sm text-muted-foreground">{tx("store.docs.not_provided")}</p>
                      )}
                      {picked[d.key] && (
                        <span className="max-w-[16rem] truncate text-sm text-muted-foreground" dir="ltr">
                          {picked[d.key]!.name}
                        </span>
                      )}
                      <input
                        ref={(el) => {
                          refs.current[d.key] = el;
                        }}
                        type="file"
                        accept="image/jpeg,image/png,image/webp,application/pdf"
                        className="sr-only"
                        onChange={(e) => void onPick(d.key, e.target.files?.[0])}
                      />
                      <Button
                        type="button"
                        variant={st.status === "rejected" ? "default" : "outline"}
                        size="sm"
                        disabled={busy !== null}
                        onClick={() => refs.current[d.key]?.click()}
                      >
                        {uploading ? <Loader2 className="animate-spin" /> : <FileUp />}
                        {ctaKey ? tx(ctaKey) : saved || picked[d.key] ? tx("account.docs.replace") : tx("account.docs.choose_file")}
                      </Button>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <Input
                        value={numbers[d.field as "nif" | "nis"]}
                        onChange={(e) => setNumbers((n) => ({ ...n, [d.field]: e.target.value }))}
                        placeholder={tx(`account.docs.${d.field}_placeholder`)}
                        aria-label={tx(`store.ra.docs.${d.label}`)}
                        maxLength={60}
                        dir="ltr"
                        className="max-w-xs text-start"
                        autoComplete="off"
                      />
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">{tx("account.docs.review_hint")}</p>
        <Button type="button" onClick={() => void onSave()} disabled={!dirty || busy !== null}>
          {busy === "save" && <Loader2 className="animate-spin" />}
          {tx("account.docs.save")}
        </Button>
      </div>
    </div>
  );
}
