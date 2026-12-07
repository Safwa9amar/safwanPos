"use client";

import { useState } from "react";
import { Eye, FilePlus2, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { Supplier } from "@/lib/blink/types/suppliers";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { useCurrency } from "@/hooks/use-currency";
import { useToast } from "@/hooks/use-toast";
import { useSupplierOps } from "@/hooks/use-supplier-ops";
import { failureText } from "@/components/suppliers/failure-text";
import { cn } from "@/lib/utils";
import { DeleteProductAlert } from "../inventory/delete-product-alert";
import { SupplierAvatar, useDates } from "./supplier-ui";

interface SupplierTableProps {
  suppliers: Supplier[];
  /** False when the store has no supplier at all (the empty text differs from "nothing matches"). */
  hasAny: boolean;
  last: Map<string, { at: Date; total: number }>;
  onEdit: (supplier: Supplier) => void;
  onView: (supplierId: string) => void;
  onPay: (supplier: Supplier) => void;
  onOrder: (supplierId: string) => void;
}

const Tag = ({ children, className }: { children: React.ReactNode; className?: string }) => (
  <span className={cn("inline-block rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground", className)}>{children}</span>
);

export function SupplierTable({ suppliers, hasAny, last, onEdit, onView, onPay, onOrder }: SupplierTableProps) {
  const { t } = useTranslation("translation");
  const { toast } = useToast();
  const { formatCurrency } = useCurrency();
  const dates = useDates();
  const ops = useSupplierOps();
  const [isAlertOpen, setIsAlertOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [selectedSupplier, setSelectedSupplier] = useState<Supplier | null>(null);

  const handleDeleteClick = (supplier: Supplier) => {
    setSelectedSupplier(supplier);
    setIsAlertOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (!selectedSupplier) return;

    setIsDeleting(true);
    const result = ops ? await ops.deleteSupplier(selectedSupplier.id) : ({ success: false, code: "not_ready" } as never);
    setIsDeleting(false);

    if (result.success) {
      toast({
        title: t("suppliers.local.toast.deleted"),
        description: t("suppliers.local.toast.removed", { name: selectedSupplier.name }),
      });
      setIsAlertOpen(false);
      setSelectedSupplier(null);
    } else {
      toast({
        variant: "destructive",
        title: t("suppliers.deleteFailed"),
        description: "code" in result ? failureText(t as never, result) : t("suppliers.deleteFailedDescription"),
      });
      setIsAlertOpen(false);
    }
  };

  if (suppliers.length === 0) {
    return <div className="empty-text rounded-2xl border bg-card py-12 text-center text-muted-foreground">{t(hasAny ? "suppliers.r.noMatch" : "suppliers.noSuppliers")}</div>;
  }

  const stop = (e: React.SyntheticEvent) => e.stopPropagation();

  return (
    <>
      <ul className="overflow-hidden rounded-2xl border bg-card">
        {suppliers.map((supplier) => {
          const lastOrder = last.get(supplier.id);
          const owes = supplier.balance > 0;
          return (
            <li
              key={supplier.id}
              role="link"
              tabIndex={0}
              onClick={() => onView(supplier.id)}
              onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && onView(supplier.id)}
              className="grid cursor-pointer grid-cols-1 items-center gap-x-4 gap-y-2 border-t sm:grid-cols-[minmax(0,1fr)_auto] px-4 py-3.5 first:border-t-0 hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_auto] lg:grid-cols-[minmax(0,1.6fr)_minmax(0,0.9fr)_minmax(0,1.1fr)_minmax(0,1fr)_auto]"
            >
              <div className="flex min-w-0 items-center gap-3">
                <SupplierAvatar id={supplier.id} name={supplier.name} logoUrl={supplier.logoUrl} />
                <div className="min-w-0">
                  <div className="truncate text-[15px] font-bold">{supplier.name}</div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {supplier.category && <Tag>{supplier.category}</Tag>}
                    {supplier.status !== "ACTIVE" && <Tag>{t("suppliers.r.inactive")}</Tag>}
                    {!supplier.category && supplier.status === "ACTIVE" && supplier.contactName && <span className="truncate text-xs text-muted-foreground">{supplier.contactName}</span>}
                  </div>
                </div>
              </div>

              <div className="hidden min-w-0 lg:block">
                <div className="text-xs text-muted-foreground">{t("suppliers.phone")}</div>
                <div className="truncate tabular-nums"><bdi dir="ltr">{supplier.phone || "—"}</bdi></div>
              </div>

              <div className="hidden min-w-0 md:block">
                <div className="text-xs text-muted-foreground">{t("suppliers.r.lastPurchase")}</div>
                {lastOrder ? (
                  <div className="truncate">
                    {dates.short(lastOrder.at)} · <span className="tabular-nums">{formatCurrency(lastOrder.total)}</span>
                  </div>
                ) : (
                  <div className="text-muted-foreground">{t("suppliers.r.none")}</div>
                )}
              </div>

              <div className="hidden min-w-0 md:block">
                <div className="text-xs text-muted-foreground">{t("suppliers.balanceDue")}</div>
                {owes ? (
                  <div className="truncate text-base font-extrabold tabular-nums text-primary">{formatCurrency(supplier.balance)}</div>
                ) : supplier.balance < 0 ? (
                  <div className="truncate text-base font-extrabold tabular-nums text-emerald-600">{t("suppliers.r.inCredit", { amount: formatCurrency(-supplier.balance) })}</div>
                ) : (
                  <div className="text-base font-extrabold text-emerald-600">{t("suppliers.r.settled")} ✓</div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2" onClick={stop} onKeyDown={stop}>
                {owes ? (
                  <Button size="sm" onClick={() => onPay(supplier)}>
                    <span className="md:hidden tabular-nums">{formatCurrency(supplier.balance)} · </span>
                    {t("suppliers.r.pay")}
                  </Button>
                ) : (
                  <Button size="sm" variant="outline" onClick={() => onOrder(supplier.id)}>
                    {t("suppliers.r.newOrder")}
                  </Button>
                )}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="icon" className="h-9 w-9">
                      <span className="sr-only">{t("inventory.actions")}</span>
                      <MoreHorizontal className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => onView(supplier.id)}>
                      <Eye className="me-2 h-4 w-4" />
                      {t("suppliers.r.view")}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => onOrder(supplier.id)}>
                      <FilePlus2 className="me-2 h-4 w-4" />
                      {t("suppliers.createPurchaseOrder")}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => onEdit(supplier)}>
                      <Pencil className="me-2 h-4 w-4" />
                      {t("inventory.edit")}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => handleDeleteClick(supplier)} className="text-destructive focus:bg-destructive/10 focus:text-destructive">
                      <Trash2 className="me-2 h-4 w-4" />
                      {t("inventory.delete")}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </li>
          );
        })}
      </ul>
      <DeleteProductAlert isOpen={isAlertOpen} onOpenChange={setIsAlertOpen} onConfirm={handleConfirmDelete} isDeleting={isDeleting} />
    </>
  );
}
