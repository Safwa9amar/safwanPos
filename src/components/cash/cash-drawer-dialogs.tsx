"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

import { CashBreakdown, DenominationsCounter, DifferenceLabel, DifferenceText } from "@/components/cash/cash-parts";
import { CashReport } from "@/components/cash/cash-report";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import type { CashDrawer, ClosedReport } from "@/hooks/use-cash-drawer";
import { CASH_REASONS, cashDifference, parseAmount, type CashReason, type CashSummary } from "@/lib/cash-session";

const FormError = ({ message }: { message: string | null }) =>
  message ? (
    <p className="text-sm font-medium text-destructive" role="alert">
      {message}
    </p>
  ) : null;

/** Dialog shell: the till's house style (header, scrolling body, footer buttons), `max-h` for phones. */
function Shell({ open, onClose, title, description, children, footer }: { open: boolean; onClose: () => void; title: string; description?: string; children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="gap-0 p-0 sm:max-w-lg">
        <div className="flex max-h-[min(90dvh,calc(var(--vvh,100dvh)-1rem))] flex-col">
          <DialogHeader className="px-5 pb-3 pt-5 text-start sm:px-6">
            <DialogTitle>{title}</DialogTitle>
            {description && <DialogDescription>{description}</DialogDescription>}
          </DialogHeader>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 pb-4 sm:px-6">{children}</div>
          {footer && <div className="flex flex-wrap justify-end gap-2 border-t px-5 py-3 sm:px-6">{footer}</div>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Open the drawer: opening float (count it with notes and coins if you like) and a note. */
export function OpenDrawerDialog({ drawer }: { drawer: CashDrawer }) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const open = drawer.dialog === "open";
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setAmount("");
      setNote("");
      setError(null);
    }
  }, [open]);

  const close = () => drawer.setDialog(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const value = amount.trim() === "" ? 0 : parseAmount(amount);
    if (value === null || value < 0) return setError(t("cash.error.float"));
    setError(null);
    setBusy(true);
    const res = await drawer.open({ openingFloat: value, note });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    toast({ title: t(res.adopted ? "cash.open.adopted" : "cash.open.done") });
    close();
  };

  return (
    <Shell
      open={open}
      onClose={close}
      title={t("cash.open.title")}
      description={t("cash.open.description")}
      footer={
        <>
          <Button type="button" variant="ghost" onClick={close}>{t("cash.cancel")}</Button>
          <Button type="submit" form="cash-open-form" disabled={busy}>
            {busy && <Loader2 className="me-2 h-4 w-4 animate-spin" aria-hidden />}
            {t("cash.open.confirm")}
          </Button>
        </>
      }
    >
      <form id="cash-open-form" onSubmit={submit} className="space-y-4" noValidate>
        <div className="space-y-2">
          <Label htmlFor="cash-float">{t("cash.open.float")}</Label>
          <Input id="cash-float" type="text" inputMode="decimal" dir="ltr" autoFocus placeholder="0.00" className="h-12 text-center text-xl font-bold tabular-nums" value={amount} onChange={(e) => setAmount(e.target.value)} aria-invalid={!!error} />
          <p className="text-xs text-muted-foreground">{t("cash.open.floatHelp")}</p>
        </div>
        <DenominationsCounter onTotal={(total) => setAmount(total > 0 ? String(total) : "")} />
        <div className="space-y-2">
          <Label htmlFor="cash-open-note">{t("cash.note")}</Label>
          <Textarea id="cash-open-note" maxLength={300} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <FormError message={error} />
      </form>
    </Shell>
  );
}

/** Cash in (change, owner's money...) or cash out (supplier, expense...) of the open drawer. */
export function MovementDialog({ drawer }: { drawer: CashDrawer }) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const kind = drawer.dialog === "in" ? "in" : drawer.dialog === "out" ? "out" : null;
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState<CashReason>("change");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (kind) {
      setAmount("");
      setReason(kind === "in" ? "change" : "supplier");
      setNote("");
      setError(null);
    }
  }, [kind]);

  const close = () => drawer.setDialog(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!kind) return;
    const value = parseAmount(amount);
    if (value === null || value <= 0) return setError(t("cash.error.amount"));
    setError(null);
    setBusy(true);
    const res = await drawer.addMovement({ kind, amount: value, reason, note });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    toast({ title: t(kind === "in" ? "cash.move.savedIn" : "cash.move.savedOut") });
    close();
  };

  return (
    <Shell
      open={kind !== null}
      onClose={close}
      title={t(kind === "out" ? "cash.move.titleOut" : "cash.move.titleIn")}
      description={t(kind === "out" ? "cash.move.descriptionOut" : "cash.move.descriptionIn")}
      footer={
        <>
          <Button type="button" variant="ghost" onClick={close}>{t("cash.cancel")}</Button>
          <Button type="submit" form="cash-move-form" disabled={busy}>
            {busy && <Loader2 className="me-2 h-4 w-4 animate-spin" aria-hidden />}
            {t(kind === "out" ? "cash.move.confirmOut" : "cash.move.confirmIn")}
          </Button>
        </>
      }
    >
      <form id="cash-move-form" onSubmit={submit} className="space-y-4" noValidate>
        <div className="space-y-2">
          <Label htmlFor="cash-move-amount">{t("cash.move.amount")}</Label>
          <Input id="cash-move-amount" type="text" inputMode="decimal" dir="ltr" autoFocus placeholder="0.00" className="h-12 text-center text-xl font-bold tabular-nums" value={amount} onChange={(e) => setAmount(e.target.value)} aria-invalid={!!error} />
        </div>
        <div className="space-y-2">
          <Label>{t("cash.move.reason")}</Label>
          <Select value={reason} onValueChange={(v) => setReason(v as CashReason)}>
            <SelectTrigger aria-label={t("cash.move.reason")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CASH_REASONS.map((r) => (
                <SelectItem key={r} value={r}>{t(`cash.reason.${r}`)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="cash-move-note">{t("cash.note")}</Label>
          <Textarea id="cash-move-note" maxLength={300} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <FormError message={error} />
      </form>
    </Shell>
  );
}

/** Close the drawer: the breakdown, the cash counted, the difference; then the end-of-day report stays on screen until Done. */
export function CloseDrawerDialog({ drawer }: { drawer: CashDrawer }) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const open = drawer.dialog === "close";
  const [summary, setSummary] = useState<CashSummary | null>(null);
  const [counted, setCounted] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<ClosedReport | null>(null);
  const { summaryNow } = drawer;

  useEffect(() => {
    if (!open) return;
    setCounted("");
    setNote("");
    setError(null);
    setReport(null);
    setSummary(null);
    void summaryNow().then(setSummary);
  }, [open, summaryNow]);

  const done = () => {
    setReport(null);
    drawer.setDialog(null);
  };
  const countedValue = parseAmount(counted);
  const difference = summary && countedValue !== null ? cashDifference(countedValue, summary.expected_cash) : null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (countedValue === null || countedValue < 0) return setError(t("cash.error.counted"));
    setError(null);
    setBusy(true);
    const res = await drawer.close({ countedCash: countedValue, note });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    toast({ title: t("cash.close.done") });
    setReport(res.report);
  };

  if (report) {
    return (
      <Shell open={open} onClose={done} title={t("cash.report.title")} description={t("cash.report.description")}>
        <CashReport session={report.session} summary={report.summary} movements={report.movements} till={report.till} actions={<Button type="button" onClick={done}>{t("cash.report.done")}</Button>} />
      </Shell>
    );
  }

  return (
    <Shell
      open={open}
      onClose={done}
      title={t("cash.close.title")}
      description={t("cash.close.description")}
      footer={
        <>
          <Button type="button" variant="ghost" onClick={done}>{t("cash.cancel")}</Button>
          <Button type="submit" form="cash-close-form" disabled={busy || !summary}>
            {busy && <Loader2 className="me-2 h-4 w-4 animate-spin" aria-hidden />}
            {t("cash.close.confirm")}
          </Button>
        </>
      }
    >
      {summary ? <CashBreakdown summary={summary} /> : <div className="flex justify-center p-6"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>}
      <form id="cash-close-form" onSubmit={submit} className="space-y-4" noValidate>
        <div className="space-y-2">
          <Label htmlFor="cash-counted">{t("cash.close.counted")}</Label>
          <Input id="cash-counted" type="text" inputMode="decimal" dir="ltr" autoFocus placeholder="0.00" className="h-12 text-center text-xl font-bold tabular-nums" value={counted} onChange={(e) => setCounted(e.target.value)} aria-invalid={!!error} />
        </div>
        <DenominationsCounter onTotal={(total) => setCounted(total > 0 ? String(total) : "")} />
        {difference !== null && (
          <div className="badge-pop flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3" role="status">
            <div className="flex flex-col">
              <span className="text-sm text-muted-foreground">{t("cash.row.difference")}</span>
              <DifferenceLabel difference={difference} />
            </div>
            <DifferenceText difference={difference} className="text-2xl" />
          </div>
        )}
        <div className="space-y-2">
          <Label htmlFor="cash-close-note">{t("cash.note")}</Label>
          <Textarea id="cash-close-note" maxLength={300} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <FormError message={error} />
      </form>
    </Shell>
  );
}
