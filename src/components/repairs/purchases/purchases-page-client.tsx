"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { format, isSameMonth } from "date-fns";
import { Camera, ImageIcon, Link2, Loader2, PackageOpen, Plus, Receipt, Search, Trash2, Wallet } from "lucide-react";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { getPartPurchases, getReceiptImage } from "@/app/repairs/purchases/actions";
import { NotSavedYet } from "@/components/offline/saved-data-note";
import { SavedNote as SavedDataNote } from "@/components/services/saved-note";
import { OnlineOnly } from "@/components/offline/online-only";
import { useRepairWrites } from "@/hooks/use-repair-writes";
import { useSnapshot } from "@/hooks/use-snapshot";
import { useTranslation } from "@/hooks/use-translation";
import { useCurrency } from "@/hooks/use-currency";
import { useToast } from "@/hooks/use-toast";
import { canAssignItem } from "@/lib/offline/repairs-calls";
import { REPAIRS_MIN_ROLE, REPAIRS_PURCHASES_KEY, ticketLabel, toPurchasesWire, type PurchasesWire } from "@/lib/offline/repairs-data";
import { ensureOk } from "@/lib/offline/snapshots";
import { roundMoney, sumMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { PurchaseSheet } from "./purchase-sheet";

type PartPurchaseList = PurchasesWire;
type Purchase = PartPurchaseList["purchases"][number];
type PurchaseItem = Purchase["items"][number];

/** Thin page: the purchases come from the `repairs.purchases` snapshot (the last 200, with the stores and open tickets). */
export function PurchasesPageClient() {
  const snap = useSnapshot<PurchasesWire>(REPAIRS_PURCHASES_KEY, async () => toPurchasesWire(ensureOk(await getPartPurchases())), { minRole: REPAIRS_MIN_ROLE });
  if (snap.loading) {
    return (
      <div className="flex justify-center p-10">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden />
      </div>
    );
  }
  if (!snap.data) return <div className="p-4 md:p-6">{snap.error ? <p className="text-destructive">{snap.error}</p> : <NotSavedYet onRetry={() => void snap.refresh()} />}</div>;
  return (
    <>
      <SavedDataNote savedAt={snap.savedAt} fromCache={snap.fromCache} className="mx-4 mt-4 md:mx-6" />
      <PurchasesView data={snap.data} />
    </>
  );
}

function PurchasesView({ data }: { data: PartPurchaseList }) {
  const writes = useRepairWrites();
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const { toast } = useToast();
  const router = useRouter();
  const searchParams = useSearchParams();

  const [query, setQuery] = useState("");
  // `?new=1&job=<id>` is how a job page asks for "buy a part for this job".
  const [sheet, setSheet] = useState<{ open: boolean; scan: boolean; jobId?: string }>(() => {
    if (searchParams.get("new") !== "1") return { open: false, scan: false };
    const jobId = searchParams.get("job") ?? undefined;
    return {
      open: true,
      scan: searchParams.get("scan") === "1",
      jobId: data.openJobs.some((j) => j.id === jobId) ? jobId : undefined,
    };
  });
  const [assigning, setAssigning] = useState<{ purchase: Purchase; item: PurchaseItem } | null>(null);
  const [photoFor, setPhotoFor] = useState<Purchase | null>(null);
  const [deleting, setDeleting] = useState<Purchase | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Drop the query so a refresh does not reopen the sheet.
  useEffect(() => {
    if (searchParams.get("new") === "1") router.replace("/repairs/purchases", { scroll: false });
  }, [searchParams, router]);

  const now = new Date();
  const spentThisMonth = sumMoney(
    data.purchases.filter((p) => isSameMonth(new Date(p.purchaseDate), now)).map((p) => p.totalAmount)
  );
  const unpaidTotal = sumMoney(data.purchases.map((p) => Math.max(0, p.totalAmount - p.amountPaid)));
  const unfittedCount = data.purchases.reduce(
    (count, p) => count + p.items.filter((i) => !i.repairPart).length,
    0
  );

  const purchases = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return data.purchases;
    return data.purchases.filter(
      (p) =>
        p.supplier.name.toLowerCase().includes(q) ||
        (p.receiptNumber ?? "").toLowerCase().includes(q) ||
        p.items.some(
          (i) =>
            i.description.toLowerCase().includes(q) ||
            (i.repairPart && ticketLabel(i.repairPart.job).toLowerCase().includes(q))
        )
    );
  }, [data.purchases, query]);

  const handleDelete = async () => {
    if (!deleting) return;
    setIsDeleting(true);
    const result = await writes.deletePurchase(deleting);
    setIsDeleting(false);
    if (!result.success) {
      toast({ variant: "destructive", title: t("repairPurchases.deleteFailed"), description: result.error });
    } else {
      toast(result.queued ? { title: t("repairs.offline.savedTitle"), description: t("repairs.offline.savedBody") } : { title: t("repairPurchases.deleted") });
    }
    setDeleting(null);
  };

  return (
    <div className="p-4 md:p-6 space-y-6">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 [&>*:last-child]:col-span-2 sm:[&>*:last-child]:col-span-1">
        <SummaryCard
          icon={<Receipt className="h-4 w-4 text-muted-foreground" />}
          title={t("repairPurchases.spentThisMonth")}
          value={formatCurrency(spentThisMonth)}
        />
        <SummaryCard
          icon={<Wallet className="h-4 w-4 text-muted-foreground" />}
          title={t("repairPurchases.unpaidToStores")}
          value={formatCurrency(unpaidTotal)}
          valueClassName={unpaidTotal > 0 ? "text-destructive" : undefined}
          action={
            unpaidTotal > 0 ? (
              <Link href="/debts" className="text-xs text-primary hover:underline">
                {t("repairPurchases.seeDebts")}
              </Link>
            ) : null
          }
        />
        <SummaryCard
          icon={<PackageOpen className="h-4 w-4 text-muted-foreground" />}
          title={t("repairPurchases.unfittedItems")}
          value={String(unfittedCount)}
        />
      </div>

      <Card>
        <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between space-y-0">
          <div>
            <CardTitle>{t("repairPurchases.title")}</CardTitle>
            <CardDescription>{t("repairPurchases.description")}</CardDescription>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:flex">
            <OnlineOnly>
              <Button onClick={() => setSheet({ open: true, scan: true })}>
                <Camera className="me-2 h-4 w-4" />
                {t("repairPurchases.scanReceipt")}
              </Button>
            </OnlineOnly>
            <Button variant="outline" onClick={() => setSheet({ open: true, scan: false })}>
              <Plus className="me-2 h-4 w-4" />
              {t("repairPurchases.addPurchase")}
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="relative sm:max-w-xs">
            <Search className="absolute start-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              className="ps-8"
              placeholder={t("repairPurchases.search")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          {purchases.length === 0 ? (
            <p className="py-12 text-center text-muted-foreground">
              {data.purchases.length === 0 ? t("repairPurchases.empty") : t("repairPurchases.noMatches")}
            </p>
          ) : (
            <div className="space-y-3">
              {purchases.map((p) => {
                const unpaid = roundMoney(p.totalAmount - p.amountPaid);
                return (
                  <div key={p.id} className="rounded-lg border p-4 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <Link href={`/suppliers/${p.supplier.id}`} className="font-semibold hover:underline">
                          {p.supplier.name}
                        </Link>
                        <p className="text-sm text-muted-foreground">
                          {format(new Date(p.purchaseDate), "PP")}
                          {p.receiptNumber && ` · ${t("repairPurchases.receiptNo", { number: p.receiptNumber })}`}
                          {p.createdBy?.name && ` · ${p.createdBy.name}`}
                        </p>
                      </div>
                      <div className="text-end">
                        <p className="font-bold tabular-nums">{formatCurrency(p.totalAmount)}</p>
                        {unpaid > 0 ? (
                          <Badge variant="destructive">{t("repairPurchases.unpaidBadge", { amount: formatCurrency(unpaid) })}</Badge>
                        ) : (
                          <Badge variant="outline">{t("repairPurchases.paidBadge")}</Badge>
                        )}
                      </div>
                    </div>

                    <ul className="divide-y text-sm">
                      {p.items.map((item) => (
                        <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                          <span>
                            {item.description}
                            <span className="text-muted-foreground"> × {item.quantity} · {formatCurrency(item.unitCost)}</span>
                          </span>
                          {item.repairPart ? (
                            <Link
                              href={`/repairs/${item.repairPart.job.id}`}
                              className="inline-flex items-center gap-1 text-primary hover:underline"
                            >
                              <Link2 className="h-3.5 w-3.5" />
                              {t("repairPurchases.fittedTo", {
                                ticket: ticketLabel(item.repairPart.job),
                              })}
                            </Link>
                          ) : (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={data.openJobs.length === 0 || !canAssignItem(item.id)}
                              title={canAssignItem(item.id) ? undefined : t("repairs.offline.assignWait")}
                              onClick={() => setAssigning({ purchase: p, item })}
                            >
                              {t("repairPurchases.assignToJob")}
                            </Button>
                          )}
                        </li>
                      ))}
                    </ul>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm text-muted-foreground">
                        {t("repairPurchases.paidOf", {
                          paid: formatCurrency(p.amountPaid),
                          total: formatCurrency(p.totalAmount),
                        })}
                      </p>
                      <div className="flex gap-2">
                        {p.receiptImage && (
                          <OnlineOnly inline>
                            <Button size="sm" variant="ghost" onClick={() => setPhotoFor(p)}>
                              <ImageIcon className="me-1 h-4 w-4" />
                              {t("repairPurchases.viewPhoto")}
                            </Button>
                          </OnlineOnly>
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-destructive hover:text-destructive"
                          onClick={() => setDeleting(p)}
                        >
                          <Trash2 className="me-1 h-4 w-4" />
                          {t("repairPurchases.delete")}
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <PurchaseSheet
        key={`${sheet.jobId ?? ""}-${sheet.open}`}
        isOpen={sheet.open}
        onOpenChange={(open) => setSheet((s) => ({ ...s, open }))}
        stores={data.stores}
        openJobs={data.openJobs}
        initialJobId={sheet.jobId}
        startWithScan={sheet.scan}
      />

      {assigning && (
        <AssignDialog
          purchase={assigning.purchase}
          item={assigning.item}
          openJobs={data.openJobs}
          onClose={() => setAssigning(null)}
        />
      )}

      <PhotoDialog purchase={photoFor} onClose={() => setPhotoFor(null)} />

      <AlertDialog open={deleting !== null} onOpenChange={(open) => { if (!open) setDeleting(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("repairPurchases.deleteTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("repairPurchases.deleteDescription")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>{t("pos.cancelButton")}</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} disabled={isDeleting}>
              {isDeleting && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
              {t("repairPurchases.delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function AssignDialog({
  purchase,
  item,
  openJobs,
  onClose,
}: {
  purchase: Purchase;
  item: PurchaseItem;
  openJobs: PartPurchaseList["openJobs"];
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { formatCurrency } = useCurrency();
  const writes = useRepairWrites();
  const [jobId, setJobId] = useState("");
  const [price, setPrice] = useState(String(item.unitCost));
  const [isSaving, setIsSaving] = useState(false);

  const handleAssign = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!jobId) return;
    setIsSaving(true);
    const result = await writes.assignItem(purchase, item, jobId, Number(price) || 0);
    setIsSaving(false);
    if (!result.success) {
      toast({ variant: "destructive", title: t("repairPurchases.assignFailed"), description: result.error });
      return;
    }
    toast(result.queued ? { title: t("repairs.offline.savedTitle"), description: t("repairs.offline.savedBody") } : { title: t("repairPurchases.assigned") });
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent>
        <form onSubmit={handleAssign} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{t("repairPurchases.assignTitle")}</DialogTitle>
            <DialogDescription>
              {item.description} × {item.quantity} · {t("repairPurchases.costEach", { amount: formatCurrency(item.unitCost) })}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label>{t("repairPurchases.job")}</Label>
            <Select value={jobId} onValueChange={setJobId}>
              <SelectTrigger>
                <SelectValue placeholder={t("repairPurchases.pickJob")} />
              </SelectTrigger>
              <SelectContent>
                {openJobs.map((job) => (
                  <SelectItem key={job.id} value={job.id}>
                    {ticketLabel(job)} · {job.deviceModel} · {job.customerName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="assign-price">{t("repairPurchases.chargeCustomer")}</Label>
            <Input
              id="assign-price"
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">{t("repairPurchases.chargeHint")}</p>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={isSaving}>
              {t("pos.cancelButton")}
            </Button>
            <Button type="submit" disabled={isSaving || !jobId}>
              {isSaving && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
              {t("repairPurchases.assignToJob")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function PhotoDialog({ purchase, onClose }: { purchase: Purchase | null; onClose: () => void }) {
  const { t } = useTranslation();
  const [state, setState] = useState<{ id: string; url?: string; error?: string } | null>(null);

  useEffect(() => {
    if (!purchase) return;
    let cancelled = false;
    getReceiptImage(purchase.id).then((result) => {
      if (cancelled) return;
      setState("error" in result ? { id: purchase.id, error: result.error } : { id: purchase.id, url: result.dataUrl });
    });
    return () => {
      cancelled = true;
    };
  }, [purchase]);

  const current = purchase && state?.id === purchase.id ? state : null;

  return (
    <Dialog open={purchase !== null} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("repairPurchases.receiptPhoto")}</DialogTitle>
          {purchase && (
            <DialogDescription>
              {purchase.supplier.name} · {format(new Date(purchase.purchaseDate), "PP")}
            </DialogDescription>
          )}
        </DialogHeader>
        <div className={cn("flex min-h-40 items-center justify-center", current?.url && "max-h-[70vh] overflow-auto")}>
          {!current ? (
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          ) : current.error ? (
            <p className="text-sm text-destructive">{current.error}</p>
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={current.url} alt={t("repairPurchases.receiptPhoto")} className="w-full rounded border object-contain" />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function SummaryCard({
  icon,
  title,
  value,
  valueClassName,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  value: string;
  valueClassName?: string;
  action?: React.ReactNode;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0 p-4 pb-1 sm:p-6 sm:pb-2">
        <CardTitle className="text-xs font-medium sm:text-sm">{title}</CardTitle>
        {icon}
      </CardHeader>
      <CardContent className="p-4 pt-0 sm:p-6 sm:pt-0">
        <div className={cn("text-xl sm:text-2xl font-bold tabular-nums", valueClassName)}>{value}</div>
        {action}
      </CardContent>
    </Card>
  );
}
