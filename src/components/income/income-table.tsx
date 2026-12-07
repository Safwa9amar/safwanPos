
"use client";

import { useState } from "react";
import type { IncomeEntry, IncomeEntryWithCategory } from "@/lib/blink/types/finance";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useToast } from "@/hooks/use-toast";
import { useMoneyWrites } from "@/hooks/use-money-writes";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "../ui/alert-dialog";
import { format } from "date-fns";
import { useCurrency } from "@/hooks/use-currency";
import { Badge } from "../ui/badge";


interface IncomeTableProps {
  entries: IncomeEntryWithCategory[];
  onEdit: (entry: IncomeEntryWithCategory) => void;
}

export function IncomeTable({ entries, onEdit }: IncomeTableProps) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const writes = useMoneyWrites();
  const { formatCurrency } = useCurrency();
  const [isAlertOpen, setIsAlertOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [selectedEntry, setSelectedEntry] = useState<IncomeEntry | null>(null);

  const handleDeleteClick = (entry: IncomeEntry) => {
    setSelectedEntry(entry);
    setIsAlertOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (!selectedEntry) return;
    setIsDeleting(true);
    const result = await writes.deleteIncomeEntry(selectedEntry.id);
    setIsDeleting(false);
    if (result.success) {
      toast({ title: t('income.deleteSuccess') });
      setIsAlertOpen(false);
    } else {
      toast({ variant: 'destructive', title: t('income.deleteFailed'), description: result.error });
      setIsAlertOpen(false);
    }
  };

  /** The row's actions menu, shared by the table row and the phone card. */
  const renderActions = (entry: IncomeEntryWithCategory) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="h-9 w-9 p-0">
          <span className="sr-only">Open menu</span>
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={() => onEdit(entry)}>
          <Pencil className="me-2 h-4 w-4" />
          {t("inventory.edit")}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => handleDeleteClick(entry)} className="text-destructive focus:bg-destructive/10 focus:text-destructive">
          <Trash2 className="me-2 h-4 w-4" />
          {t("inventory.delete")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  if (entries.length === 0) {
    return (
      <div className="empty-text text-center text-muted-foreground py-12">
        {t("income.noEntries")}
      </div>
    );
  }

  return (
    <>
      <ul className="space-y-2 md:hidden">
        {entries.map((entry) => (
          <li key={entry.id} className="rounded-lg border p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">{format(new Date(entry.entryDate), "PP")}</p>
                <p className="font-medium">{entry.personName ?? <span className="text-muted-foreground">—</span>}</p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <span className="whitespace-nowrap font-mono font-semibold tabular-nums">{formatCurrency(entry.amount)}</span>
                {renderActions(entry)}
              </div>
            </div>
            {entry.details && <p className="mt-1 break-words text-sm">{entry.details}</p>}
            <div className="mt-2">{entry.category ? <Badge variant="secondary">{entry.category.name}</Badge> : null}</div>
          </li>
        ))}
      </ul>
      <div className="hidden md:block">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t("income.date")}</TableHead>
            <TableHead>{t("people.person")}</TableHead>
            <TableHead>{t("income.details")}</TableHead>
            <TableHead>{t("income.category")}</TableHead>
            <TableHead className="text-end">{t("income.amount")}</TableHead>
            <TableHead className="w-[80px] text-end">{t("inventory.actions")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {entries.map((entry) => (
            <TableRow key={entry.id}>
              <TableCell>{format(new Date(entry.entryDate), "PP")}</TableCell>
              <TableCell className="whitespace-nowrap font-medium">{entry.personName ?? <span className="text-muted-foreground">—</span>}</TableCell>
              <TableCell>{entry.details}</TableCell>
               <TableCell>
                {entry.category ? (
                  <Badge variant="secondary">{entry.category.name}</Badge>
                ) : (
                  <span className="text-muted-foreground text-xs">N/A</span>
                )}
              </TableCell>
              <TableCell className="text-end font-mono">{formatCurrency(entry.amount)}</TableCell>
              <TableCell className="text-end">
                 {renderActions(entry)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      </div>
      <AlertDialog open={isAlertOpen} onOpenChange={setIsAlertOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('income.deleteConfirmTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('income.deleteConfirmDescription')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>{t('pos.cancelButton')}</AlertDialogCancel>
            <AlertDialogAction onClick={handleConfirmDelete} disabled={isDeleting}>
              {isDeleting ? t('inventory.saving') : t('inventory.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
