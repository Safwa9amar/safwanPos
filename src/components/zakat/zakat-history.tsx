"use client";

import { useState } from "react";
import { HandHeart, Trash2 } from "lucide-react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useZakatWrites } from "@/hooks/use-zakat-writes";
import { useCurrency } from "@/hooks/use-currency";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import { toLocaleTag } from "@/lib/money";
import { formatGregorian, formatHijri, yearShare } from "@/lib/zakat";
import type { ZakatAssessment, ZakatOverview } from "@/lib/blink/types/zakat";

type Target = { kind: "assessment" | "payment"; id: string } | null;

interface Props {
  data: ZakatOverview;
  onGive: (assessment: ZakatAssessment) => void;
  onChanged: () => void;
}

export function ZakatHistory({ data, onGive, onChanged }: Props) {
  const { t, language } = useTranslation();
  const { toast } = useToast();
  const { formatCurrency } = useCurrency();
  const [target, setTarget] = useState<Target>(null);
  const [busy, setBusy] = useState(false);
  const writes = useZakatWrites();
  const tag = toLocaleTag(language);

  const years = [...data.assessments].sort((a, b) => b.hawl_date.localeCompare(a.hawl_date));
  const payments = [...data.payments].sort((a, b) => b.paid_at.localeCompare(a.paid_at));

  const confirm = async () => {
    if (!target) return;
    setBusy(true);
    const payment = target.kind === "payment" ? data.payments.find((p) => p.id === target.id) : undefined;
    const result =
      target.kind === "assessment" ? await writes.deleteAssessment(target.id) : await writes.deletePayment(payment ?? { id: target.id, assessment_id: null, amount: 0 }, data);
    setBusy(false);
    setTarget(null);
    if (result.status === "failed") {
      toast({ variant: "destructive", title: t("zakat.deleteFailed"), description: result.error });
      return;
    }
    toast({ title: t("zakat.deleted"), description: result.status === "queued" ? t("reports.savedOfflineDescription") : undefined });
    onChanged();
  };

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>{t("zakat.years")}</CardTitle>
          <CardDescription>{t("zakat.yearsDescription")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {years.length === 0 && <p className="empty-text py-6 text-center text-sm text-muted-foreground">{t("zakat.noYears")}</p>}
          {years.map((y) => {
            const remaining = Math.max(0, y.zakat_due - y.paid);
            const hijri = formatHijri(y.hawl_date, tag);
            return (
              <div key={y.id} className="space-y-2 rounded-lg border p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="font-medium">{formatGregorian(y.hawl_date, tag)}</div>
                    {hijri && <div className="text-xs text-muted-foreground">{hijri}</div>}
                  </div>
                  <div className="flex gap-2">
                    {remaining > 0 && (
                      <Button size="sm" onClick={() => onGive(y)}>
                        <HandHeart className="me-2 h-4 w-4" />
                        {t("zakat.give")}
                      </Button>
                    )}
                    <Button
                      size="icon"
                      variant="ghost"
                      className="text-destructive"
                      aria-label={t("inventory.delete")}
                      onClick={() => setTarget({ kind: "assessment", id: y.id })}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2 text-sm [&>div]:min-w-0 [&>div]:break-words">
                  <div><div className="text-xs text-muted-foreground">{t("zakat.due")}</div>{formatCurrency(y.zakat_due)}</div>
                  <div><div className="text-xs text-muted-foreground">{t("zakat.paid")}</div>{formatCurrency(y.paid)}</div>
                  <div><div className="text-xs text-muted-foreground">{t("zakat.remaining")}</div>{formatCurrency(remaining)}</div>
                </div>
                <Progress value={yearShare(y.paid, y.zakat_due)} className="h-2" />
              </div>
            );
          })}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("zakat.payments")}</CardTitle>
        </CardHeader>
        <CardContent>
          {payments.length === 0 ? (
            <p className="empty-text py-6 text-center text-sm text-muted-foreground">{t("zakat.noPayments")}</p>
          ) : (
            <>
            <ul className="space-y-2 md:hidden">
              {payments.map((p) => (
                <li key={p.id} className="rounded-lg border p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-medium">{formatGregorian(p.paid_at, tag)}</p>
                      <p className="text-xs text-muted-foreground">{t(`zakat.channels.${p.channel}`)}</p>
                      <p className="break-words text-sm">{p.recipient ?? <span className="text-muted-foreground">—</span>}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <span className="whitespace-nowrap font-mono font-semibold tabular-nums">{formatCurrency(p.amount)}</span>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="text-destructive"
                        aria-label={t("inventory.delete")}
                        onClick={() => setTarget({ kind: "payment", id: p.id })}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            <div className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("zakat.paidOn")}</TableHead>
                  <TableHead>{t("zakat.channel")}</TableHead>
                  <TableHead>{t("zakat.recipientColumn")}</TableHead>
                  <TableHead className="text-end">{t("zakat.amount")}</TableHead>
                  <TableHead className="w-12" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {payments.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="whitespace-nowrap">{formatGregorian(p.paid_at, tag)}</TableCell>
                    <TableCell>{t(`zakat.channels.${p.channel}`)}</TableCell>
                    <TableCell>{p.recipient ?? <span className="text-muted-foreground">—</span>}</TableCell>
                    <TableCell className="text-end font-mono">{formatCurrency(p.amount)}</TableCell>
                    <TableCell className="text-end">
                      <Button
                        size="icon"
                        variant="ghost"
                        className="text-destructive"
                        aria-label={t("inventory.delete")}
                        onClick={() => setTarget({ kind: "payment", id: p.id })}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            </div>
            </>
          )}
        </CardContent>
      </Card>

      <AlertDialog open={target !== null} onOpenChange={(o) => !o && setTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("zakat.deleteConfirmTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {target?.kind === "assessment" ? t("zakat.deleteYearDescription") : t("zakat.deletePaymentDescription")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>{t("pos.cancelButton")}</AlertDialogCancel>
            <AlertDialogAction onClick={confirm} disabled={busy}>
              {t("inventory.delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
