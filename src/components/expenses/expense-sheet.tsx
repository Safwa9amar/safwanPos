"use client";

import type { Expense, ExpenseCategory } from "@/lib/blink/types/finance";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useTranslation } from "@/hooks/use-translation";
import { ExpenseForm } from "./expense-form";

interface ExpenseSheetProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  expense: Expense | null;
  categories: ExpenseCategory[];
  names: string[];
}

export function ExpenseSheet({ isOpen, onOpenChange, expense, categories, names }: ExpenseSheetProps) {
  const { t } = useTranslation();
  const title = expense ? t("expenses.editTitle") : t("expenses.addTitle");
  const description = expense ? t("expenses.editDescription") : t("expenses.addDescription");
  
  return (
    <Sheet open={isOpen} onOpenChange={onOpenChange}>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription>{description}</SheetDescription>
        </SheetHeader>
        <div className="py-4">
          <ExpenseForm expense={expense} categories={categories} names={names} onFinished={() => onOpenChange(false)} />
        </div>
      </SheetContent>
    </Sheet>
  );
}
