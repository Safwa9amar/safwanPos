"use client";

import { plainText } from "@/lib/i18n";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { format, formatDistanceToNowStrict } from "date-fns";
import {
  ArrowLeft, BellRing, ChevronDown, Eye, EyeOff, HandCoins, MessageCircle, MessageSquare, MoreHorizontal,
  Pencil, Phone, Plus, Printer, ShieldCheck, ShoppingCart, StickyNote, Tag, Trash2, User, Wrench, X,
} from "lucide-react";

import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Separator } from "@/components/ui/separator";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { OnlineOnly } from "@/components/offline/online-only";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import { useCurrency } from "@/hooks/use-currency";
import { useRepairWrites, usePendingRepairOpIds, type WriteResult } from "@/hooks/use-repair-writes";
import { cn } from "@/lib/utils";
import { roundMoney } from "@/lib/money";
import { toInternationalPhone } from "@/lib/debt-aging";
import { partRemoval } from "@/lib/offline/repairs-calls";
import { isProvisional, ticketLabel, type RepairDetailWire } from "@/lib/offline/repairs-data";
import { SETTABLE_STATUSES, isOpenStatus, nextStatus } from "@/lib/repairs";
import type { RepairJobDetail } from "@/app/repairs/actions";
import { RepairStatusBadge } from "./status-badge";
import {
  AddPartDialog, CollectDialog, DepositDialog, EditRepairSheet, WarrantyDialog, type StockProduct,
} from "./repair-dialogs";

type Open = null | "part" | "deposit" | "collect" | "warranty" | "edit" | "delete";

export function RepairDetailClient({
  job,
  wire,
  products,
  shopName,
}: {
  job: RepairJobDetail;
  /** The same ticket as stored (what the writes patch). */
  wire: RepairDetailWire;
  products: StockProduct[];
  shopName: string | null;
}) {
  const writes = useRepairWrites();
  const waiting = usePendingRepairOpIds();
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const { toast } = useToast();
  const router = useRouter();
  const [open, setOpen] = useState<Open>(null);
  const [showPasscode, setShowPasscode] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const ticket = ticketLabel(job);
  const provisional = isProvisional(job);
  const isOpen = isOpenStatus(job.status);
  const next = nextStatus(job.status);
  const { totals } = job;

  const run = async (action: () => Promise<WriteResult<object>>, successTitle: string) => {
    setBusy(true);
    const result = await action();
    setBusy(false);
    if (result.success) {
      toast(result.queued ? { title: t("repairs.offline.savedTitle"), description: t("repairs.offline.savedBody") } : { title: successTitle });
    } else {
      toast({ variant: "destructive", title: t("repairs.saveFailed"), description: result.error });
    }
    return !!result.success;
  };

  const readyMessage = t("repairs.readyMessage", {
    name: job.customerName,
    device: job.deviceModel,
    ticket,
    shop: shopName || t("repairs.ourShop"),
    amount: formatCurrency(Math.max(0, totals.balanceDue)),
  });
  const whatsapp = toInternationalPhone(job.customerPhone);
  const smsNumber = job.customerPhone.replace(/[^\d+]/g, "");
  const notify = (url: string) => {
    window.open(url, "_blank", "noopener,noreferrer");
    void writes.markNotified(wire);
  };

  const handleDelete = async () => {
    setBusy(true);
    const result = await writes.deleteTicket(wire);
    setBusy(false);
    if (result.success) {
      toast(result.queued ? { title: t("repairs.offline.savedTitle"), description: t("repairs.offline.savedBody") } : { title: t("repairs.deleteSuccess") });
      router.push("/repairs");
    } else {
      toast({ variant: "destructive", title: t("repairs.deleteFailed"), description: result.error });
      setOpen(null);
    }
  };

  return (
    <div className="p-4 md:p-6 space-y-6">
      {/* Header */}
      {/* Title and actions share a row only when both fit (sidebar included). */}
      <div className="flex flex-col gap-4 2xl:flex-row 2xl:items-start 2xl:justify-between">
        <div className="space-y-1">
          <Link href="/repairs" className="inline-flex items-center text-sm text-muted-foreground hover:underline">
            <ArrowLeft className="me-1 h-4 w-4 rtl:rotate-180" />
            {t("repairs.title")}
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-mono text-3xl font-bold">{ticket}</h1>
            {provisional && <Badge variant="outline" className="border-amber-400 text-amber-700">{t("repairs.offline.provisional")}</Badge>}
            <RepairStatusBadge status={job.status} className="text-sm" />
            {job.boxNumber !== null && <Badge variant="outline">{t("repairs.boxNumber")} {job.boxNumber}</Badge>}
            {job.warrantyOf && (
              <Link href={`/repairs/${job.warrantyOf.id}`}>
                <Badge variant="secondary" className="gap-1">
                  <ShieldCheck className="h-3 w-3" />
                  {t("repairs.warrantyOf", { ticket: ticketLabel(job.warrantyOf) })}
                </Badge>
              </Link>
            )}
          </div>
          {provisional && <p className="text-sm text-amber-700">{t("repairs.offline.provisionalNote")}</p>}
          {wire.partial && <p className="text-sm text-muted-foreground">{t("repairs.offline.partialNote")}</p>}
          <p className="text-muted-foreground">
            {job.deviceModel} · {job.reportedProblem}
          </p>
          <p className="text-sm text-muted-foreground lg:hidden">
            {job.customerName} · <a href={`tel:${smsNumber}`} className="underline-offset-2 hover:underline">{job.customerPhone}</a>
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap 2xl:justify-end [&>*:first-child]:col-span-2">
          {isOpen && next && (
            <Button onClick={() => run(() => writes.setStatus(wire, next), t("repairs.statusChanged"))} disabled={busy}>
              {t("repairs.nextStep", { status: t(`repairs.statuses.${next}`) })}
            </Button>
          )}
          {isOpen && (
            <Button
              variant={job.status === "READY" ? "default" : "outline"}
              onClick={() => setOpen("collect")}
              disabled={busy}
            >
              <HandCoins className="me-2 h-4 w-4" />
              {t("repairs.collect")}
            </Button>
          )}
          {isOpen && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" disabled={busy}>
                  {t("repairs.changeStatus")}
                  <ChevronDown className="ms-2 h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {SETTABLE_STATUSES.filter((s) => s !== job.status).map((status) => (
                  <DropdownMenuItem
                    key={status}
                    className={status === "CANCELLED" ? "text-destructive" : undefined}
                    onSelect={() => run(() => writes.setStatus(wire, status), t("repairs.statusChanged"))}
                  >
                    {status === "CANCELLED" ? t("repairs.cancelJob") : t(`repairs.statuses.${status}`)}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline">
                <BellRing className="me-2 h-4 w-4" />
                {t("repairs.notify")}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <OnlineOnly>
                <DropdownMenuItem disabled={!whatsapp} onSelect={() => notify(`https://wa.me/${whatsapp}?text=${encodeURIComponent(plainText(readyMessage))}`)}>
                  <MessageCircle className="me-2 h-4 w-4" />
                  {t("repairs.notifyWhatsApp")}
                </DropdownMenuItem>
              </OnlineOnly>
              <OnlineOnly>
                <DropdownMenuItem disabled={!smsNumber} onSelect={() => notify(`sms:${smsNumber}?body=${encodeURIComponent(plainText(readyMessage))}`)}>
                  <MessageSquare className="me-2 h-4 w-4" />
                  {t("repairs.notifySms")}
                </DropdownMenuItem>
              </OnlineOnly>
              <DropdownMenuItem asChild disabled={!smsNumber}>
                <a href={`tel:${smsNumber}`}>
                  <Phone className="me-2 h-4 w-4" />
                  {t("repairs.notifyCall")}
                </a>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => run(() => writes.markNotified(wire), t("repairs.offline.notified"))} title={t("repairs.offline.markNotifiedHint")}>
                <BellRing className="me-2 h-4 w-4" />
                {t("repairs.offline.markNotified")}
              </DropdownMenuItem>
              {job.notifiedAt && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
                    {t("repairs.notified", { when: formatDistanceToNowStrict(new Date(job.notifiedAt), { addSuffix: true }) })}
                  </DropdownMenuLabel>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" className="sm:w-10 sm:px-0" aria-label={t("repairs.edit")}>
                <MoreHorizontal className="h-4 w-4" />
                <span className="ms-2 sm:hidden">{t("repairs.more")}</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem asChild>
                <Link href={`/repairs/${job.id}/print?type=ticket`} target="_blank">
                  <Printer className="me-2 h-4 w-4" />
                  {t("repairs.printTicket")}
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href={`/repairs/${job.id}/print?type=label`} target="_blank">
                  <Tag className="me-2 h-4 w-4" />
                  {t("repairs.printLabel")}
                </Link>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setOpen("edit")}>
                <Pencil className="me-2 h-4 w-4" />
                {t("repairs.edit")}
              </DropdownMenuItem>
              <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => setOpen("delete")}>
                <Trash2 className="me-2 h-4 w-4" />
                {t("repairs.delete")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Left column. On a phone it comes after the work itself. */}
        <div className="order-2 space-y-6 lg:order-none">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base"><User className="h-4 w-4" />{t("repairs.customerCard")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              <p className="font-semibold">{job.customerName}</p>
              <p>
                <a href={`tel:${smsNumber}`} className="hover:underline">{job.customerPhone}</a>
              </p>
              {job.customer && (
                <p className={cn(job.customer.balance > 0 ? "text-destructive" : "text-muted-foreground")}>
                  {t("repairs.accountBalance")}: {formatCurrency(job.customer.balance)}
                </p>
              )}
            </CardContent>
            {job.customer && (
              <CardFooter>
                <Button variant="outline" size="sm" asChild className="w-full">
                  <Link href={`/customers/${job.customer.id}`}>{t("repairs.openAccount")}</Link>
                </Button>
              </CardFooter>
            )}
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base"><Wrench className="h-4 w-4" />{t("repairs.deviceCard")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <Detail label={t("repairs.deviceModel")} value={job.deviceModel} />
              <Detail label={t("repairs.imei")} value={job.imei} mono />
              <Detail label={t("repairs.reportedProblem")} value={job.reportedProblem} />
              <Detail label={t("repairs.condition")} value={job.deviceCondition} />
              <Detail label={t("repairs.accessories")} value={job.accessories} />
              {job.passcode && (
                <div>
                  <p className="text-xs text-muted-foreground">{t("repairs.passcode")}</p>
                  <div className="flex items-center gap-2">
                    <span className="font-mono">{showPasscode ? job.passcode : "••••••"}</span>
                    <Button variant="ghost" size="sm" className="h-7 px-2" onClick={() => setShowPasscode((s) => !s)}>
                      {showPasscode ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      <span className="sr-only">{showPasscode ? t("repairs.hidePasscode") : t("repairs.showPasscode")}</span>
                    </Button>
                  </div>
                </div>
              )}
              <Detail label={t("repairs.notes")} value={job.notes} />
              <Detail label={t("repairs.received")} value={format(new Date(job.createdAt), "PPP p")} />
              {job.estimatedCost !== null && (
                <Detail label={t("repairs.estimate")} value={formatCurrency(job.estimatedCost)} />
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base"><ShieldCheck className="h-4 w-4" />{t("repairs.warrantyCard")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {job.warrantyDays <= 0 ? (
                <p className="text-muted-foreground">{t("repairs.noWarranty")}</p>
              ) : job.warranty.until ? (
                <p className={job.warranty.active ? "text-emerald-700 dark:text-emerald-400 font-medium" : "text-muted-foreground"}>
                  {job.warranty.active
                    ? t("repairs.warrantyUntil", { date: format(job.warranty.until, "PPP") })
                    : t("repairs.warrantyExpired", { date: format(job.warranty.until, "PPP") })}
                </p>
              ) : (
                <p className="text-muted-foreground">{t("repairs.warrantyDays")}: {job.warrantyDays}</p>
              )}
              {job.warrantyReturns.length > 0 && (
                <div>
                  <p className="text-xs text-muted-foreground">{t("repairs.warrantyReturns")}</p>
                  {job.warrantyReturns.map((r) => (
                    <Link key={r.id} href={`/repairs/${r.id}`} className="flex items-center gap-2 hover:underline">
                      <span className="font-mono">{ticketLabel(r)}</span>
                      <RepairStatusBadge status={r.status} />
                    </Link>
                  ))}
                </div>
              )}
            </CardContent>
            {job.warranty.active && (
              <CardFooter>
                <Button variant="outline" size="sm" className="w-full" onClick={() => setOpen("warranty")}>
                  {t("repairs.openWarranty")}
                </Button>
              </CardFooter>
            )}
          </Card>
        </div>

        {/* Right columns */}
        <div className="order-1 space-y-6 lg:order-none lg:col-span-2">
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0 pb-3">
              <CardTitle className="text-base">{t("repairs.partsCard")}</CardTitle>
              {isOpen && (
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" asChild>
                    <Link href={`/repairs/purchases?new=1&job=${job.id}`}>
                      <ShoppingCart className="me-1 h-4 w-4" />
                      {t("repairs.buyPart")}
                    </Link>
                  </Button>
                  <Button size="sm" onClick={() => setOpen("part")}>
                    <Plus className="me-1 h-4 w-4" />
                    {t("repairs.addPart")}
                  </Button>
                </div>
              )}
            </CardHeader>
            <CardContent className="space-y-3">
              {wire.partial ? null : job.parts.length === 0 ? (
                <p className="py-4 text-center text-sm text-muted-foreground">{t("repairs.noParts")}</p>
              ) : (
                <div className="divide-y rounded-md border">
                  {job.parts.map((part) => {
                    const store = part.purchaseItem?.purchase.supplier.name;
                    return (
                      <div key={part.id} className="flex items-center gap-3 p-3 text-sm">
                        <div className="min-w-0 flex-1">
                          <p className="font-medium">
                            {part.description}
                            {part.quantity !== 1 && <span className="text-muted-foreground"> × {part.quantity}</span>}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {part.productId ? t("repairs.fromStock") : store ? (
                              <Link href="/repairs/purchases" className="hover:underline">{t("repairs.fromReceipt", { store })}</Link>
                            ) : t("repairs.manual")}
                            {" · "}{t("repairs.unitCost")} {formatCurrency(part.unitCost)}
                          </p>
                        </div>
                        <span className="font-semibold tabular-nums">{formatCurrency(roundMoney(part.quantity * part.unitPrice))}</span>
                        {isOpen && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            aria-label={t("repairs.removePart")}
                            title={partRemoval(part.id, waiting, wire.partial) === "cancel" ? t("repairs.offline.removeWaiting") : partRemoval(part.id, waiting, wire.partial) === "purchase" ? t("repairs.offline.err.partInPurchase") : undefined}
                            disabled={busy || partRemoval(part.id, waiting, wire.partial) === "wait" || partRemoval(part.id, waiting, wire.partial) === "unavailable"}
                            onClick={() => run(() => writes.removePart(wire, part.id, waiting), t("repairs.partRemoved"))}
                          >
                            <X className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
              <div className="space-y-1 text-sm">
                <Line label={t("repairs.partsTotal")} value={formatCurrency(totals.partsPrice)} />
                <Line label={t("repairs.laborCost")} value={formatCurrency(job.laborCost)} />
                {job.discount > 0 && <Line label={t("repairs.discount")} value={`-${formatCurrency(job.discount)}`} />}
                <Separator className="my-2" />
                <Line label={t("repairs.total")} value={formatCurrency(totals.total)} bold />
                <Line
                  label={`${t("repairs.partsCost")} · ${t("repairs.profit")}`}
                  value={`${formatCurrency(totals.partsCost)} · ${formatCurrency(totals.profit)}`}
                  muted
                />
              </div>
              {isOpen && (
                <Button variant="link" size="sm" className="h-auto p-0" onClick={() => setOpen("edit")}>
                  <Pencil className="me-1 h-3 w-3" />
                  {t("repairs.laborCost")} / {t("repairs.discount")}
                </Button>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
              <CardTitle className="text-base">{t("repairs.paymentsCard")}</CardTitle>
              {isOpen && (
                <Button variant="outline" size="sm" onClick={() => setOpen("deposit")}>
                  {t("repairs.addDeposit")}
                </Button>
              )}
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {job.payments.length === 0 ? (
                <p className="text-muted-foreground">{t("repairs.noPayments")}</p>
              ) : (
                <div className="space-y-1">
                  {job.payments.map((p) => (
                    <div key={p.id} className="flex items-start justify-between gap-3">
                      <span>
                        {t(`repairs.kind.${p.kind}`)} · {p.method === "CARD" ? t("repairs.card") : t("repairs.cash")}
                        <span className="text-muted-foreground"> · {format(new Date(p.createdAt), "PP")}{p.cashier?.name ? ` · ${p.cashier.name}` : ""}</span>
                      </span>
                      <span className={cn("tabular-nums", p.kind === "REFUND" && "text-destructive")}>
                        {p.kind === "REFUND" ? "-" : ""}{formatCurrency(p.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              <Separator />
              <Line label={t("repairs.paid")} value={formatCurrency(totals.paid)} />
              {totals.credit > 0 && (
                <Line
                  label={`${t("repairs.leftOnAccount")}${job.dueDate ? ` · ${t("debts.dueOn", { date: format(new Date(job.dueDate), "PP") })}` : ""}`}
                  value={formatCurrency(totals.credit)}
                />
              )}
              {isOpen && (
                totals.balanceDue >= 0
                  ? <Line label={t("repairs.balanceDue")} value={formatCurrency(totals.balanceDue)} bold />
                  // While work is still going on, more parts may be added, so
                  // a deposit ahead of the charges is not yet a refund.
                  : job.status === "READY"
                    ? <Line label={t("repairs.refundDue")} value={formatCurrency(-totals.balanceDue)} bold />
                    : <Line label={t("repairs.depositAhead")} value={formatCurrency(-totals.balanceDue)} muted />
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base"><StickyNote className="h-4 w-4" />{t("repairs.timeline")}</CardTitle>
              <CardDescription className="sr-only">{t("repairs.timeline")}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <form
                className="flex flex-col gap-2 sm:flex-row"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (await run(() => writes.addNote(wire, note), t("repairs.noteAdded"))) setNote("");
                }}
              >
                <Textarea
                  rows={1}
                  maxLength={190}
                  className="min-h-10"
                  placeholder={t("repairs.notePlaceholder")}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
                <Button type="submit" variant="outline" className="sm:self-start" disabled={busy || !note.trim()}>{t("repairs.addNote")}</Button>
              </form>
              <ol className="relative space-y-4 border-s ps-5">
                {job.events.map((event) => (
                  <li key={event.id} className="relative">
                    <span className="absolute -start-[25px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-background bg-primary" />
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <RepairStatusBadge status={event.status} />
                      <span className="text-muted-foreground">
                        {format(new Date(event.createdAt), "PPP p")}
                        {event.by?.name ? ` · ${t("repairs.by", { name: event.by.name })}` : ""}
                      </span>
                    </div>
                    {event.note && <p className="mt-1 text-sm">{event.note}</p>}
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
        </div>
      </div>

      <AddPartDialog open={open === "part"} onOpenChange={(o) => setOpen(o ? "part" : null)} job={wire} products={products} />
      <DepositDialog open={open === "deposit"} onOpenChange={(o) => setOpen(o ? "deposit" : null)} job={wire} />
      {open === "collect" && <CollectDialog open onOpenChange={(o) => setOpen(o ? "collect" : null)} job={job} wire={wire} />}
      <WarrantyDialog open={open === "warranty"} onOpenChange={(o) => setOpen(o ? "warranty" : null)} job={job} wire={wire} />
      <EditRepairSheet open={open === "edit"} onOpenChange={(o) => setOpen(o ? "edit" : null)} job={job} wire={wire} />
      <AlertDialog open={open === "delete"} onOpenChange={(o) => setOpen(o ? "delete" : null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("repairs.deleteConfirmTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("repairs.deleteConfirmDescription")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>{t("repairs.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} disabled={busy}>{t("repairs.delete")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function Detail({ label, value, mono }: { label: string; value: string | null; mono?: boolean }) {
  if (!value) return null;
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("whitespace-pre-wrap", mono && "font-mono")}>{value}</p>
    </div>
  );
}

function Line({ label, value, bold, muted }: { label: string; value: string; bold?: boolean; muted?: boolean }) {
  return (
    <div className={cn("flex justify-between gap-4", bold && "text-base font-semibold", muted && "text-xs text-muted-foreground")}>
      <span className={!bold && !muted ? "text-muted-foreground" : undefined}>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}
