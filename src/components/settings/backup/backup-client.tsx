"use client";

import { trackFeature } from "@/lib/usage";
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, DatabaseBackup, Download, FileJson, Loader2, ShieldCheck, Upload } from "lucide-react";

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useTranslation } from "@/hooks/use-translation";
import {
  BACKUP_SECTIONS,
  backupFileName,
  errorKey,
  looksLikeBackup,
  MAX_UPLOAD_BYTES,
  totalChanges,
  type RestoreReport,
} from "@/lib/backup";

const LAST_KEY = "blink-pos:last-backup";
const nf = (n: number) => n.toLocaleString();
const mb = (bytes: number) => (bytes / 1024 / 1024).toFixed(1);

function readLast(): string | null {
  try {
    return localStorage.getItem(LAST_KEY);
  } catch {
    return null;
  }
}

interface ApiFail {
  status: number;
  body: { code?: string; error?: string; retry_after?: number } | null;
}

export function BackupClient() {
  const { t, language } = useTranslation();
  const [counts, setCounts] = useState<Record<string, number> | null>(null);
  const [last, setLast] = useState<string | null>(null);

  // download
  const [downloading, setDownloading] = useState(false);
  const [received, setReceived] = useState(0);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [freshDone, setFreshDone] = useState(false);

  // restore
  const fileRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<string>("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [busy, setBusy] = useState<"preview" | "restore" | null>(null);
  const [preview, setPreview] = useState<RestoreReport | null>(null);
  const [result, setResult] = useState<RestoreReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pin, setPin] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);

  useEffect(() => {
    setLast(readLast());
    fetch("/api/backup/summary")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => j && setCounts(j.counts))
      .catch(() => {});
  }, []);

  const fmtDate = (iso: string) => {
    try {
      return new Date(iso).toLocaleString(language);
    } catch {
      return iso;
    }
  };

  const download = useCallback(async (): Promise<boolean> => {
    setDownloading(true);
    setReceived(0);
    setDownloadError(null);
    try {
      const res = await fetch("/api/backup/download", { cache: "no-store" });
      if (res.status === 401 || res.status === 423) {
        window.location.href = res.status === 401 ? "/login" : "/lock";
        return false;
      }
      if (!res.ok || !res.body) throw new Error(String(res.status));
      const reader = res.body.getReader();
      const chunks: BlobPart[] = [];
      let n = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value as BlobPart);
        n += value.length;
        setReceived(n);
      }
      const slug = res.headers.get("X-Backup-Store") ?? "store";
      const now = new Date();
      const url = URL.createObjectURL(new Blob(chunks, { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url;
      trackFeature("backup.download");
      a.download = backupFileName(slug, now);
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      try {
        localStorage.setItem(LAST_KEY, now.toISOString());
      } catch {
        /* storage unavailable */
      }
      setLast(now.toISOString());
      return true;
    } catch {
      setDownloadError(t("backup.error.download"));
      return false;
    } finally {
      setDownloading(false);
    }
  }, [t]);

  const call = async (path: string, body: string): Promise<{ ok: true; report: RestoreReport } | { ok: false; fail: ApiFail }> => {
    try {
      const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body });
      const json = await res.json().catch(() => null);
      if (res.ok) return { ok: true, report: json as RestoreReport };
      return { ok: false, fail: { status: res.status, body: json } };
    } catch {
      return { ok: false, fail: { status: 0, body: null } };
    }
  };

  const showFail = (f: ApiFail) => {
    if (f.status === 401) return void (window.location.href = "/login");
    if (f.status === 423) return void (window.location.href = "/lock");
    const key = errorKey(f.status, f.body);
    const mins = f.body?.retry_after ? Math.max(1, Math.ceil(f.body.retry_after / 60)) : 15;
    setError(t(`backup.${key}`, { minutes: mins }));
  };

  const onFile = async (file: File | undefined) => {
    setError(null);
    setPreview(null);
    setResult(null);
    setPin("");
    textRef.current = "";
    setFileName(null);
    if (!file) return;
    if (file.size > MAX_UPLOAD_BYTES) return setError(t("backup.error.too_large", { max: mb(MAX_UPLOAD_BYTES) }));
    const text = await file.text();
    if (!looksLikeBackup(text)) return setError(t("backup.error.invalid_file"));
    textRef.current = text;
    setFileName(file.name);
    setBusy("preview");
    const r = await call("/api/backup/preview", text);
    setBusy(null);
    if (r.ok) setPreview(r.report);
    else {
      showFail(r.fail);
      textRef.current = "";
      setFileName(null);
    }
  };

  const restore = async () => {
    setConfirmOpen(false);
    setError(null);
    setBusy("restore");
    const body = `{"backup":${textRef.current},"pin":${JSON.stringify(pin)},"confirm":true}`;
    const r = await call("/api/backup/restore", body);
    setBusy(null);
    setPin("");
    if (r.ok) {
      setResult(r.report);
      setPreview(null);
      textRef.current = "";
      setFileName(null);
      if (fileRef.current) fileRef.current.value = "";
    } else showFail(r.fail);
  };

  const rows = (r: RestoreReport) =>
    BACKUP_SECTIONS.filter((s) => r.tables[s] && r.tables[s].new + r.tables[s].changed + r.tables[s].unchanged + (r.tables[s].skipped ?? 0) > 0);
  const pinOk = /^\d{4,6}$/.test(pin);
  const canRestore = !!preview && freshDone && pinOk && busy === null && totalChanges(preview.tables) > 0;

  return (
    <div className="space-y-6 p-4 md:p-6">
      <div className="flex items-center gap-3">
        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-primary/10 text-primary">
          <DatabaseBackup className="h-5 w-5" />
        </span>
        <div>
          <h1 className="text-xl font-semibold">{t("backup.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("backup.subtitle")}</p>
        </div>
      </div>

      {/* Download */}
      <Card className="rounded-2xl">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Download className="h-4 w-4" /> {t("backup.download.title")}
          </CardTitle>
          <CardDescription>{t("backup.download.description")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <ul className="grid gap-1 text-sm text-muted-foreground sm:grid-cols-2">
            {(["sales", "customers", "suppliers", "repairs", "finance", "staff", "catalog", "settings"] as const).map((k) => (
              <li key={k} className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" /> {t(`backup.includes.${k}`)}
              </li>
            ))}
          </ul>
          <p className="flex items-start gap-2 text-xs text-muted-foreground">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" /> {t("backup.excludes")}
          </p>
          {counts && (
            <p className="text-sm">
              {t("backup.download.counts", {
                sales: nf(counts.pos_sales ?? 0),
                customers: nf(counts.pos_customers ?? 0),
                products: nf(counts.store_products ?? 0),
              })}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={() => void download()} disabled={downloading}>
              {downloading ? <Loader2 className="animate-spin" /> : <Download />}
              {downloading ? t("backup.download.preparing", { size: mb(received) }) : t("backup.download.button")}
            </Button>
            <span className="text-sm text-muted-foreground">
              {last ? t("backup.download.last", { date: fmtDate(last) }) : t("backup.download.never")}
            </span>
          </div>
          {downloadError && <p className="text-sm text-destructive">{downloadError}</p>}
        </CardContent>
      </Card>

      {/* Restore */}
      <Card className="rounded-2xl">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Upload className="h-4 w-4" /> {t("backup.restore.title")}
          </CardTitle>
          <CardDescription>{t("backup.restore.description")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="backup-file">{t("backup.restore.file")}</Label>
            <div className="flex flex-wrap items-center gap-3">
              <input
                ref={fileRef}
                id="backup-file"
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => void onFile(e.target.files?.[0])}
              />
              <Button variant="outline" onClick={() => fileRef.current?.click()} disabled={busy !== null}>
                {busy === "preview" ? <Loader2 className="animate-spin" /> : <FileJson />}
                {busy === "preview" ? t("backup.restore.checking") : t("backup.restore.choose")}
              </Button>
              <span className="truncate text-sm text-muted-foreground" dir="ltr">
                {fileName ?? t("backup.restore.limit", { max: mb(MAX_UPLOAD_BYTES) })}
              </span>
            </div>
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive" role="alert">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> <span>{error}</span>
            </div>
          )}

          {preview && (
            <div className="space-y-4">
              <h3 className="text-sm font-semibold">{t("backup.preview.title")}</h3>
              <div className="overflow-x-auto rounded-xl border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("backup.preview.table")}</TableHead>
                      <TableHead className="text-end">{t("backup.preview.new")}</TableHead>
                      <TableHead className="text-end">{t("backup.preview.changed")}</TableHead>
                      <TableHead className="text-end">{t("backup.preview.unchanged")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows(preview).map((s) => (
                      <TableRow key={s}>
                        <TableCell>{t(`backup.table.${s}`)}</TableCell>
                        <TableCell className="text-end tabular-nums">{nf(preview.tables[s].new)}</TableCell>
                        <TableCell className="text-end tabular-nums">{nf(preview.tables[s].changed)}</TableCell>
                        <TableCell className="text-end tabular-nums">{nf(preview.tables[s].unchanged)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              {preview.warnings.length > 0 && (
                <ul className="space-y-1 rounded-xl border border-amber-500/40 bg-amber-500/5 p-3 text-sm">
                  {preview.warnings.map((w, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                      {t(`backup.warning.${w.code}`, { count: w.count, table: t(`backup.table.${w.table}`) })}
                    </li>
                  ))}
                </ul>
              )}
              {totalChanges(preview.tables) === 0 && <p className="text-sm text-muted-foreground">{t("backup.preview.nothing")}</p>}

              <div className="space-y-2 rounded-xl border p-3">
                <p className="text-sm font-medium">{t("backup.step.fresh")}</p>
                <p className="text-xs text-muted-foreground">{t("backup.step.fresh_help")}</p>
                <Button
                  variant={freshDone ? "secondary" : "default"}
                  size="sm"
                  disabled={downloading}
                  onClick={async () => {
                    if (await download()) setFreshDone(true);
                  }}
                >
                  {downloading ? <Loader2 className="animate-spin" /> : freshDone ? <CheckCircle2 /> : <Download />}
                  {freshDone ? t("backup.step.fresh_done") : t("backup.step.fresh_button")}
                </Button>
              </div>

              <div className="max-w-xs space-y-2">
                <Label htmlFor="backup-pin">{t("backup.step.pin")}</Label>
                <Input
                  id="backup-pin"
                  dir="ltr"
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={6}
                  placeholder="••••"
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  className="text-center tracking-widest"
                />
              </div>

              <Button variant="destructive" disabled={!canRestore} onClick={() => setConfirmOpen(true)}>
                {busy === "restore" ? <Loader2 className="animate-spin" /> : <Upload />}
                {busy === "restore" ? t("backup.restore.restoring") : t("backup.restore.button")}
              </Button>
              {!freshDone && <p className="text-xs text-muted-foreground">{t("backup.step.fresh_required")}</p>}
            </div>
          )}

          {result && (
            <div className="space-y-3 rounded-xl border border-primary/40 bg-primary/5 p-4" role="status">
              <p className="flex items-center gap-2 font-medium">
                <CheckCircle2 className="h-5 w-5 text-primary" /> {t("backup.result.title")}
              </p>
              <p className="text-sm">{t("backup.result.summary", { added: nf(sum(result, "new")), updated: nf(sum(result, "changed")) })}</p>
              {result.warnings.map((w, i) => (
                <p key={i} className="text-sm text-muted-foreground">
                  {t(`backup.warning.${w.code}`, { count: w.count, table: t(`backup.table.${w.table}`) })}
                </p>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("backup.confirm.title")}</AlertDialogTitle>
            <AlertDialogDescription>{t("backup.confirm.body")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("backup.confirm.cancel")}</AlertDialogCancel>
            <Button variant="destructive" onClick={() => void restore()}>
              {t("backup.confirm.ok")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function sum(r: RestoreReport, k: "new" | "changed") {
  return Object.values(r.tables).reduce((n, x) => n + x[k], 0);
}
