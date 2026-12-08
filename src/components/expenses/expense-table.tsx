
"use client";

import { useState } from "react";
import type { Expense, ExpenseWithCategory } from "@/lib/blink/types/finance";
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
  DropdownMenuSeparator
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
import { useAuth } from "@/context/auth-context";
import { useCan } from "@/hooks/use-permission";


interface ExpenseTableProps {
  expenses: ExpenseWithCategory[];
  onEdit: (expense: Expense) => void;
}

export function ExpenseTable({ expenses, onEdit }: ExpenseTableProps) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const writes = useMoneyWrites();
  const { user } = useAuth();
  // Deleting an expense: the owner and managers by default (`expenses` + `see_costs`), as on the server.
  const canDelete = useCan().allows({ all: ["expenses", "see_costs"] });
  const { formatCurrency } = useCurrency();
  const [isAlertOpen, setIsAlertOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [selectedExpense, setSelectedExpense] = useState<Expense | null>(null);

  const handleDeleteClick = (expense: Expense) => {
    setSelectedExpense(expense);
    setIsAlertOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (!selectedExpense || !user) return;
    setIsDeleting(true);
    const result = await writes.deleteExpense(selectedExpense.id);
    setIsDeleting(false);
    if (result.success) {
      toast({ title: t('expenses.deleteSuccess') });
      setIsAlertOpen(false);
    } else {
      toast({ variant: 'destructive', title: t('expenses.deleteFailed'), description: result.error });
      setIsAlertOpen(false);
    }
  };

  /** The row's actions menu, shared by the table row and the phone card. */
  const renderActions = (expense: ExpenseWithCategory) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="h-9 w-9 p-0">
          <span className="sr-only">Open menu</span>
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={() => onEdit(expense)}>
          <Pencil className="me-2 h-4 w-4" />
          {t("inventory.edit")}
        </DropdownMenuItem>
        {canDelete && (
            <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => handleDeleteClick(expense)} className="text-destructive focus:bg-destructive/10 focus:text-destructive">
                    <Trash2 className="me-2 h-4 w-4" />
                    {t("inventory.delete")}
                </DropdownMenuItem>
            </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  if (expenses.length === 0) {
    return (
      <div className="empty-text text-center text-muted-foreground py-12">
        {t("expenses.noExpenses")}
      </div>
    );
  }

  return (
    <>
      <ul className="space-y-2 md:hidden">
        {expenses.map((expense) => (
          <li key={expense.id} className="rounded-lg border p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">{format(new Date(expense.expenseDate), "PP")}</p>
                <p className="font-medium">{expense.personName ?? <span className="text-muted-foreground">—</span>}</p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <span className="whitespace-nowrap font-mono font-semibold tabular-nums">{formatCurrency(expense.amount)}</span>
                {renderActions(expense)}
              </div>
            </div>
            {expense.description && <p className="mt-1 break-words text-sm">{expense.description}</p>}
            <div className="mt-2"><Badge variant="secondary">{expense.category.name}</Badge></div>
          </li>
        ))}
      </ul>
      <div className="hidden md:block">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t("expenses.date")}</TableHead>
            <TableHead>{t("people.person")}</TableHead>
            <TableHead>{t("expenses.descriptionLabel")}</TableHead>
            <TableHead>{t("expenses.category")}</TableHead>
            <TableHead className="text-end">{t("expenses.amount")}</TableHead>
            <TableHead className="w-[80px] text-end">{t("inventory.actions")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {expenses.map((expense) => (
            <TableRow key={expense.id}>
              <TableCell>{format(new Date(expense.expenseDate), "PP")}</TableCell>
              <TableCell className="whitespace-nowrap font-medium">{expense.personName ?? <span className="text-muted-foreground">—</span>}</TableCell>
              <TableCell>{expense.description}</TableCell>
              <TableCell>
                <Badge variant="secondary">{expense.category.name}</Badge>
              </TableCell>
              <TableCell className="text-end font-mono">{formatCurrency(expense.amount)}</TableCell>
              <TableCell className="text-end">
                {renderActions(expense)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      </div>
      <AlertDialog open={isAlertOpen} onOpenChange={setIsAlertOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('expenses.deleteConfirmTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('expenses.deleteConfirmDescription')}</AlertDialogDescription>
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
