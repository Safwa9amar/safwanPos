
"use client";

import { useState } from "react";
import type { Customer } from "@/lib/blink/types/customers";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Eye, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useToast } from "@/hooks/use-toast";
import { useMoneyWrites } from "@/hooks/use-money-writes";
import { DeleteProductAlert } from "../inventory/delete-product-alert";
import { useCurrency } from "@/hooks/use-currency";
import { cn } from "@/lib/utils";
import { SupplierAvatar } from "@/components/suppliers/supplier-ui";

interface CustomerTableProps {
  customers: Customer[];
  /** False when the store has no customer at all (the empty text differs from "nothing matches"). */
  hasAny: boolean;
  onEdit: (customer: Customer) => void;
  onView: (customerId: string) => void;
  onCollect: (customer: Customer) => void;
}

const Tag = ({ children, className }: { children: React.ReactNode; className?: string }) => (
  <span className={cn("inline-block rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground", className)}>{children}</span>
);

export function CustomerTable({ customers, hasAny, onEdit, onView, onCollect }: CustomerTableProps) {
  const { t } = useTranslation("translation");
  const { toast } = useToast();
  const { formatCurrency } = useCurrency();
  const writes = useMoneyWrites();
  const [isAlertOpen, setIsAlertOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);

  const handleDeleteClick = (customer: Customer) => {
    setSelectedCustomer(customer);
    setIsAlertOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (!selectedCustomer) return;

    setIsDeleting(true);
    const result = await writes.deleteCustomer(selectedCustomer.id);
    setIsDeleting(false);

    if (result.success) {
      toast({
        title: t('customers.deleteSuccessTitle'),
        description: t('customers.deleteSuccessDescription', { name: selectedCustomer.name }),
      });
      setIsAlertOpen(false);
      setSelectedCustomer(null);
    } else {
      toast({
        variant: "destructive",
        title: t('customers.deleteFailedTitle'),
        description: result.error || t('customers.deleteFailedDescription'),
      });
      setIsAlertOpen(false);
    }
  };

  if (customers.length === 0) {
    return <div className="empty-text rounded-2xl border bg-card py-12 text-center text-muted-foreground">{t(hasAny ? "customers.r.noMatch" : "customers.noCustomers")}</div>;
  }

  const stop = (e: React.SyntheticEvent) => e.stopPropagation();

  return (
    <>
      <ul className="overflow-hidden rounded-2xl border bg-card">
        {customers.map((customer) => {
          const owes = customer.balance > 0;
          const limit = customer.creditLimit;
          const full = limit !== null && owes && customer.balance >= limit;
          return (
            <li
              key={customer.id}
              role="link"
              tabIndex={0}
              onClick={() => onView(customer.id)}
              onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && onView(customer.id)}
              className="grid cursor-pointer grid-cols-1 items-center gap-x-4 gap-y-2 border-t sm:grid-cols-[minmax(0,1fr)_auto] px-4 py-3.5 first:border-t-0 hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_auto] lg:grid-cols-[minmax(0,1.6fr)_minmax(0,0.9fr)_minmax(0,1.1fr)_minmax(0,1fr)_auto]"
            >
              <div className="flex min-w-0 items-center gap-3">
                <SupplierAvatar id={customer.id} name={customer.name} className="rounded-full" />
                <div className="min-w-0">
                  <div className="truncate text-[15px] font-bold">{customer.name}</div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {full && <Tag className="bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">{t("customers.r.limitReached")}</Tag>}
                    {customer.blinkUserId && <Tag>{t("customers.r.onBlink")}</Tag>}
                    {!full && !customer.blinkUserId && customer.address && <span className="truncate text-xs text-muted-foreground">{customer.address}</span>}
                  </div>
                </div>
              </div>

              <div className="hidden min-w-0 lg:block">
                <div className="text-xs text-muted-foreground">{t("customers.phone")}</div>
                <div className="truncate tabular-nums"><bdi dir="ltr">{customer.phone || "—"}</bdi></div>
              </div>

              {/* Null means no ceiling; 0 is a real limit meaning no credit. */}
              <div className="hidden min-w-0 md:block">
                <div className="text-xs text-muted-foreground">{t("customers.creditLimit")}</div>
                <div className="truncate tabular-nums">{limit === null ? <span className="text-muted-foreground">{t("customers.noCreditLimit")}</span> : formatCurrency(limit)}</div>
              </div>

              <div className="hidden min-w-0 md:block">
                <div className="text-xs text-muted-foreground">{t("customers.r.owesYou")}</div>
                {owes ? (
                  <div className="truncate text-base font-extrabold tabular-nums text-primary">{formatCurrency(customer.balance)}</div>
                ) : customer.balance < 0 ? (
                  <div className="truncate text-base font-extrabold tabular-nums text-emerald-600">{t("customers.r.inCredit", { amount: formatCurrency(-customer.balance) })}</div>
                ) : (
                  <div className="text-base font-extrabold text-emerald-600">{t("customers.r.settled")} ✓</div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2" onClick={stop} onKeyDown={stop}>
                {owes && (
                  <Button size="sm" onClick={() => onCollect(customer)}>
                    <span className="tabular-nums md:hidden">{formatCurrency(customer.balance)} · </span>
                    {t("customers.r.collect")}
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
                    <DropdownMenuItem onClick={() => onView(customer.id)}>
                      <Eye className="me-2 h-4 w-4" />
                      {t("actions.view")}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => onEdit(customer)}>
                      <Pencil className="me-2 h-4 w-4" />
                      {t("inventory.edit")}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => handleDeleteClick(customer)} className="text-destructive focus:bg-destructive/10 focus:text-destructive">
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
      <DeleteProductAlert
        isOpen={isAlertOpen}
        onOpenChange={setIsAlertOpen}
        onConfirm={handleConfirmDelete}
        isDeleting={isDeleting}
      />
    </>
  );
}
